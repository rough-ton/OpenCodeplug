/**
 * AnyTone AT-D878UV Radio Protocol
 * Protocol facts (handshake, memory layout) as documented by anytone-flash-tools (github.com/reald/anytone-flash-tools)
 *
 * Serial: 921600 baud, 8N1
 * Handshake:
 *   1. Send 0x02           → "ID878UV\0V100\0\x06"  (ident)
 *   2. Send "PROGRAM"      → "QX\x06"               (enter programming mode)
 *   3. Send R+addr(4BE)+len → W+addr(4)+len+data+cksum+\x06  (read block)
 *   4. Send "END"          → \x06                   (exit)
 *
 * Checksum: sum(addr[4] + len + data) & 0xFF  (excludes command byte, checksum, ACK)
 */

// ─── Buffered serial reader ───────────────────────────────────────────────────
// Runs a background pump so that exactly-N-byte reads never leave dangling
// reader.read() calls when a timeout fires.

class SerialBuffer {
    constructor(readableStream) {
        this._buf    = [];   // queue of Uint8Array chunks
        this._total  = 0;
        this._waiter = null; // { resolve, reject, needed }
        this._pumpDone = this._pump(readableStream.getReader());
    }

    async _pump(reader) {
        this._reader = reader;
        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                this._buf.push(value);
                this._total += value.length;
                if (this._waiter && this._total >= this._waiter.needed) {
                    const { resolve } = this._waiter;
                    this._waiter = null;
                    resolve();
                }
            }
        } catch (_) { /* port closed */ }
        // port.close() fails while the readable is locked, so give the lock back when the reader ends
        try { reader.releaseLock(); } catch (_) { /* already released */ }
        // Reject any pending waiter
        if (this._waiter) {
            this._waiter.reject(new Error('Serial port closed'));
            this._waiter = null;
        }
    }

    /** Read exactly n bytes, reject after timeoutMs if not enough arrive. */
    async readExact(n, timeoutMs = 5000) {
        if (this._total < n) {
            await new Promise((resolve, reject) => {
                const tid = setTimeout(() => {
                    this._waiter = null;
                    reject(new Error(`Read timeout: need ${n} bytes, have ${this._total}`));
                }, timeoutMs);
                this._waiter = {
                    needed: n,
                    resolve: () => { clearTimeout(tid); resolve(); },
                    reject:  (e) => { clearTimeout(tid); reject(e); }
                };
            });
        }

        // Extract n bytes from chunk queue
        const out = new Uint8Array(n);
        let written = 0;
        while (written < n) {
            const chunk = this._buf[0];
            const take  = Math.min(chunk.length, n - written);
            out.set(chunk.subarray(0, take), written);
            written += take;
            if (take === chunk.length) {
                this._buf.shift();
            } else {
                this._buf[0] = chunk.subarray(take);
            }
        }
        this._total -= n;
        return out;
    }

    /** Read bytes until targetByte appears (inclusive). */
    async readUntil(targetByte, timeoutMs = 5000) {
        const parts = [];
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
            const b = await this.readExact(1, deadline - Date.now());
            parts.push(b[0]);
            if (b[0] === targetByte) break;
        }
        return new Uint8Array(parts);
    }

    /** Discard all bytes currently sitting in the buffer. */
    drain() {
        this._buf   = [];
        this._total = 0;
    }

    /** Stop reading and wait until the reader has released the stream, so the port can be closed. */
    async cancel() {
        await this._reader?.cancel().catch(() => {});
        await this._pumpDone;
    }
}

// ─── Protocol class ───────────────────────────────────────────────────────────

class AnyToneProtocol {
    constructor() {
        this._port   = null;
        this._buf    = null;   // SerialBuffer
        this._writer = null;
        this.connected = false;
        this.radioInfo = null;

        // Protocol constants (as documented by anytone-flash-tools)
        this.CMD_IDENT   = new Uint8Array([0x02]);
        this.CMD_PROGRAM = new Uint8Array([0x50,0x52,0x4F,0x47,0x52,0x41,0x4D]); // "PROGRAM"
        this.CMD_END     = new Uint8Array([0x45,0x4E,0x44]);                      // "END"

        // True while the radio is in PC mode. A read leaves it there, and closing the port does
        // not change that: only END (endSession) or the radio restarting or being unplugged does.
        // It is kept in sessionStorage so a page reload does not lose track of it.
        this._radioPort  = null;   // the port the radio was read on
        this.sessionOpen = typeof sessionStorage !== 'undefined' && sessionStorage.getItem('cps.radioSession') === '1';
        navigator.serial?.addEventListener?.('disconnect', (e) => {
            const gone = e?.target ?? e?.port;
            if (this._radioPort && gone && gone !== this._radioPort) return;   // some other serial device
            this._setSession(false);
        });
        this.CMD_READ    = 0x52; // 'R'
        this.ACK         = 0x06;

        // AT-D878UV memory map (addresses as documented in anytone-flash-tools at_d878uv_mem.py)
        // Channel sections are NOT contiguous — each 8KB block is separated by a
        // 248KB gap. Stride between section start addresses is 0x40000.
        // Section 31 (last) is only 2176 bytes (34 channels), rest are 8192 (128 channels).
        this.CHANNEL_SECTIONS = [
            0x800000, 0x840000, 0x880000, 0x8c0000,
            0x900000, 0x940000, 0x980000, 0x9c0000,
            0xa00000, 0xa40000, 0xa80000, 0xac0000,
            0xb00000, 0xb40000, 0xb80000, 0xbc0000,
            0xc00000, 0xc40000, 0xc80000, 0xcc0000,
            0xd00000, 0xd40000, 0xd80000, 0xdc0000,
            0xe00000, 0xe40000, 0xe80000, 0xec0000,
            0xf00000, 0xf40000, 0xf80000, 0xfc0000,
        ];
        this.CHANNEL_SECTION_SIZE  = 8192;  // bytes per section (128 channels × 64 bytes)
        this.CHANNEL_LAST_SIZE     = 2176;  // last section is smaller (34 channels)
        this.CHANNEL_RECORD        = 64;

        // Contact ID table (qdmr AnytoneCodeplug::ContactMapElement). Its address depends on the
        // model in the identify response: "ID878UV" is a D878UV, "ID878UV2" a D878UVII.
        this.CONTACT_ID_TABLE = { ID878UV: 0x04340000, ID878UV2: 0x04800000 };
        this.MAX_CHANNELS          = 4000;

        // CTCSS tone table (the standard tone list), index 1 = 67.0 Hz …
        this.CTCSS = [
            62.5,
            67.0, 69.3, 71.9, 74.4, 77.0, 79.7, 82.5, 85.4, 88.5,
            91.5, 94.8, 97.4,100.0,103.5,107.2,110.9,114.8,
           118.8,123.0,127.3,131.8,136.5,141.3,146.2,151.4,
           156.7,162.2,167.9,173.8,179.9,186.2,192.8,203.5,
           210.7,218.1,225.7,233.6,241.8,250.3
        ];
    }

    isSupported() { return 'serial' in navigator; }

    // ── Connection lifecycle ──────────────────────────────────────────────────

    async connect(onStatus) {
        if (!this.isSupported())
            throw new Error('Web Serial API not supported — use Chrome 89+ or Edge 89+');

        onStatus?.(1, 'Requesting serial port…');
        this._port = await navigator.serial.requestPort();
        this._radioPort = this._port;

        // If radioSerial.js already has this port open, close it first
        if (window.radioSerial?.isConnected) {
            onStatus?.(2, 'Releasing existing connection…');
            await window.radioSerial.disconnect().catch(() => {});
            await new Promise(r => setTimeout(r, 300));
        }

        // Port may already be open from a previous auto-reconnect without radioSerial tracking it
        try {
            await this._port.open({ baudRate: 921600, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 4096 });
        } catch (e) {
            if (e.message?.includes('already open')) {
                await this._port.close().catch(() => {});
                await new Promise(r => setTimeout(r, 300));
                await this._port.open({ baudRate: 921600, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 4096 });
            } else {
                throw e;
            }
        }

        this._buf    = new SerialBuffer(this._port.readable);
        this._writer = this._port.writable.getWriter();

        // Flush stale hardware-buffer bytes that may have accumulated from
        // previous failed sessions. The USB-serial chip buffers bytes even
        // while the port is closed, so these can corrupt handshakes if not
        // cleared before we send any commands.
        onStatus?.(4, 'Flushing serial buffer…');
        let flushedTotal = 0;
        const flushEnd = Date.now() + 400;
        while (Date.now() < flushEnd) {
            await new Promise(r => setTimeout(r, 50));
            flushedTotal += this._buf._total;
            this._buf.drain();
        }
        if (flushedTotal > 0) console.log(`Flushed ${flushedTotal} stale bytes from hardware buffer`);

        // Let USB-serial adapter settle
        await new Promise(r => setTimeout(r, 100));

        onStatus?.(6, 'Entering programming mode…');
        await this._enterProgrammingMode();
        this._setSession(true);

        onStatus?.(8, 'Identifying radio…');
        this.radioInfo = await this._identify();

        // Short settle after ACK so radio is ready for read commands
        await new Promise(r => setTimeout(r, 200));

        this.connected = true;
        return this.radioInfo;
    }

    _setSession(open) {
        if (this.sessionOpen === open) return;
        this.sessionOpen = open;
        if (typeof sessionStorage !== 'undefined') {
            if (open) sessionStorage.setItem('cps.radioSession', '1'); else sessionStorage.removeItem('cps.radioSession');
        }
        if (typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function')
            window.dispatchEvent(new CustomEvent('cps:radio-session', { detail: { open } }));
    }

    /**
     * Take the radio out of PC mode (END), which restarts it. The port is closed after a read,
     * so reopen the one the radio was read on. Returns false if no session was open. If END
     * cannot be sent this throws and the session stays open, so the user can try again.
     */
    async endSession() {
        if (!this.sessionOpen) return false;
        if (!this._buf) await this._reopenRadioPort();
        await this.disconnect({ exitProgramming: true });
        this._setSession(false);
        return true;
    }

    /** Reopen the radio's port and check that the device answers as a radio in PC mode. */
    async _reopenRadioPort() {
        const ports = await navigator.serial.getPorts();
        const port = this._radioPort || (ports.length === 1 ? ports[0] : await navigator.serial.requestPort());
        try {
            await port.open({ baudRate: 921600, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 4096 });
            this._port   = port;
            this._buf    = new SerialBuffer(port.readable);
            this._writer = port.writable.getWriter();
            await new Promise(r => setTimeout(r, 100));
            this._buf.drain();
            // Only send END to something that answers ident like a radio in PC mode
            await this._write(this.CMD_IDENT);
            try {
                await this._buf.readUntil(this.ACK, 700);
            } catch (_) {
                this._setSession(false);   // nothing in PC mode on this port, so there is nothing to end
                throw new Error('The radio did not answer, so it is not in PC mode. If it still shows PC Mode, reconnect the USB cable.');
            }
            this._buf.drain();
        } catch (err) {
            if (!this._port) { try { await port.close(); } catch (_) {} }   // opened, but setup did not finish
            await this._closePort();
            throw err;
        }
    }

    /** Release the reader, the writer and the port, in the order the browser needs. */
    async _closePort() {
        try {
            await this._buf?.cancel();
            this._writer?.releaseLock();
            await this._port?.close();
        } catch (err) {
            console.warn('Closing the serial port failed:', err.message);
        }
        this._buf = this._writer = this._port = null;
    }

    /**
     * Close the port. The radio is left in PC mode unless exitProgramming is true: END makes
     * the radio restart, and the manufacturer's CPS does not send it after a read. Pass true
     * when the radio should restart, as it must after a write. If END cannot be sent the port
     * is still closed, and the error is thrown afterwards.
     */
    async disconnect({ exitProgramming = false } = {}) {
        this.connected = false;
        let endError = null;
        if (exitProgramming && this._writer && this._buf) {
            try {
                await this._write(this.CMD_END);
                await this._buf.readUntil(this.ACK, 500).catch(() => {});   // the radio may restart before it answers
            } catch (err) {
                endError = err;
            }
        }
        await this._closePort();
        if (endError) throw endError;
    }

    // ── Public: read full codeplug ────────────────────────────────────────────

    /**
     * Read codeplug from radio.
     * onProgress(percentInt, statusString, channelCount)
     * Returns the codeplug JSON object AND triggers a browser file download.
     */
    async readCodeplug(onProgress) {
        if (!this.connected) throw new Error('Radio not connected');

        try {
            const warnings = [];
            onProgress?.(10, 'Reading channel memory…', 0);

            // Channel bitmap (qdmr channelBitmap, 1 = in use): lets us skip sections with no
            // channels. If it cannot be read, or says there are none, read every section.
            const channelBitmap = await this._readOptionalRegion(0x024c1500, 500, 'The channel bitmap was not read, so every channel section was read', warnings);
            const sectionInUse = (i) => {
                if (!channelBitmap || !channelBitmap.some(b => b !== 0)) return true;
                const first = i * 128, last = Math.min(first + 128, 4000);
                for (let c = first; c < last; c++) if (channelBitmap[c >> 3] & (1 << (c & 7))) return true;
                return false;
            };

            // Read each section independently — sections are not contiguous in flash.
            // A skipped section is filled with 0xFF, which the parser treats as empty.
            const sections = [];
            for (let i = 0; i < this.CHANNEL_SECTIONS.length; i++) {
                const addr = this.CHANNEL_SECTIONS[i];
                const size = (i === this.CHANNEL_SECTIONS.length - 1)
                    ? this.CHANNEL_LAST_SIZE
                    : this.CHANNEL_SECTION_SIZE;
                const pctBase = 10 + Math.round((i / this.CHANNEL_SECTIONS.length) * 77);
                onProgress?.(pctBase, `Reading channel memory — block ${i + 1} of ${this.CHANNEL_SECTIONS.length}…`, 0);
                sections.push(sectionInUse(i) ? await this._readRegion(addr, size) : new Uint8Array(size).fill(0xFF));
            }

            // Concatenate all sections into one flat buffer for parsing
            const totalBytes = sections.reduce((s, a) => s + a.length, 0);
            const channelMem = new Uint8Array(totalBytes);
            let off = 0;
            for (const s of sections) { channelMem.set(s, off); off += s.length; }

            onProgress?.(88, 'Parsing channel data…', 0);
            const channels = this._parseChannels(channelMem);

            onProgress?.(89, `Reading & parsing zones — ${channels.length} channels found…`, channels.length);
            const zonesUsed   = await this._readRegion(0x024c1300, 32);
            const zoneCount   = this._highestUsedBit(zonesUsed, 250);   // zones 0..zoneCount-1 can be in use
            const zoneNames   = await this._readRegion(0x02540000, 32 * 250, 32 * zoneCount);
            const zoneStructs = await this._readRegion(0x01000000, 512 * 250, 512 * zoneCount);
            const zones = this._parseZones(zonesUsed, zoneNames, zoneStructs);

            onProgress?.(91, 'Reading & parsing scan lists…', channels.length);
            const scanlistsUsed = await this._readRegion(0x024c1340, 32);
            const scanlistAddrs = this._buildScanlistAddrs();
            const scanlistBufs  = [];
            const inUse = (bitmap, i) => (bitmap[i >> 3] & (1 << (i & 7))) !== 0;
            for (let i = 0; i < scanlistAddrs.length; i++) {
                // A list that is not in use reads as zeros, which the parser skips (no name)
                scanlistBufs.push(inUse(scanlistsUsed, i) ? await this._readRegion(scanlistAddrs[i], 144) : new Uint8Array(144));
            }
            const scan_lists = this._parseScanLists(scanlistsUsed, scanlistBufs);

            onProgress?.(93, 'Reading & parsing roaming channels & zones…', channels.length);
            const roamChUsed  = await this._readRegion(0x01042000, 32);
            const roamChBufs  = await this._readRegion(0x01040000, 32 * 250);
            const roamZnUsed  = await this._readRegion(0x01042080, 16);
            const roamZnBufs  = await this._readRegion(0x01043000, 128 * 64);
            const roaming_channels = this._parseRoamingChannels(roamChUsed, roamChBufs);
            const roaming_zones    = this._parseRoamingZones(roamZnUsed, roamZnBufs);

            onProgress?.(95, 'Reading & parsing FM channels, APRS & radio settings…', channels.length);
            const fmBuf         = await this._readRegion(0x02480000, 400);
            const fmUsed        = await this._readRegion(0x02480210, 16);
            const fmScan        = await this._readRegion(0x02480220, 16);
            const fm            = this._parseFM(fmBuf, fmUsed, fmScan);

            const autoRepBuf    = await this._readRegion(0x024c2000, 4 * 250 + 8);
            const auto_repeater_offsets = this._parseAutoRepeaterOffsets(autoRepBuf);

            const aprsBuf       = await this._readRegion(0x02501000, 256);
            const aprsTextBuf   = await this._readRegion(0x02501200, 64);
            const gpsTplBuf     = await this._readRegion(0x02501280, 48);
            const analogAprsBuf = await this._readRegion(0x02501800, 256);
            const aprs          = this._parseAPRS(aprsBuf, aprsTextBuf, gpsTplBuf, analogAprsBuf);

            const settingsMain  = await this._readRegion(0x02500000, 240);
            const settingsMore  = await this._readRegion(0x02501400, 256);
            const powerOnBuf    = await this._readRegion(0x02500600, 48);
            const zoneAChBuf    = await this._readRegion(0x02500100, 2 * 250);
            const zoneBChBuf    = await this._readRegion(0x02500300, 2 * 250);
            const settings      = this._parseSettings(settingsMain, settingsMore);
            const gps_roaming   = this._parseGPSRoaming(settingsMain);

            const alarmBuf      = await this._readRegion(0x024c1400, 112);
            const alarm_settings = this._parseAlarmSettings(alarmBuf);

            onProgress?.(96, 'Reading & parsing DMR contacts, talk groups & encryption…', channels.length);

            // Radio ID list: 250 entries × 32 bytes at 0x02580000
            const radioIdBuf  = await this._readRegion(0x02580000, 250 * 32);
            const radio_id_list = this._parseRadioIdList(radioIdBuf);

            // Primary radio ID (qdmr D878UVCodeplug): a 0x20-byte element at 0x02582000, right after
            // the radio ID list. qdmr uses it as the radio's default ID when it is valid. Firmware
            // without it may not answer for this area, so a failure falls back to the list entry.
            const primaryIdBuf = await this._readOptionalRegion(0x02582000, 0x20, 'The primary radio ID was not read', warnings);
            const primaryId    = primaryIdBuf ? this._parsePrimaryRadioId(primaryIdBuf) : null;

            // Master ID: the primary radio ID if the radio has one, else the radio ID list entry
            // chosen by settings byte 0x1f (0-based).
            const masterIdIdx = settingsMain[0x1f];
            // The list skips empty slots, so find the entry by its slot number, not its array position.
            const listMaster  = radio_id_list.find(e => e.number === masterIdIdx + 1) ?? (radio_id_list[0] ?? null);
            let master_id = listMaster ? { ...listMaster, source: 'radio_id_list' } : null;
            if (primaryId) {
                const inList = radio_id_list.find(e => e.dmr_id === primaryId.dmr_id);
                master_id = {
                    number: inList ? inList.number : null,
                    dmr_id: primaryId.dmr_id,
                    name: primaryId.name,
                    source: 'primary_radio_id',
                    primary_enabled: primaryId.enabled,
                };
            }

            // Contacts / Talk Groups: fixed 100-byte records at 0x02680000 (max 10000),
            // used-entry bitmap at 0x02640000 (inverted: 0 = in use, 1 = free)
            const tgUsedBuf   = await this._readRegion(0x02640000, 1250); // 10000 bits
            // The records sit back to back, so read only as far as the last contact in use
            let usedContacts = 0, lastContact = -1;
            for (let i = 0; i < 10000; i++) if (!(tgUsedBuf[i >> 3] & (1 << (i & 7)))) { usedContacts++; lastContact = i; }   // 0 = in use
            const tgBuf       = await this._readRegion(0x02680000, 10000 * 100, (lastContact + 1) * 100);
            const { contacts, friends_list, digital_contacts } = this._parseTalkGroups(tgUsedBuf, tgBuf);

            // Contact ID table: maps each contact's DMR ID to its index; the radio uses it to look
            // up callers. It is derived from the contact list, so it adds no settings, but it shows
            // whether the radio's lookup agrees with the list. Null means it was not read.
            const contactIdAddr = this.CONTACT_ID_TABLE[this.radioInfo?.model];
            let contact_id_table = null;
            if (contactIdAddr === undefined) {
                warnings.push(`The contact ID table was not read: radio model "${this.radioInfo?.model || 'unknown'}" is not recognised`);
            } else {
                if (usedContacts === 0) {
                    contact_id_table = [];
                } else {
                    // one entry per contact plus one, 8 bytes each, rounded up to 16 as qdmr allocates it
                    const bytes = Math.ceil(8 * (usedContacts + 1) / 16) * 16;
                    const idTableBuf = await this._readOptionalRegion(contactIdAddr, bytes, 'The contact ID table was not read', warnings);
                    if (idTableBuf) contact_id_table = this._parseContactIdTable(idTableBuf);
                }
            }

            // Prefabricated SMS: used-list at 0x01640000 (100×16 bytes), texts at non-contiguous banks
            const smsUsedBuf  = await this._readRegion(0x01640000, 100 * 16);
            const smsBanks    = [
                0x02140000, 0x02180000, 0x021c0000,
                0x02200000, 0x02240000, 0x02280000,
                0x022c0000, 0x02300000, 0x02340000,
                0x02380000, 0x023c0000, 0x02400000,
                0x02440000,
            ];
            const smsTextBufs = [];
            for (const addr of smsBanks) smsTextBufs.push(await this._readRegion(addr, 8 * 256));
            const prefabricated_sms = this._parsePrefabSMS(smsUsedBuf, smsTextBufs);

            // RX Group Call List: bitmap at 0x025c0b10 (32 bytes), groups at 0x02980000 (250×512)
            const rxgUsedBuf  = await this._readRegion(0x025c0b10, 32);
            const rxgBuf      = await this._readRegion(0x02980000, 250 * 512);
            const rx_group_list = this._parseRxGroupList(rxgUsedBuf, rxgBuf);

            // Encryption codes: basic keys (32 × 2 bytes at 0x024c1700, optional) and
            // enhanced keys (32 entries × 40 bytes at 0x024c1800)
            const basicEncBuf = await this._readOptionalRegion(0x024c1700, 32 * 2, 'The basic encryption keys were not read', warnings);
            const encryption  = basicEncBuf ? this._parseBasicEncryption(basicEncBuf) : [];
            const encBuf      = await this._readRegion(0x024c1800, 32 * 40);
            const enhanced_encryption = this._parseEnhancedEncryption(encBuf);

            // ARC4 keys (qdmr D878UVCodeplug): 255 records of 16 bytes at 0x025c0c00, and a 32-byte
            // in-use bitmap right after them at 0x025c1c00. Firmware without ARC4 may not answer
            // for this area, which must not fail the whole read, so an error here gives no keys.
            const arc4Buf     = await this._readOptionalRegion(0x025c0c00, 255 * 16, 'ARC4 keys were not read', warnings);
            const arc4UsedBuf = arc4Buf && await this._readOptionalRegion(0x025c1c00, 32, 'ARC4 keys were not read', warnings);
            const arc4_encryption = arc4Buf && arc4UsedBuf ? this._parseARC4Encryption(arc4UsedBuf, arc4Buf) : [];

            // AES Encryption: 255 entries × 64 bytes at 0x024c4000
            const aesBuf      = await this._readRegion(0x024c4000, 255 * 64);
            const aes_encryption = this._parseAESEncryption(aesBuf);

            // Talk Alias Settings: from settingsMore (already read)
            const talk_alias_settings = this._parseTalkAliasSettings(settingsMore);

            onProgress?.(97, 'Reading & parsing analog address book, 5-Tone, 2-Tone & DTMF…', channels.length);

            // Analog Address Book: 128 entries × 24 bytes at 0x02940000
            const addrBookBuf    = await this._readRegion(0x02940000, 128 * 24);
            const analog_address_book = this._parseAnalogAddressBook(addrBookBuf);

            // 5-Tone: encode list (100×32), used bitmap (16), info IDs (16×32), general settings (112)
            const ftEncBuf       = await this._readRegion(0x024c0000, 100 * 32);
            const ftUsedBuf      = await this._readRegion(0x024c0c80, 16);
            const ftInfoBuf      = await this._readRegion(0x024c0d00, 16 * 32);
            // General settings block is 0x80 bytes at 0x024c1000 (qdmr FiveToneSettingsElement); the
            // fields start at +0x20, which _parseFiveTone accounts for.
            const ftGenBuf       = await this._readRegion(0x024c1000, 0x80);
            const five_tone      = this._parseFiveTone(ftEncBuf, ftUsedBuf, ftInfoBuf, ftGenBuf);

            // 2-Tone: encode (24×16), encode used (4), decode (24×32), decode used (4), general (16)
            const ttEncBuf       = await this._readRegion(0x024c1100, 24 * 16);
            const ttEncUsedBuf   = await this._readRegion(0x024c1280, 4);
            const ttDecBuf       = await this._readRegion(0x024c2400, 24 * 32);
            const ttDecUsedBuf   = await this._readRegion(0x024c2600, 4);
            const ttGenBuf       = await this._readRegion(0x024c1290, 16);
            const two_tone       = this._parseTwoTone(ttEncBuf, ttEncUsedBuf, ttDecBuf, ttDecUsedBuf, ttGenBuf);

            // DTMF: general settings (16), BOT ID (16), EOT ID (16), encode list M1-M16 (16×16)
            const dtmfGenBuf     = await this._readRegion(0x024c1080, 16);
            const dtmfBotBuf     = await this._readRegion(0x024c1090, 16);
            const dtmfEotBuf     = await this._readRegion(0x024c10a0, 16);
            const dtmfEncBuf     = await this._readRegion(0x02500500, 16 * 16);
            const dtmf           = this._parseDTMF(dtmfGenBuf, dtmfBotBuf, dtmfEotBuf, dtmfEncBuf);

            onProgress?.(98, 'Reading & parsing hot keys & device information…', channels.length);
            const hotKeyQuickCallBuf  = await this._readRegion(0x025c0000, 16);
            const hotKeyStateInfoBuf  = await this._readRegion(0x025c0100, 32 * 32);
            const hotKeyStateUsedBuf  = await this._readRegion(0x025c0b00, 4);
            const hotKeyComboBuf      = await this._readRegion(0x025c0500, 18 * 48);
            const hot_key = this._parseHotKey(hotKeyQuickCallBuf, hotKeyStateInfoBuf, hotKeyStateUsedBuf, hotKeyComboBuf);

            // Single 256-byte read covers radio type (0x02FA0000), special memory (0x02FA0020),
            // and all local info fields through maintained description (0x02FA0030..0x02FA00FF)
            const localInfoBuf = await this._readRegion(0x02FA0000, 256);
            const device_information  = this._parseDeviceInfo(localInfoBuf);
            const local_information   = this._parseLocalInfo(localInfoBuf);

            onProgress?.(99, 'Finalising codeplug…', channels.length);
            const power_on_settings  = this._parsePowerOnSettings(powerOnBuf);
            const zone_channel_sel   = this._parseZoneChannelSelection(zoneAChBuf, zoneBChBuf);

            const codeplug = {
                metadata: {
                    radio_model:    this.radioInfo?.model    || 'AT-D878UV',
                    firmware:       this.radioInfo?.firmware || 'unknown',
                    read_timestamp: new Date().toISOString(),
                    ...(warnings.length ? { warnings } : {})
                },
                common_settings: {
                    channels,
                    zones,
                    scan_lists,
                    roaming_channels,
                    roaming_zones,
                    fm,
                    auto_repeater_offsets,
                    device_information,
                    optional_settings: settings,
                    alarm_settings,
                    local_information,
                    hot_key,
                    aprs,
                    gps_roaming
                },
                digital: {
                    master_id,
                    radio_id_list,
                    contacts,
                    prefabricated_sms,
                    rx_group_list,
                    encryption,
                    enhanced_encryption,
                    aes_encryption,
                    arc4_encryption,
                    digital_contacts,
                    friends_list,
                    talk_alias_settings,
                    contact_id_table
                },
                analog: {
                    analog_address_book,
                    five_tone,
                    two_tone,
                    dtmf
                },
                other: {
                    power_on_settings,
                    zone_channel_selection: zone_channel_sel,
                }
            };

            onProgress?.(99, 'Saving to browser storage…', channels.length);
            await window.stateManager.setActiveCodeplug(codeplug, 'radio');

            onProgress?.(100, `Complete — ${channels.length} channels read successfully`, channels.length);
            await this._showPcMode();
            return codeplug;

        } finally {
            // No END here. The manufacturer's CPS leaves the session open after a read, and END
            // makes the radio restart. Leaving PC mode is the caller's choice: disconnect({ exitProgramming: true }).
        }
    }

    /**
     * Reads leave the radio's screen on "PC READ". Sending PROGRAM again, which the radio
     * accepts while in PC mode, brings it back to "PC Mode" (confirmed on a D878UVII, V101).
     * Cosmetic, so a failure here never fails the read.
     */
    async _showPcMode() {
        if (!this._writer || !this._buf) return;
        try {
            this._buf.drain();
            await this._write(this.CMD_PROGRAM);
            await this._buf.readExact(3, 1000);
        } catch (err) {
            console.warn('Could not return the radio screen to PC Mode:', err.message);
        }
    }

    // ── Private: handshake ────────────────────────────────────────────────────

    // Sequence as documented by anytone-flash-tools:
    //   Send "PROGRAM"  →  "QX\x06"  (radio shows "PC Mode" on screen)
    //   Send 0x02       →  ident response
    async _enterProgrammingMode() {
        const hex = (b) => '0x' + b.toString(16).padStart(2, '0');

        // A read leaves the radio in PC mode, as the manufacturer's CPS does: the session stays
        // open until it is closed or written to, and only exiting (END) restarts the radio. So
        // first ask whether a session is already open. A radio in PC mode answers the ident
        // request, and then there is no need to send PROGRAM (the radio accepts it, but it would only
        // change its screen). END is never sent here.
        try {
            await this._write(this.CMD_IDENT);
            await this._buf.readUntil(this.ACK, 700);
            this._buf.drain();
            console.log('Radio is already in PC mode, reusing the session');
            return;
        } catch (_) {
            // No answer: the radio is in normal mode, so enter PC mode below
        }
        this._buf.drain();
        await new Promise(r => setTimeout(r, 200));

        for (let attempt = 1; attempt <= 3; attempt++) {
            console.log(`PROGRAM attempt ${attempt}/3`);

            // Discard any stale bytes before sending
            this._buf.drain();
            await new Promise(r => setTimeout(r, 100));

            await this._write(this.CMD_PROGRAM);
            console.log('Sent PROGRAM, waiting for QX\\x06...');

            let resp;
            try {
                resp = await this._buf.readExact(3, 3000);
            } catch (_) {
                console.warn(`Attempt ${attempt}: no response to PROGRAM`);
                if (attempt < 3) {
                    await new Promise(r => setTimeout(r, 500));
                    continue;
                }
                throw new Error(
                    'Radio not responding to PROGRAM after 3 attempts.\n\n' +
                    'Make sure:\n' +
                    '• Radio is powered on\n' +
                    '• USB cable is connected\n' +
                    '• No other software is using the port\n' +
                    '• Try power-cycling the radio then clicking Read again'
                );
            }

            const rawHex = Array.from(resp).map(hex).join(' ');
            console.log(`Attempt ${attempt} PROGRAM response: ${rawHex}`);

            if (resp[0] === 0x51 && resp[1] === 0x58 && resp[2] === this.ACK) {
                console.log('Programming mode entered successfully');
                return;
            }

            console.warn(`Unexpected response: ${rawHex}, retrying…`);
            await new Promise(r => setTimeout(r, 500));
        }

        throw new Error('Programming mode handshake failed after 3 attempts — check console for response bytes');
    }

    async _identify() {
        await this._write(this.CMD_IDENT);
        // Response ends with 0x06: "ID878UV\0V100\0\x06"  (~17 bytes)
        // Use readUntil so we don't need to know the exact length.
        let resp;
        try {
            resp = await this._buf.readUntil(this.ACK, 3000);
        } catch (_) {
            // Ident is informational — carry on with defaults if radio doesn't answer
            return { model: 'AT-D878UV', firmware: 'unknown', raw: '' };
        }
        const raw = Array.from(resp).map(b => b.toString(16).padStart(2,'0')).join(' ');
        console.log('Radio ident raw:', raw);

        // Layout as documented by anytone-flash-tools (at_serial.py):
        //   resp[0:8]  = device name  e.g. "ID878UV2"  (null-padded)
        //   resp[8]    = band byte    e.g. 0x0e        (skip)
        //   resp[9:14] = firmware     e.g. "V101\0"
        //   resp[-1]   = 0x06 ACK (already consumed by readUntil)
        const toStr = (bytes) =>
            String.fromCharCode(...bytes).replace(/\x00.*$/, '').trim();
        const model    = toStr(resp.slice(0, 8)) || 'AT-D878UV';
        const firmware = toStr(resp.slice(9, 14)) || 'unknown';
        console.log(`Radio: ${model}, firmware: ${firmware}`);
        return { model, firmware, raw };
    }


    // ── Private: memory reading ───────────────────────────────────────────────

    /**
     * Read a region that some firmware may not answer for. On failure, return null, record a
     * warning, and clear the serial buffer so a late reply cannot be taken for the next answer.
     */
    async _readOptionalRegion(startAddr, totalBytes, message, warnings) {
        try {
            return await this._readRegion(startAddr, totalBytes);
        } catch (err) {
            console.warn(message + ':', err.message);
            warnings.push(message + ': ' + err.message);
            this._buf?.drain();
            await new Promise(r => setTimeout(r, 300));
            return null;
        }
    }

    /**
     * Read totalBytes from startAddr. With upTo, read only the first upTo bytes and leave the
     * rest zero: for tables where the used-entry bitmap shows the tail is empty, so the buffer
     * keeps its full shape but the radio is not asked for the unused part.
     */
    async _readRegion(startAddr, totalBytes, upTo = totalBytes) {
        const BLOCK = 128;
        const out   = new Uint8Array(totalBytes);
        const stop  = Math.min(upTo, totalBytes);
        let   off   = 0;

        while (off < stop) {
            const addr = startAddr + off;
            const len  = Math.min(BLOCK, stop - off);
            const data = await this._readBlock(addr, len);
            // Use actual received length (radio may return fewer bytes near region end)
            const got = Math.min(data.length, stop - off);
            out.set(data.subarray(0, got), off);
            off += got;
        }
        console.log(`Read section 0x${startAddr.toString(16)}: ${stop} bytes`);
        return out;
    }

    /** Issue one R command and return the data payload. Retries on bad frames. */
    async _readBlock(address, length) {
        const hex = (b) => b.toString(16).padStart(2, '0');
        const addrHex = address.toString(16).padStart(6, '0');

        // Command: 0x52 + address(4 bytes, big-endian) + length(1 byte)
        const cmd = new Uint8Array(6);
        cmd[0] = this.CMD_READ;
        cmd[1] = (address >> 24) & 0xFF;
        cmd[2] = (address >> 16) & 0xFF;
        cmd[3] = (address >>  8) & 0xFF;
        cmd[4] =  address        & 0xFF;
        cmd[5] = length;

        for (let attempt = 1; attempt <= 5; attempt++) {
            await this._write(cmd);

            // Read response by framing: header (6 bytes) → data (len from header) → cksum+ACK (2 bytes)
            // This matches the Python implementation which reads greedily and retries on bad frames.
            let header;
            try {
                header = await this._buf.readExact(6, 3000);
            } catch (_) {
                if (attempt < 5) { this._buf.drain(); continue; }
                throw new Error(`Read timeout at 0x${addrHex} after ${attempt} attempts`);
            }

            if (header[0] !== 0x57) {
                console.warn(`Bad header 0x${hex(header[0])} at 0x${addrHex}, attempt ${attempt} — retrying`);
                this._buf.drain();
                continue;
            }

            const dataLen = header[5];
            let tail;
            try {
                tail = await this._buf.readExact(dataLen + 2, 3000); // data + checksum + ACK
            } catch (_) {
                if (attempt < 5) { this._buf.drain(); continue; }
                throw new Error(`Read timeout (data) at 0x${addrHex} after ${attempt} attempts`);
            }

            if (tail[dataLen + 1] !== this.ACK) {
                console.warn(`Missing ACK at 0x${addrHex}, attempt ${attempt} — retrying`);
                this._buf.drain();
                continue;
            }

            const radioChecksum = tail[dataLen];
            // Checksum: sum(resp[1..5] + data) & 0xFF  — addr(4) + len(1) + data
            let sum = 0;
            for (let i = 1; i < 6; i++) sum += header[i];
            for (let i = 0; i < dataLen; i++) sum += tail[i];
            const expected = sum & 0xFF;

            if (expected !== radioChecksum) {
                console.warn(`Checksum @ 0x${addrHex}: expected 0x${hex(expected)}, got 0x${hex(radioChecksum)}, attempt ${attempt} — retrying`);
                this._buf.drain();
                continue;
            }

            if (dataLen !== length) {
                console.warn(`Block 0x${addrHex}: requested ${length} bytes, got ${dataLen}`);
            }
            return tail.slice(0, dataLen);
        }

        throw new Error(`Failed to read block at 0x${addrHex} after 5 attempts`);
    }

    // ── Private: channel parsing ──────────────────────────────────────────────

    _parseChannels(buf) {
        // buf is the concatenation of all sections; iterate records sequentially
        const channels = [];
        const total    = Math.floor(buf.length / this.CHANNEL_RECORD);
        let skippedEmpty = 0, skippedParse = 0;

        for (let i = 0; i < total && i < this.MAX_CHANNELS; i++) {
            const off = i * this.CHANNEL_RECORD;
            const rec = buf.slice(off, off + this.CHANNEL_RECORD);

            if (this._isEmpty(rec)) {
                skippedEmpty++;
            } else {
                const ch = this._parseChannelRecord(rec, i + 1);
                if (ch) channels.push(ch); else skippedParse++;
            }
        }
        return channels;
    }

    // Zone struct: 512 bytes per zone at 0x01000000 + 512 * zoneIndex
    // Layout: up to 250 × 2-byte channel IDs (little-endian), 0xFFFF = unused slot
    // Zone names: 32 bytes per zone at 0x02540000
    // Zones used: 32-byte bitmap at 0x024c1300
    _parseZones(usedBitmap, namesBuf, structsBuf) {
        const zones = [];
        for (let i = 0; i < 250; i++) {
            const byteIdx = Math.floor(i / 8);
            const bitIdx  = i % 8;
            if (!(usedBitmap[byteIdx] & (1 << bitIdx))) continue;

            const nameOff = i * 32;
            let name = '';
            for (let j = nameOff; j < nameOff + 32 && namesBuf[j] !== 0x00 && namesBuf[j] !== 0xFF; j++) {
                name += String.fromCharCode(namesBuf[j]);
            }
            if (!name) continue;

            // 250 channel slots × 2 bytes each = 500 bytes; remaining 12 bytes unused
            const structOff = i * 512;
            const channels  = [];
            for (let s = 0; s < 250; s++) {
                const id = structsBuf[structOff + s * 2] | (structsBuf[structOff + s * 2 + 1] << 8);
                if (id !== 0xFFFF) channels.push(id + 1); // stored 0-based, output 1-based
            }

            zones.push({ number: i + 1, name, channels });
        }
        return zones;
    }

    // Settings layout per at-d878uv_memory.md
    // Scanlist addresses: 250 lists, stride 0x200 within a bank of 16, new bank every 16 (+0x40000)
    _buildScanlistAddrs() {
        const addrs = [];
        for (let i = 0; i < 250; i++) {
            addrs.push(0x01080000 + Math.floor(i / 16) * 0x40000 + (i % 16) * 0x200);
        }
        return addrs;
    }

    // 144-byte scanlist record (confirmed from memory map hex dumps):
    // +0      PR   priority ch select (0=Off, 3=Both)
    // +1      (pad)
    // +2..3   PCH1 LE (0xFFFF = none)
    // +4..5   PCH2 LE (0xFFFF = none)
    // +6..7   LA   look_back_a (LE, ×0.1s)
    // +8..9   LB   look_back_b (LE, ×0.1s)
    // +10..11 DR   dropout_delay (LE, ×0.1s)
    // +12..13 DW   dwell_time (LE, ×0.1s)
    // +14     RV   revert channel
    // +15..30 name (16 bytes ASCII, null-terminated)  ← starts at 15, not 16
    // +32..131 channels (50×2 bytes LE, 0xFFFF=empty)
    _parseScanLists(usedBitmap, bufs) {
        const lists = [];
        const str = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        const REVERT = ['Selected','Selected+TalkBack','Priority Ch1','Priority Ch2',
                        'Last Called','Last Used','Priority Ch1+TalkBack','Priority Ch2+TalkBack'];
        for (let i = 0; i < 250; i++) {
            const b    = bufs[i];
            const pch1 = b[2] | (b[3] << 8);
            const pch2 = b[4] | (b[5] << 8);
            const name = str(b, 15, 16);
            if (!name) continue;
            const channels = [];
            for (let s = 0; s < 50; s++) {
                const id = b[32 + s * 2] | (b[32 + s * 2 + 1] << 8);
                if (id !== 0xFFFF) channels.push(id + 1);
            }
            lists.push({
                number:             i + 1,
                name,
                priority_ch_select: b[0] === 0x03 ? 'Both' : 'Off',
                priority_ch1:       pch1 === 0xFFFF ? null : pch1 + 1,
                priority_ch2:       pch2 === 0xFFFF ? null : pch2 + 1,
                look_back_a:        ((b[6] | (b[7] << 8)) / 10).toFixed(1) + 's',
                look_back_b:        ((b[8] | (b[9] << 8)) / 10).toFixed(1) + 's',
                dropout_delay:      ((b[10] | (b[11] << 8)) / 10).toFixed(1) + 's',
                dwell_time:         ((b[12] | (b[13] << 8)) / 10).toFixed(1) + 's',
                revert:             REVERT[b[14]] ?? b[14],
                channels
            });
        }
        return lists;
    }

    // Roaming channels: 32 bytes each at 0x01040000 + 32*i, up to 250
    _parseRoamingChannels(usedBitmap, buf) {
        const channels = [];
        for (let i = 0; i < 250; i++) {
            const byte = Math.floor(i / 8), bit = i % 8;
            if (!(usedBitmap[byte] & (1 << bit))) continue;
            const off = i * 32;
            const rx = this._bcdToMHz(buf, off);
            const tx = this._bcdToMHz(buf, off + 4);
            let name = '';
            for (let j = off + 10; j < off + 26 && buf[j] !== 0x00 && buf[j] !== 0xFF; j++)
                name += String.fromCharCode(buf[j]);
            const cc = buf[off + 8];
            const sl = buf[off + 9];
            channels.push({
                number: i + 1,
                name:   name.trim(),
                rx_frequency: rx.toFixed(5),
                tx_frequency: (tx === 0 ? rx : tx).toFixed(5),
                color_code:   cc === 0x10 ? null : cc,
                slot:         sl === 0x02 ? null : sl + 1
            });
        }
        return channels;
    }

    // Roaming zones: 128 bytes each at 0x01043000 + 128*i, up to 64 zones
    // First 64 bytes: roaming channel member IDs (1 byte each, 0-based)
    // Bytes 64-79: name (16 bytes ASCII)
    _parseRoamingZones(usedBitmap, buf) {
        const zones = [];
        for (let i = 0; i < 64; i++) {
            const byte = Math.floor(i / 8), bit = i % 8;
            if (!(usedBitmap[byte] & (1 << bit))) continue;
            const off = i * 128;
            let name = '';
            for (let j = off + 64; j < off + 80 && buf[j] !== 0x00 && buf[j] !== 0xFF; j++)
                name += String.fromCharCode(buf[j]);
            name = name.trim();
            if (!name) continue;
            const members = [];
            for (let j = 0; j < 64 && buf[off + j] !== 0xFF; j++)
                members.push(buf[off + j] + 1);
            zones.push({ number: i + 1, name, roaming_channels: members });
        }
        return zones;
    }

    // FM: 100 channels × 4 bytes at 0x02480000, BCD frequency in 100 Hz units
    // usedBuf: 16-byte bitmap (0x02480210), scanBuf: 16-byte scan bitmap (0x02480220)
    _parseFM(buf, usedBuf, scanBuf) {
        const channels = [];
        for (let i = 0; i < 100; i++) {
            const byte = Math.floor(i / 8), bit = i % 8;
            if (!(usedBuf[byte] & (1 << bit))) continue;
            const off = i * 4;
            // 4-byte BCD, 100 Hz units: 0x00 0x92 0x90 0x00 is 929000 x 100 Hz = 92.90 MHz
            let hz100 = 0;
            for (let k = 0; k < 4; k++) hz100 = hz100 * 100 + ((buf[off + k] >> 4) & 0xF) * 10 + (buf[off + k] & 0xF);
            const freq = (hz100 / 10000).toFixed(2);
            const scan = !!(scanBuf[byte] & (1 << bit));
            channels.push({ number: i + 1, frequency: freq + ' MHz', scan });
        }
        return { channels };
    }

    // Auto repeater offsets: 4-byte little-endian × 250 entries, resolution 10 Hz
    _parseAutoRepeaterOffsets(buf) {
        const offsets = [];
        for (let i = 0; i < 250; i++) {
            const raw = buf[i*4] | (buf[i*4+1]<<8) | (buf[i*4+2]<<16) | (buf[i*4+3]<<24);
            if (raw === 0) continue;
            offsets.push({ number: i + 1, offset_mhz: (raw * 10 / 1_000_000).toFixed(4) });
        }
        return offsets;
    }

    // APRS: 256-byte general block (0x02501000), sending text (0x02501200),
    //       GPS template (0x02501280), analog receive list (0x02501800)
    // Layout per at-d878uv_memory.md:
    //   0x00-03  TF  TX frequency (BCD)
    //   0x04     TD  TX delay (×20ms)
    //   0x05     ST  send sub-tone: 0=Off,1=CTCSS,2=DCS
    //   0x06     AI  manual TX interval (s)
    //   0x07     AI  auto TX interval (×30s, 0=Off)
    //   0x08     FB  fixed beacon: 0=GPS,1=Fixed
    //   0x09-0c  LA  latitude (deg,min,frac,sign)
    //   0x0d-11  LO  longitude (deg×2,min,frac,sign)
    //   0x12-17  DC  dest callsign (6 bytes ASCII)
    //   0x18     DI  dest SSID
    //   0x19-1e  CS  your callsign (6 bytes ASCII)
    //   0x1f     ID  SSID
    //   0x20-33  SP  signal path (20 bytes ASCII)
    //   0x34     ST  symbol table
    //   0x35     MI  map icon
    //   0x36     PW  TX power: 0=Low,1=Mid,2=High,3=Turbo
    //   0x37     PT  prewave time (×10ms)
    //   0x40-4f  RC  report channels (8×2 bytes LE)
    //   0x50-6f  TG  APRS TG (8×4 bytes BCD)
    //   0x70-77  CT  call type per channel (8×1 byte)
    //   0x78     RO  roaming support
    //   0x79-80  SL  slot per channel (8×1 byte)
    //   0x81     RD  repeater activation delay
    //   0x82     AD  APRS display time
    //   0xa4-a5  AA  APRS altitude (ft, LE)
    //   0xa6     O1  other options 1 (bitmask)
    //   0xa7     O2  other options 2 (bitmask)
    //   0xb0-cf  F1-F8  analog TX frequencies (8×4 bytes BCD)
    _parseAPRS(buf, textBuf, gpsTplBuf, analogBuf) {
        const bcdFreq = (b, off) => this._bcdToMHz(b, off).toFixed(5) + ' MHz';
        const str = (b, off, len) => {
            let s = '';
            for (let i = off; i < off + len && b[i] !== 0x00 && b[i] !== 0xFF; i++)
                s += String.fromCharCode(b[i]);
            return s.trim();
        };
        const bcdId = (b, off) => {
            let s = '';
            for (let i = 0; i < 4; i++) {
                const hi = (b[off+i] >> 4) & 0xF, lo = b[off+i] & 0xF;
                if (hi !== 0xF) s += hi; if (lo !== 0xF) s += lo;
            }
            return s.replace(/^0+/, '') || null;   // an all-zero ID is an empty slot
        };

        // ── Digital APRS (GPS position reporting) ────────────────────────────
        // Offsets follow qdmr's D878UVCodeplug::APRSSettingsElement. On a D878UVII they put the
        // callsigns, path and symbol where the text is: "APAT81", "KF0WMG", "WIDE1-1,WIDE2-2".
        const lat_deg = buf[0x0e], lat_min = buf[0x0f], lat_frac = buf[0x10];
        const lon_deg = buf[0x12];
        const lon_min = buf[0x13], lon_frac = buf[0x14];

        const symbol_table = buf[0x39] >= 0x20 && buf[0x39] < 0x7f
            ? String.fromCharCode(buf[0x39]) : `0x${buf[0x39].toString(16).padStart(2,'0')}`;
        const map_icon = buf[0x3a] >= 0x20 && buf[0x3a] < 0x7f
            ? String.fromCharCode(buf[0x3a]) : `0x${buf[0x3a].toString(16).padStart(2,'0')}`;
        const CALL_TYPE = ['Private Call','Group Call','All Call'];
        const SLOT     = ['Channel Slot','Slot 1','Slot 2'];
        const RPT_DLY  = { 0x00:'Off', 0x01:'100ms', 0x03:'300ms', 0x10:'1000ms' };
        const DISP_TIME= ['3s','4s','5s','6s','7s','8s','9s','10s','11s','12s','13s','14s','15s','Infinity'];
        const O1_BITS  = ['Position','MIC-E','Object','Item','Message','WX Report','NMEA Report','Status Report'];

        const report_channels = [];
        for (let i = 0; i < 8; i++) {
            const id = buf[0x40 + i*2] | (buf[0x41 + i*2] << 8);
            report_channels.push(id === 0x0FA2 ? 'Current' : id + 1);
        }
        const tg_list = [];
        for (let i = 0; i < 8; i++) {
            const tg   = bcdId(buf, 0x50 + i*4);
            const ct   = buf[0x70 + i];
            const slot = buf[0x79 + i];
            if (tg) tg_list.push({ tg, call_type: CALL_TYPE[ct] ?? ct, slot: SLOT[slot] ?? slot });
        }
        const other_options = O1_BITS.filter((_, b) => buf[0xa8] & (1 << b));
        if (buf[0xa9] & 0x01) other_options.push('Other');

        const digital = {
            tx_frequency:       bcdFreq(buf, 0xac),          // first of the FM frequencies
            tx_delay:           buf[0x05] * 20 + 'ms',
            send_sub_tone:      ['Off','CTCSS','DCS'][buf[0x06]] ?? buf[0x06],
            manual_tx_interval: buf[0x0a] + 's',
            auto_tx_interval:   buf[0x0b] === 0 ? 'Off' : (buf[0x0b] * 30) + 's',
            fixed_beacon:       buf[0x0d] ? 'On' : 'Off',
            latitude:           `${lat_deg}°${lat_min}.${lat_frac.toString().padStart(2,'0')}'${buf[0x11] ? 'S' : 'N'}`,
            longitude:          `${lon_deg}°${lon_min}.${lon_frac.toString().padStart(2,'0')}'${buf[0x15] ? 'W' : 'E'}`,
            dest_callsign:      str(buf, 0x16, 6),
            dest_ssid:          buf[0x1c],
            your_callsign:      str(buf, 0x1d, 6),
            ssid:               buf[0x23],
            signal_path:        str(buf, 0x24, 21),
            symbol_table,
            map_icon,
            tx_power:           ['Low','Mid','High','Turbo'][buf[0x3b]] ?? buf[0x3b],
            prewave_time:       buf[0x3c] * 10 + 'ms',
            roaming_support:    buf[0x78] ? 'On' : 'Off',
            repeater_delay:     RPT_DLY[buf[0x81]] ?? buf[0x81],
            display_time:       DISP_TIME[buf[0x82]] ?? buf[0x82],
            altitude_ft:        buf[0xa6] | (buf[0xa7] << 8),
            other_options,
            report_channels,
            tg_list,
            sending_text:       str(textBuf, 0, 60),
            gps_template:       str(gpsTplBuf, 0, 32),
        };

        // ── Analog APRS ───────────────────────────────────────────────────────
        // 8 analog TX frequencies embedded in main buf at 0xac (8×4 bytes BCD, qdmr fmFrequencies)
        const analog_tx_frequencies = [];
        for (let i = 0; i < 8; i++) {
            const freq = this._bcdToMHz(buf, 0xac + i * 4);
            if (freq > 0) analog_tx_frequencies.push({ number: i + 1, frequency: freq.toFixed(5) + ' MHz' });
        }

        // Analog receive list: 32 entries × 8 bytes (RA + callsign×6 + SSID)
        const analog_rx_list = [];
        for (let i = 0; i < 32; i++) {
            const off  = i * 8;
            const call = str(analogBuf, off + 1, 6);
            if (!call) continue;
            analog_rx_list.push({
                number:        i + 1,
                receive_allow: analogBuf[off] ? 'On' : 'Off',
                callsign:      call,
                ssid:          analogBuf[off + 7] === 0x0F ? 'Off' : analogBuf[off + 7],
            });
        }

        const analog = { analog_tx_frequencies, analog_rx_list };

        return { digital, analog };
    }

    _parseSettings(m, x) {
        const u16le = (buf, off) => buf[off] | (buf[off+1] << 8);
        const u32le = (buf, off) => buf[off] | (buf[off+1]<<8) | (buf[off+2]<<16) | (buf[off+3]<<24);
        const freq  = (buf, off) => ((u32le(buf, off) * 10) / 1_000_000).toFixed(4) + ' MHz';
        const KEY_NAMES = [
            'Off','Voltage','Power','Repeater','Reverse','Digital Encryption','Call','Vox',
            'V/M','Sub PTT','Scan','FM','Alarm','Record Switch','Record','SMS','Dial',
            'GPS Information','Monitor','Main Channel Switch',
            'Hot Key 1','Hot Key 2','Hot Key 3','Hot Key 4','Hot Key 5','Hot Key 6',
            'Work Alone','Nuisance Delete','Digital Monitor','Sub CH Switch','Priority Zone',
            'VFO Scan','MIC Sound Quality','LastCall Reply','Channel Type Switch','Ranging',
            'Roaming','Channel Ranging','Max Volume','Slot Switch','APRS Type Switch',
            'Zone Select','Timed Roaming Set','APRS Set','Mute Timing','CTC/DCS Set',
            'TBST Send','Bluetooth','GPS','Ch.Name','CDT Scan'
        ];
        const key = (v) => KEY_NAMES[v] ?? `0x${v.toString(16)}`;
        const TOT_MAP  = ['Off','30s','60s','90s','120s','150s','180s','210s','240s'];
        const STEP_MAP = ['2.5K','5K','6.25K','10K','12.5K','20K','25K','30K','50K'];
        const BD_MAP   = ['Always','5s','10s','15s','20s','25s','30s','1m','2m','3m','4m','5m','15m','30m','45m','60m'];
        const COLOR_MAP= ['Orange','Red','Yellow','Green','Turquoise','Blue','White'];

        return {
            // 0x02500000 row 0
            key_tone:           m[0x00] ? 'Ring' : 'Off',
            display_mode:       m[0x01] ? 'Frequency' : 'Channel',
            key_lock:           m[0x02] ? 'Auto' : 'Man',
            auto_shutdown:      ['Off','10min','30min','60min','120min'][m[0x03]] ?? m[0x03],
            tot:                TOT_MAP[m[0x04]] ?? m[0x04],
            language:           m[0x05] ? 'German' : 'English',
            power_on_interface: ['Default','Custom Char','Custom Picture'][m[0x06]] ?? m[0x06],
            power_on_password:  m[0x07] ? 'On' : 'Off',
            freq_step:          STEP_MAP[m[0x08]] ?? m[0x08],
            squelch_a:          m[0x09] === 0 ? 'Off' : m[0x09],
            squelch_b:          m[0x0a] === 0 ? 'Off' : m[0x0a],
            power_save:         ['Off','1:1','2:1'][m[0x0b]] ?? m[0x0b],
            vox_level:          m[0x0c] === 0 ? 'Off' : m[0x0c],
            vox_delay:          (m[0x0d] * 0.1 + 0.5).toFixed(1) + 's',
            vfo_scan_type:      ['TO','CO','SE'][m[0x0e]] ?? m[0x0e],
            mic_gain:           m[0x0f] + 1,
            // 0x02500010 row 1 — programmable keys
            pf1_short:          key(m[0x10]),
            pf2_short:          key(m[0x11]),
            pf3_short:          key(m[0x12]),
            p1_short:           key(m[0x13]),
            p2_short:           key(m[0x14]),
            vfo_mr_a:           m[0x15] ? 'VFO' : 'MEM',
            vfo_mr_b:           m[0x16] ? 'VFO' : 'MEM',
            ste_type:           ['Off','Silent','120°','180°','240°'][m[0x17]] ?? m[0x17],
            ste_no_signal:      ['Off','55.2Hz','259.2Hz'][m[0x18]] ?? m[0x18],
            group_call_hold:    m[0x19] === 0x1f ? '30min' : m[0x19] === 0x20 ? 'Infinite' : m[0x19] + 's',
            person_call_hold:   m[0x1a] === 0x1f ? '30min' : m[0x1a] === 0x20 ? 'Infinite' : m[0x1a] + 's',
            prewave_time:       (m[0x1b] * 20) + 'ms',
            wake_head_period:   (m[0x1c] * 20) + 'ms',
            fm_work_channel:    m[0x1d] + 1,
            fm_mode:            m[0x1e] ? 'VFO' : 'MEM',
            zone_a:             m[0x1f] + 1,
            // 0x02500020 row 2
            zone_b:             m[0x20] + 1,
            record_function:    m[0x22] ? 'On' : 'Off',
            dtmf_tx_time:       ['50ms','100ms','200ms','300ms','500ms'][m[0x23]] ?? m[0x23],
            man_down:           m[0x24] ? 'On' : 'Off',
            display_brightness: m[0x26] + 1,
            backlight_duration: BD_MAP[m[0x27]] ?? m[0x27],
            gps:                m[0x28] ? 'On' : 'Off',
            sms_alert:          m[0x29] ? 'Ring' : 'Off',
            fm_monitor:         m[0x2b] ? 'On' : 'Off',
            main_channel:       m[0x2c] ? 'B' : 'A',
            sub_channel_mode:   m[0x2d] ? 'On' : 'Off',
            tbst:               ['1000Hz','1450Hz','1750Hz','2100Hz'][m[0x2e]] ?? m[0x2e],
            call_alert:         m[0x2f] ? 'Ring' : 'None',
            // 0x02500030 row 3
            time_zone:          'GMT' + (m[0x30] - 12),
            call_tone:          ['Off','Digital','Analog','Digital&Analog'][m[0x31]] ?? m[0x31],
            digi_call_reset_tone: m[0x32] ? 'On' : 'Off',
            vox_detection:      ['Built-in Mic','External Mic','Both'][m[0x33]] ?? m[0x33],
            work_mode:          m[0x34] ? 'Professional' : 'Amateur',
            idle_channel_tone:  m[0x36] ? 'On' : 'Off',
            menu_exit_time:     (m[0x37] * 5 + 5) + 's',
            filter_own_id:      m[0x38] ? 'On' : 'Off',
            startup_sound:      m[0x39] ? 'On' : 'Off',
            call_end_prompt:    m[0x3a] ? 'On' : 'Off',
            max_volume:         m[0x3b] === 0 ? 'Indoors' : m[0x3b],
            remote_stun_kill:   m[0x3c] ? 'On' : 'Off',
            remote_monitor:     m[0x3e] ? 'On' : 'Off',
            get_gps:            m[0x3f] ? 'On' : 'Off',
            // 0x02500040 row 4 — long keys
            pf1_long:           key(m[0x41]),
            pf2_long:           key(m[0x42]),
            pf3_long:           key(m[0x43]),
            p1_long:            key(m[0x44]),
            p2_long:            key(m[0x45]),
            long_key_time:      (m[0x46] + 1) + 's',
            volume_change_prompt: m[0x47] ? 'On' : 'Off',
            auto_repeater_a:    ['Off','Positive','Negative'][m[0x48]] ?? m[0x48],
            digital_monitor:    ['Off','Single Slot','Double Slot'][m[0x49]] ?? m[0x49],
            digital_monitor_cc: m[0x4a] ? 'Same' : 'Any',
            digital_monitor_id: m[0x4b] ? 'Same' : 'Any',
            monitor_slot_hold:  m[0x4c] ? 'On' : 'Off',
            last_caller:        ['Off','Display ID','Display Callsign','Show Both'][m[0x4d]] ?? m[0x4d],
            man_down_delay:     m[0x4f] + 's',
            // 0x02500050 row 5
            analog_call_hold:   m[0x50] + 's',
            time_display:       m[0x51] ? 'On' : 'Off',
            max_headphone_vol:  m[0x52] === 0 ? 'Indoors' : m[0x52],
            enhance_sound:      m[0x57] ? 'On' : 'Off',
            vfo_scan_start_uhf: freq(m, 0x58),
            vfo_scan_end_uhf:   freq(m, 0x5c),
            // 0x02500060 row 6
            vfo_scan_start_vhf: freq(m, 0x60),
            vfo_scan_end_vhf:   freq(m, 0x64),
            auto_repeater1_uhf: m[0x68] === 0xff ? 'Off' : m[0x68],
            auto_repeater1_vhf: m[0x69] === 0xff ? 'Off' : m[0x69],
            call_maintained:    m[0x6e] ? 'On' : 'Off',
            priority_zone_a:    m[0x6f] === 0 ? 'Off' : m[0x6f],
            // 0x02500050 and later, qdmr D878UV GeneralSettingsElement offsets
            gps_template:       m[0x53] ? 'On' : 'Off',
            priority_zone_b:    m[0x70] === 0 ? 'Off' : m[0x70],
            record_delay:       (m[0xae] * 0.2).toFixed(1) + 's',
            call_display_mode:  m[0xaf] ? 'Call Sign' : 'Name',
            ranging_interval:   m[0xb5] + 's',
            show_current_contact: m[0xb9] ? 'On' : 'Off',
            key_tone_level:     m[0xbb] === 0 ? 'Adjustable' : m[0xbb],
            call_sign_color:    COLOR_MAP[m[0xbc]] ?? m[0xbc],
            ranging_display:    m[0xbd] ? 'Feet' : 'Meters',
            knob_lock:          (m[0xbe] & 0x01) ? 'On' : 'Off',
            keyboard_lock:      (m[0xbe] & 0x02) ? 'On' : 'Off',
            side_key_lock:      (m[0xbe] & 0x08) ? 'On' : 'Off',
            profession_lock:    (m[0xbe] & 0x10) ? 'On' : 'Off',
            show_last_heard:    m[0xc2] ? 'On' : 'Off',
            sms_format:         ['Motorola','Hytera','DMR'][m[0xc3]] ?? m[0xc3],
            // 0x025000d0 row 13
            auto_repeater_b:    ['Off','Positive','Negative'][m[0xd4]] ?? m[0xd4],
            default_startup_ch: m[0xd7] ? 'On' : 'Off',
            startup_zone_a:     m[0xd8] + 1,
            startup_zone_b:     m[0xd9] + 1,
            startup_channel_a:  m[0xda] === 0xff ? 'VFO' : m[0xda] + 1,
            startup_channel_b:  m[0xdb] === 0xff ? 'VFO' : m[0xdb] + 1,
            // 0x025000e0 row 14
            separate_display:   m[0xe2] ? 'On' : 'Off',
            keep_last_caller:   m[0xe3] ? 'On' : 'Off',
            // 0x02501400 — more optional settings
            auto_repeater2_uhf: x[0x22] === 0xff ? 'Off' : x[0x22],
            auto_repeater2_vhf: x[0x23] === 0xff ? 'Off' : x[0x23],
            gps_mode:           ['GPS','BDS','GPS+BDS','GLONASS','GPS+GLONASS','BDS+GLONASS','GPS+BDS+GLONASS'][x[0x35]] ?? x[0x35],
            ste_time:           (x[0x36] * 10) + 'ms',
        };
    }

    // Analog address book (qdmr DTMFContactElement): 128 records of 24 bytes at 0x02940000.
    //   0x00-06  digits, two per byte, high nibble first, as 0-9 A-D * #
    //   0x07     number of digits (1 to 14)
    //   0x08-17  name (16 bytes ASCII)
    _parseAnalogAddressBook(buf) {
        const list = [];
        const DIGITS = '0123456789ABCD*#';
        for (let i = 0; i < 128; i++) {
            const off = i * 24;
            const n = buf[off + 7];
            if (n === 0 || n > 14) continue;   // blank, erased or half erased slot
            let phone_number = '';
            for (let k = 0; k < n; k++) {
                const byte = buf[off + (k >> 1)];
                phone_number += DIGITS[(k % 2 === 0) ? (byte >> 4) & 0x0F : byte & 0x0F];
            }
            let name = '';
            for (let j = off + 8; j < off + 24 && buf[j] !== 0x00 && buf[j] !== 0xFF; j++)
                name += String.fromCharCode(buf[j]);
            list.push({ number: i + 1, phone_number, name: name.trim() });
        }
        return list;
    }

    // 5-Tone: encode list (0x024c0000, 100×32), used bitmap (0x024c0c80, 16 bytes),
    //         info IDs (0x024c0d00, 16×32 bytes), general settings (0x024c1000, 0x80 bytes)
    // Encode record layout: ES(1) + LI(1) + TI(1) + EI(20 BCD) + NA(7 ASCII) + padding
    // Info ID record layout: FO(1) + DR(1) + LI(1) + II(12) + FN(7 ASCII) + padding (32 bytes)
    // General settings layout, offsets from 0x024c1000 (qdmr anytone_5tonesettings.txt and the
    // hex dump in anytone-flash-tools). The parser reads genBuf from +0x20:
    //   0x20 unused
    //   0x21 DR DS LI DT SI(7 bytes, BCD, up to 14 digits)
    //   0x2c TL PI AR DF SS ?? SC ST
    //   0x34 DT FD PT
    _parseFiveTone(encBuf, usedBuf, infoBuf, genBuf) {
        const STANDARDS = ['ZVEI1','ZVEI2','ZVEI3','PZVEI','DZVEI','PDZVEI','CCIR1','CCIR2','PCCIR','EEA','EuroSignal','NATEL','MODAT','CCITT','EIA'];  // qdmr FiveToneIDElement::Standard
        const DEC_RESP  = ['None','Beep Tone','Beep Tone & Respond'];
        const FUNC_OPT  = ['Squelch Off','Call All','Emergency Alarm','Remotely Kill','Remotely Stun','Remotely Wake Up','Group Call'];
        const bcdId = (buf, off, len) => {
            let s = '';
            for (let i = 0; i < Math.ceil(len/2) && i < 20; i++) {
                const hi = (buf[off+i] >> 4) & 0xF, lo = buf[off+i] & 0xF;
                if (hi <= 9) s += hi; if (lo <= 9 && s.length < len) s += lo;
            }
            return s || null;
        };
        const str = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off+len && buf[i] !== 0x00; i++) s += String.fromCharCode(buf[i]);
            return s.trim();
        };

        const encode_list = [];
        for (let i = 0; i < 100; i++) {
            const byteIdx = Math.floor(i/8), bit = i%8;
            if (!(usedBuf[byteIdx] & (1<<bit))) continue;
            const off = i * 32;
            const es  = encBuf[off], li = encBuf[off+1], ti = encBuf[off+2];
            const id  = bcdId(encBuf, off+3, li);
            const nm  = str(encBuf, off+24, 7);
            encode_list.push({ number: i+1, standard: STANDARDS[es] ?? es, tone_time_ms: ti, encode_id: id, name: nm });
        }

        const info_ids = [];
        for (let i = 0; i < 16; i++) {
            const off = i * 32;
            if (infoBuf[off] === 0x00 && infoBuf[off+1] === 0x00 && infoBuf[off+2] === 0x00) continue;
            const fo = infoBuf[off], dr = infoBuf[off+1], li = infoBuf[off+2];
            const id = bcdId(infoBuf, off+3, li);
            const fn = str(infoBuf, off+20, 7);
            info_ids.push({ number: i+1, function: FUNC_OPT[fo] ?? fo, decode_response: DEC_RESP[dr] ?? dr, info_id: id, name: fn });
        }

        // General settings: 0x80 bytes at 0x024c1000. Byte 0x20 is unused and the fields follow it
        // (qdmr anytone_5tonesettings.txt, and the hex dump in anytone-flash-tools).
        const g = genBuf.subarray(0x20);
        const stopCode = (v) => v === 0 ? 'Off' : (v >= 10 && v <= 15 ? String.fromCharCode(0x41 + v - 10) : String(v));
        const general = {
            decode_response:    DEC_RESP[g[0x01]]          ?? g[0x01],
            decode_standard:    STANDARDS[g[0x02]]         ?? g[0x02],
            decode_id_length:   g[0x03],
            decode_time_ms:     g[0x04],
            self_id:            bcdId(g, 0x05, Math.min(g[0x03], 14)),
            time_lapse_ms:      g[0x0c] * 10,
            ptt_id:             g[0x0d] === 0 ? 'Off' : g[0x0d],
            auto_reset_s:       this._autoResetSeconds(g[0x0e]),
            first_delay_ms:     g[0x0f] * 10,
            side_tone:          g[0x10] ? 'On' : 'Off',
            stop_code:          stopCode(g[0x12]),
            stop_time_ms:       g[0x13] * 10,
            decode_time2_ms:    g[0x14] * 10,
            first_delay2_ms:    g[0x15] * 10,
            pre_time_ms:        g[0x16] * 10,
        };

        return { encode_list, info_ids, general };
    }

    // 2-Tone: encode (0x024c1100, 24×16), decode (0x024c2400, 24×32), general (0x024c1290, 16)
    // Encode layout: freq1(2 LE) + freq2(2 LE) + NA(7 ASCII) + padding (16 bytes)
    // Decode layout: freq1(2 LE) + freq2(2 LE) + DR(1) + NA(7 ASCII) + padding (32 bytes)
    // General layout: 1D(1) 2D(1) LD(1) GA(1) AR(1) ST(1)  (offsets 0x08-0x0d)
    _parseTwoTone(encBuf, encUsedBuf, decBuf, decUsedBuf, genBuf) {
        const DEC_RESP = ['None','Beep Tone','Beep Tone & Respond'];
        const str = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off+len && buf[i] !== 0x00; i++) s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        const freq = (buf, off) => ((buf[off] | (buf[off+1]<<8)) / 10).toFixed(1) + ' Hz';

        const encode_list = [];
        for (let i = 0; i < 24; i++) {
            const byteIdx = Math.floor(i/8), bit = i%8;
            if (!(encUsedBuf[byteIdx] & (1<<bit))) continue;
            const off = i * 16;
            encode_list.push({
                number: i+1,
                freq1: freq(encBuf, off),
                freq2: freq(encBuf, off+2),
                name:  str(encBuf, off+8, 7),
            });
        }

        const decode_list = [];
        for (let i = 0; i < 24; i++) {
            const byteIdx = Math.floor(i/8), bit = i%8;
            if (!(decUsedBuf[byteIdx] & (1<<bit))) continue;
            const off = i * 32;
            decode_list.push({
                number:          i+1,
                freq1:           freq(decBuf, off),
                freq2:           freq(decBuf, off+2),
                decode_response: DEC_RESP[decBuf[off+4]] ?? decBuf[off+4],
                name:            str(decBuf, off+5, 7),
            });
        }

        const general = {
            // qdmr TwoToneSettingsElement: tone durations in 100 ms units from 0x09, auto reset in seconds
            tone1_duration_s:    (genBuf[0x09] / 10).toFixed(1),
            tone2_duration_s:    (genBuf[0x0a] / 10).toFixed(1),
            long_tone_duration_s:(genBuf[0x0b] / 10).toFixed(1),
            gap_time_ms:         genBuf[0x0c] * 10,   // qdmr's doc says 10 ms steps, its code 100 ms; the raw value is 0 on the radio checked
            auto_reset_s:        this._autoResetSeconds(genBuf[0x0d]),
            side_tone:           genBuf[0x0e] ? 'On' : 'Off',
        };

        return { encode_list, decode_list, general };
    }

    // DTMF: general settings (0x024c1080, 16), BOT (0x024c1090, 16), EOT (0x024c10a0, 16),
    //       encode list M1-M16 (0x02500500, 16×16 bytes, digits 0x00-0x09, 0xFF=unused)
    // General layout: IN(1) GC(1) DR(1) PT(1) FD(1) AR(1) SI(3) TL(1) PI(1) PP(1) DC(1) ST(1)
    _parseDTMF(genBuf, botBuf, eotBuf, encBuf) {
        const DTMF_CHAR = { 0x00:'0',0x01:'1',0x02:'2',0x03:'3',0x04:'4',0x05:'5',0x06:'6',0x07:'7',
                            0x08:'8',0x09:'9',0x0a:'A',0x0b:'B',0x0c:'C',0x0d:'D',0x0e:'*',0x0f:'#' };
        const dtmfStr = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off+len && buf[i] !== 0xFF; i++)
                s += DTMF_CHAR[buf[i]] ?? '';
            return s || null;
        };

        const encode_list = [];
        for (let i = 0; i < 16; i++) {
            const off = i * 16;
            const code = dtmfStr(encBuf, off, 16);
            if (code) encode_list.push({ number: i+1, code });
        }

        const g = genBuf;
        return {
            general: {
                interval_character: DTMF_CHAR[g[0x00]] ?? g[0x00],
                group_code:         g[0x01] === 0x00 ? 'Off' : (DTMF_CHAR[g[0x01]] ?? g[0x01]),
                decode_response:    ['Off','Beep Tone','Beep Tone & Respond'][g[0x02]] ?? g[0x02],
                pre_time_ms:        g[0x03] * 10,
                first_digit_ms:     g[0x04] * 10,
                auto_reset_s:       this._autoResetSeconds(g[0x05]),
                self_id:            dtmfStr(g, 0x06, 3),
                time_lapse_ms:      g[0x09] * 10,
                ptt_id_pause_s:     g[0x0a],
                ptt_id:             g[0x0b] ? 'On' : 'Off',
                d_code_pause_s:     g[0x0c],
                side_tone:          g[0x0d] ? 'On' : 'Off',
            },
            ptt_id_bot: dtmfStr(botBuf, 0, 16),
            ptt_id_eot: dtmfStr(eotBuf, 0, 16),
            encode_list,
        };
    }

    // Radio ID List: 0x02580000, 250 entries × 32 bytes
    // Layout: RI(4 BCD) + NA(26 ASCII) + padding(2)
    _parseRadioIdList(buf) {
        const list = [];
        for (let i = 0; i < 250; i++) {
            const off = i * 32;
            // Check if empty (all 0x00 or 0xFF)
            if (buf[off] === 0x00 && buf[off+1] === 0x00 && buf[off+2] === 0x00 && buf[off+3] === 0x00) continue;
            if (buf[off] === 0xFF) continue;
            let id = '';
            for (let b = 0; b < 4; b++) {
                const hi = (buf[off+b] >> 4) & 0xF, lo = buf[off+b] & 0xF;
                if (hi !== 0xF) id += hi; if (lo !== 0xF) id += lo;
            }
            let name = '';
            for (let j = off+5; j < off+32 && buf[j] !== 0x00 && buf[j] !== 0xFF; j++)
                name += String.fromCharCode(buf[j]);
            if (id) list.push({ number: i + 1, dmr_id: id.replace(/^0+/, '') || id, name: name.trim() });
        }
        return list;
    }

    /** Number of leading bits that can be in use: highest set bit index + 1 (0 if none). */
    _highestUsedBit(bitmap, bits) {
        for (let i = bits - 1; i >= 0; i--) if (bitmap[i >> 3] & (1 << (i & 7))) return i + 1;
        return 0;
    }

    // Talk Groups / Contacts: fixed 100-byte records at 0x02680000
    // Layout per qdmr ContactElement (confirmed on a D878UVII, firmware V101):
    //   +0x00      CT   call type (0=Private, 1=Group, 2=All)
    //   +0x01..    NA   name (16 bytes ASCII, null-terminated)
    //   +0x23..26  ID   DMR ID (4 bytes BCD, big-endian)
    //   +0x27      CA   call alert (bits 0-3: 0=None,1=Ring,2=Online Alert; bits 4-7: friend flag)
    //   remaining bytes reserved/padding
    // usedBuf: inverted bitmap at 0x02640000 (0 = in use, 1 = free)
    _parseTalkGroups(usedBuf, buf) {
        const CALL_TYPE  = ['Private Call', 'Group Call', 'All Call'];
        const CALL_ALERT = ['None', 'Ring', 'Online Alert'];
        const contacts        = [];
        const friends_list    = [];   // always empty: the friend flags are in the digital contact database (0x04000000), which is not read
        const digital_contacts = [];

        const str = (off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        const bcdId = (off) => {
            let s = '';
            for (let i = 0; i < 4; i++) {
                const hi = (buf[off+i] >> 4) & 0xF, lo = buf[off+i] & 0xF;
                if (hi !== 0xF) s += hi; if (lo !== 0xF) s += lo;
            }
            return s.replace(/^0+/, '') || s;
        };

        for (let i = 0; i < 10000; i++) {
            // inverted bitmap: bit = 0 means in use
            const byteIdx = Math.floor(i / 8), bit = i % 8;
            if (usedBuf[byteIdx] & (1 << bit)) continue; // bit set = free

            const off  = i * 100;
            const ct   = buf[off];
            const name = str(off + 1, 16);
            const id   = bcdId(off + 0x23);   // qdmr ContactElement: number at 0x23, alert type at 0x27
            const ca   = buf[off + 0x27];

            if (!id && !name) continue;

            const entry = {
                number:     i + 1,
                call_type:  CALL_TYPE[ct]            ?? ct,
                dmr_id:     id,
                name,
                call_alert: CALL_ALERT[ca & 0x0F]   ?? (ca & 0x0F),
            };
            contacts.push(entry);
            if (ct !== 1)   digital_contacts.push({ dmr_id: id, name, call_type: entry.call_type });
        }
        return { contacts, friends_list, digital_contacts };
    }

    // Prefabricated SMS: used-list at 0x01640000 (100×16 bytes, NE+AC at bytes 2+3),
    // texts at non-contiguous 256-byte slots (8 per 0x40000 bank, stride 0x100)
    _parsePrefabSMS(usedBuf, textBufs) {
        const list = [];
        // Build a flat array of 100 text slots from the banks (8 per bank, 13 banks)
        const slots = [];
        for (const bank of textBufs) {
            for (let s = 0; s < 8; s++) {
                slots.push(bank.slice(s * 256, s * 256 + 208));
            }
        }
        for (let i = 0; i < 100; i++) {
            const ac = usedBuf[i * 16 + 3]; // Actual SMS number (slot index)
            if (ac === 0xFF) continue;
            const slot = slots[ac];
            if (!slot) continue;
            let text = '';
            for (let j = 0; j < 100 && slot[j] !== 0x00 && slot[j] !== 0xFF; j++)
                text += String.fromCharCode(slot[j]);
            text = text.trim();
            if (text) list.push({ number: i + 1, text });
        }
        return list;
    }

    // RX Group Call List: 250 groups × 512 bytes at 0x02980000
    // Layout: up to 64 × 4-byte talk group IDs (LE), then 16-byte name at offset 256
    _parseRxGroupList(usedBuf, buf) {
        const groups = [];
        for (let i = 0; i < 250; i++) {
            const off  = i * 512;
            let name = '';
            for (let j = off + 256; j < off + 272 && buf[j] !== 0x00 && buf[j] !== 0xFF; j++)
                name += String.fromCharCode(buf[j]);
            name = name.trim();
            if (!name) continue;
            const members = [];
            for (let s = 0; s < 64; s++) {
                const id = buf[off + s*4] | (buf[off + s*4+1]<<8) | (buf[off + s*4+2]<<16) | (buf[off + s*4+3]<<24);
                if (id === 0xFFFFFFFF || id < 0) break;
                members.push(id + 1);
            }
            groups.push({ number: i + 1, name, members });
        }
        return groups;
    }

    // Basic encryption codes (qdmr DMREncryptionKeyListElement): 32 two byte keys at 0x024c1700.
    // 0xffff and 0 mean not set (an unused slot reads 0xffff on a D878UVII).
    _parseBasicEncryption(buf) {
        const list = [];
        for (let i = 0; i < 32; i++) {
            const v = (buf[i * 2] << 8) | buf[i * 2 + 1];
            if (v === 0xFFFF || v === 0) continue;
            list.push({ number: i + 1, key: v.toString(16).padStart(4, '0').toUpperCase() });
        }
        return list;
    }

    // Enhanced encryption codes (qdmr EnhancedEncryptionKeyListElement): 32 entries × 40 bytes at
    // 0x024c1800, the key at bytes 0x10-0x11 (0xffff = not set)
    _parseEnhancedEncryption(buf) {
        const list = [];
        for (let i = 0; i < 32; i++) {
            const off = i * 40;
            if (buf[off + 0x10] === 0xFF && buf[off + 0x11] === 0xFF) continue;
            const hi = buf[off + 0x10], lo = buf[off + 0x11];
            const key = hi.toString(16).padStart(2,'0') + lo.toString(16).padStart(2,'0');
            list.push({ number: i + 1, key: key.toUpperCase() });
        }
        return list;
    }

    // AES Encryption: 255 entries × 64 bytes at 0x024c4000
    // Layout: EI(1) + KEY(32 BCD) + ... + LK(1) at offset 0x22
    _parseAESEncryption(buf) {
        const list = [];
        for (let i = 0; i < 255; i++) {
            const off = i * 64;
            const ei  = buf[off];
            if (ei === 0x00) continue;
            const lk  = buf[off + 0x22];
            let key = '';
            for (let j = 1; j <= 32 && key.length < lk * 2; j++) {
                key += buf[off + j].toString(16).padStart(2,'0');
            }
            list.push({ number: i + 1, encryption_id: ei, key: key.toUpperCase().slice(0, lk * 2) });
        }
        return list;
    }

    // Contact ID table: 8-byte entries (qdmr AnytoneCodeplug::ContactMapElement). +0 is a 32-bit
    // little-endian value: the DMR ID as 8 BCD digits shifted left one bit, with the group-call
    // flag in bit 0. +4 is the contact index, 32-bit little-endian. 0xFFFFFFFF in either field
    // marks an empty entry.
    _parseContactIdTable(buf) {
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const list = [];
        for (let off = 0; off + 8 <= buf.length; off += 8) {
            const raw = view.getUint32(off, true);
            const index = view.getUint32(off + 4, true);
            if (raw === 0xFFFFFFFF || index === 0xFFFFFFFF) continue;
        if (raw === 0) continue;   // DMR ID 0 is not valid: zero-filled padding, not an entry
            const digits = (raw >>> 1).toString(16).padStart(8, '0');
            if (!/^[0-9]{8}$/.test(digits)) continue;   // not BCD
            list.push({ id: String(parseInt(digits, 10)), group: (raw & 1) === 1, index });
        }
        return list;
    }

    // Primary radio ID: 0x20 bytes. Layout from qdmr AnytoneCodeplug::PrimaryRadioIdElement:
    // +0 DMR ID as 8 packed BCD digits, big-endian; +4 enabled (1 = on); +5 name, ASCII, up to 26
    // bytes, NUL padded; the name ends at the first byte that is not printable ASCII. Returns null when the element is empty or erased, as qdmr's isValid does
    // (ID 0 or no name).
    _parsePrimaryRadioId(buf) {
        let digits = '';
        for (let b = 0; b < 4; b++) {
            const hi = buf[b] >> 4, lo = buf[b] & 0x0F;
            if (hi > 9 || lo > 9) return null;   // not BCD, for example erased flash (0xFF)
            digits += hi + '' + lo;
        }
        const number = parseInt(digits, 10);
        let name = '';
        for (let j = 5; j < 5 + 26 && buf[j] >= 0x20 && buf[j] <= 0x7E; j++) name += String.fromCharCode(buf[j]);   // printable ASCII only
        name = name.trim();
        if (!number || !name) return null;
        return { dmr_id: String(number), name, enabled: buf[4] === 0x01 };
    }

    // ARC4 key slots: bit i of the bitmap (least significant bit first) marks slot i in use. A slot
    // is 16 bytes: [id + 1][5-byte key][unused]; id byte 0 means empty. Layout from qdmr
    // D878UVCodeplug::ARC4EncryptionKeyElement. The radio stores no name for these keys, and
    // qdmr numbers them by slot, so `number` is the slot position (1-based).
    _parseARC4Encryption(usedBuf, keyBuf) {
        const list = [];
        for (let i = 0; i < 255; i++) {
            if (!(usedBuf[i >> 3] & (1 << (i & 7)))) continue;
            const off = i * 16;
            if (keyBuf[off] === 0x00) continue;
            let key = '';
            for (let j = 1; j <= 5; j++) key += keyBuf[off + j].toString(16).padStart(2, '0');
            list.push({ number: i + 1, key: key.toUpperCase(), name: null });
        }
        return list;
    }

    // Boot settings (qdmr BootSettingsElement): 48 bytes at 0x02500600
    //   0x00 intro line 1 (16 ASCII), 0x10 intro line 2 (16 ASCII), 0x20 boot password (8 digits)
    _parsePowerOnSettings(buf) {
        const str = (off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim() || null;
        };
        return {
            intro_line_1:  str(0x00, 16),
            intro_line_2:  str(0x10, 16),
            boot_password: str(0x20, 8),
        };
    }

    // Zone Channel Selection: last-selected channel per zone, side A and B
    // Zone A: 0x02500100, 250 × 2-byte little-endian channel index (0-based, 0xFFFF = none)
    // Zone B: 0x02500300, same layout
    _parseZoneChannelSelection(aBuf, bBuf) {
        const parse = (buf) => {
            const sel = [];
            for (let i = 0; i < 250; i++) {
                const v = buf[i*2] | (buf[i*2+1] << 8);
                sel.push(v === 0xFFFF ? null : v + 1);
            }
            return sel;
        };
        return {
            zone_a_selected_channel: parse(aBuf),
            zone_b_selected_channel: parse(bBuf),
        };
    }

    // Talk Alias Settings: from settingsMore (0x02501400)
    _parseTalkAliasSettings(x) {
        return {
            send_talker_alias:  x[0x00] ? 'On' : 'Off',
            alias_display_priority: ['Off','Contact Alias','Air Alias'][x[0x1e]] ?? x[0x1e],
            alias_data_format:      ['ISO 8','ISO 7','Unicode'][x[0x1f]]         ?? x[0x1f],
        };
    }

    // GPS Roaming: fields embedded in main settings block (0x02500000)
    // All offsets relative to base 0x02500000, per qdmr's GeneralSettingsElement:
    //   0xdc  RZ  Roaming zone ID (1-based)
    //   0xdd  RC  Repeater check: 0=Off, 1=On
    //   0xde  RI  Repeater check interval: rawvalue*5s+5s (0..9 → 5s..50s)
    //   0xdf  CR  Repeater check reconnections: 0=3, 1=4, 2=5
    //   0xe5  alert when out of range, 0xea out of range reminder count
    //   0xe0  TC  Timed roaming start condition: 0=Fixed Time, 1=Out Of Range
    //   0xe7  AR  Auto roaming: 0=Off, 1=On
    _parseGPSRoaming(m) {
        return {
            roaming_zone:               m[0xdc] === 0xFF ? null : m[0xdc] + 1,
            repeater_check:             m[0xdd] ? 'On' : 'Off',
            repeater_check_interval:    (m[0xde] * 5 + 5) + 's',
            repeater_check_reconnections: (m[0xdf] + 3),
            timed_roaming_start:        m[0xe0] ? 'Out Of Range' : 'Fixed Time',
            auto_roaming:               m[0xe7] ? 'On' : 'Off',
            alert_out_of_range:         ['Off','Bell','Voice'][m[0xe5]] ?? m[0xe5],
            out_of_range_reminder:      m[0xea] + 1,
        };
    }

    // Hot Key: three sub-sections (at-d878uv_memory.md)
    // 0x025c0000  4× Analog Quick Call  (4 bytes each: OT + ID)
    // 0x025c0100  32× State Information (32 bytes each, ASCII, null-terminated)
    // 0x025c0b00  State Information used bitmap (4 bytes, 1 bit per entry)
    // 0x025c0500  18× Hot Key combos    (48 bytes each: MO ME CT DT CO×4 CT)
    //             Order: HK1–HK6, Fun+0..Fun+9, Fun+*, Fun+#
    _parseHotKey(quickBuf, stateBuf, stateUsedBuf, comboBuf) {
        const str = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        const u32le = (buf, off) => buf[off] | (buf[off+1]<<8) | (buf[off+2]<<16) | (buf[off+3]<<24);

        const QC_TYPE  = ['Off','DTMF','2Tone','5Tone'];
        const HK_MODE  = ['Call','Menu'];   // qdmr HotKeyElement::Type: 0 = call, 1 = menu item
        const HK_MENU  = ['Off','SMS','New SMS','Hot Text','Received SMS','Send SMS',
                          'Contact List','Manual Dial','Call Log','Dialed Call',
                          'Received Call','Missed Call','Zone','Radio Set'];
        const HK_CALL_TYPE  = { 0x00: 'Analog', 0x01: 'Digital', 0xFF: 'Off' };
        const HK_DIGI_TYPE  = { 0x00: 'Group Call', 0x01: 'Private Call', 0x02: 'All Call', 0x03: 'Hot Text', 0x04: 'Call Tip', 0x05: 'State Information', 0xFF: 'Off' };
        const HK_NAMES = ['Hot Key 1','Hot Key 2','Hot Key 3','Hot Key 4','Hot Key 5','Hot Key 6',
                          'Fun+0','Fun+1','Fun+2','Fun+3','Fun+4','Fun+5','Fun+6','Fun+7','Fun+8','Fun+9','Fun+*','Fun+#'];

        // Analog Quick Calls
        const analog_quick_calls = [];
        for (let i = 0; i < 4; i++) {
            const off = i * 4;
            const type = quickBuf[off];
            const id   = quickBuf[off + 1];
            if (type !== 0x00 && id !== 0xFF) {
                analog_quick_calls.push({ number: i + 1, type: QC_TYPE[type] ?? type, call_id: id + 1 });
            }
        }

        // State Information
        const state_information = [];
        for (let i = 0; i < 32; i++) {
            const byteIdx = Math.floor(i / 8), bit = i % 8;
            if (!(stateUsedBuf[byteIdx] & (1 << bit))) continue;
            const text = str(stateBuf, i * 32, 31);
            if (text) state_information.push({ number: i + 1, text });
        }

        // Hot Key combos
        const hot_keys = [];
        for (let i = 0; i < 18; i++) {
            const off      = i * 48;
            const mode     = comboBuf[off + 0];
            const menu     = comboBuf[off + 1];
            const callType = comboBuf[off + 2];
            const digiType = comboBuf[off + 3];
            const callObj  = u32le(comboBuf, off + 4);
            const content  = comboBuf[off + 8];

            if (mode === 0xFF || (mode === 0x00 && callType === 0xFF)) continue;   // erased, or an unused call entry

            const entry = { name: HK_NAMES[i], mode: HK_MODE[mode] ?? mode };
            if (mode === 0x01) {
                entry.menu = HK_MENU[menu] ?? menu;
            } else {
                entry.call_type = HK_CALL_TYPE[callType] ?? callType;
                if (callType === 0x01) {
                    entry.digital_call_type = HK_DIGI_TYPE[digiType] ?? digiType;
                    if (digiType === 0x05) {
                        entry.state_content = content === 0xFF ? null : content + 1;
                    } else {
                        entry.call_object = callObj === 0xFFFFFFFF ? null : callObj + 1;
                    }
                } else if (callType === 0x00) {
                    entry.call_object = callObj === 0xFFFFFFFF ? null : callObj + 1;
                }
            }
            hot_keys.push(entry);
        }

        return { analog_quick_calls, state_information, hot_keys };
    }

    // Alarm settings: 112 bytes at 0x024c1400 (at-d878uv_memory.md)
    // 0x00  EA  Analog alarm type:    0=Alarm, 1=Transpond+Background, 2=Transpond+Alarm, 3=Both
    // 0x01  ENI Analog ENI type:      0=None, 1=DTMF, 2=5Tone
    // 0x02  EI  Analog emergency ID:  0-based index into DTMF or 5-Tone encode list
    // 0x03  AT  Analog alarm time (s): 1..255 (Alarm type only)
    // 0x04  DT  Analog TX duration (s): 1..255
    // 0x05  DR  Analog RX duration (s): 1..255
    // 0x06-07  CI  Analog emergency channel: 2 bytes LE, 0-based channel ID
    // 0x08  ES  Analog ENI send select: 0=Assigned, 1=Selected
    // 0x09  EC  Analog emergency cycle: 0=Continuous, 1..255
    // 0x0a  DA  Digital alarm type:   0=Alarm, 1=Transpond+Background, 2=Transpond+NoLocalAlarm, 3=Transpond+LocalAlarm
    // 0x0b  DT  Digital alarm time (s): 1..255
    // 0x0c  TX  Digital TX duration (s): 1..255
    // 0x0d  RX  Digital RX duration (s): 1..255
    // 0x0e-0f  DC  Digital emergency channel: 2 bytes LE, 0-based channel ID
    // 0x10  ES  Digital ENI send select: 0=Assigned, 1=Selected
    // 0x11  EC  Digital emergency cycle: 0=Continuous, 1..255
    // 0x12  VS  Work alone voice switch broadcast (min): 0..255
    // 0x13  AS  Work alone area switch broadcast (min): 0..255
    // 0x14  MS  Work alone mic broadcast: 0=Key, 1=Voice Transmit
    // 0x15  RA  Receive alarm (digital): 0=Off, 1=On
    // 0x40  CT  Digital call type: 0=Private Call, 1=Group Call, 2=All Call
    // 0x50-0x57  DI  TG/DMR ID: BCD coded, up to 8 chars
    _parseAlarmSettings(b) {
        const ANALOG_TYPE   = ['Alarm','Transpond+Background','Transpond+Alarm','Both'];
        const DIGITAL_TYPE  = ['Alarm','Transpond+Background','Transpond+NoLocalAlarm','Transpond+LocalAlarm'];
        const ENI_TYPE      = ['None','DTMF','5Tone'];
        const ENI_SEND      = ['Assigned Channel','Selected Channel'];
        const CALL_TYPE     = ['Private Call','Group Call','All Call'];
        const bcdStr = (buf, off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++) {
                s += ((buf[i] >> 4) & 0xF).toString() + (buf[i] & 0xF).toString();
            }
            return s.replace(/e/gi, '').replace(/^0+/, '').trim() || null;
        };
        return {
            analog: {
                alarm_type:        ANALOG_TYPE[b[0x00]]  ?? b[0x00],
                eni_type:          ENI_TYPE[b[0x01]]     ?? b[0x01],
                emergency_id:      b[0x01] === 0 ? null : b[0x02] + 1,
                alarm_time:        b[0x03] + 's',
                tx_duration:       b[0x04] + 's',
                rx_duration:       b[0x05] + 's',
                emergency_channel: (b[0x06] | (b[0x07] << 8)) === 0xFFFF ? null : (b[0x06] | (b[0x07] << 8)) + 1,
                eni_send:          ENI_SEND[b[0x08]]     ?? b[0x08],
                emergency_cycle:   b[0x09] === 0 ? 'Continuous' : b[0x09],
            },
            digital: {
                alarm_type:        DIGITAL_TYPE[b[0x0a]] ?? b[0x0a],
                alarm_time:        b[0x0b] + 's',
                tx_duration:       b[0x0c] + 's',
                rx_duration:       b[0x0d] + 's',
                emergency_channel: (b[0x0e] | (b[0x0f] << 8)) === 0xFFFF ? null : (b[0x0e] | (b[0x0f] << 8)) + 1,
                eni_send:          ENI_SEND[b[0x10]]     ?? b[0x10],
                emergency_cycle:   b[0x11] === 0 ? 'Continuous' : b[0x11],
                call_type:         CALL_TYPE[b[0x40]]    ?? b[0x40],
                tg_dmr_id:         bcdStr(b, 0x50, 8),
            },
            work_alone: {
                voice_switch_broadcast: b[0x12] + 'min',
                area_switch_broadcast:  b[0x13] + 'min',
                mic_broadcast:          b[0x14] ? 'Voice Transmit' : 'Key',
            },
            receive_alarm: b[0x15] ? 'On' : 'Off',
        };
    }

    // Device information: model + firmware from ident handshake, radio type from 0x02FA0010
    _parseDeviceInfo(buf) {
        const str = (off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] >= 0x20 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        return {
            model:      this.radioInfo?.model    || 'AT-D878UV',
            firmware:   this.radioInfo?.firmware || 'unknown',
            radio_type: str(0x10, 7),   // "D878UV2" on a D878UVII; byte 0x17 is a flag
        };
    }

    // Local information: 0x02FA0000..0x02FA00FF (256 bytes, at-d878uv_memory.md)
    // 0x02FA0000  radio type block  (band freq, chinese mode, band select)
    // 0x02FA0020  special memory    (program password, area code)
    // 0x02FA0030  serial number     (16 bytes ASCII)
    // 0x02FA0040  production date   (16 bytes ASCII)
    // 0x02FA0050  manufacture code  (8 bytes ASCII)
    // 0x02FA0060  maintained date   (16 bytes ASCII)
    // 0x02FA0070  dealer code       (16 bytes ASCII)
    // 0x02FA0080  stock date        (16 bytes ASCII)
    // 0x02FA0090  sell date         (16 bytes ASCII)
    // 0x02FA00A0  seller            (16 bytes ASCII)
    // 0x02FA00B0  maintained desc   (80 bytes ASCII)
    _parseLocalInfo(buf) {
        const str = (off, len) => {
            let s = '';
            for (let i = off; i < off + len && buf[i] !== 0x00 && buf[i] !== 0xFF; i++)
                s += String.fromCharCode(buf[i]);
            return s.trim();
        };
        const BAND_FREQ = [
            'Rx:400-480/136-174 Tx:400-480/136-174',
            'Rx:400-480/136-174 Tx:400-480/136-174 (12.5kHz only)',
            'Rx:430-440/136-174 Tx:430-440/136-174',
            'Rx:400-480/136-174 Tx:430-440/144-146',
            'Rx:440-480/136-174 Tx:440-480/136-174',
            'Rx:440-480/144-146 Tx:440-480/144-146',
            'Rx:446-447/136-174 Tx:446-447/136-174',
            'Rx:400-480/136-174 Tx:420-450/144-148',
            'Rx:400-470/136-174 Tx:400-470/136-174',
            'Rx:430-432/144-146 Tx:430-432/144-146',
            'Rx:400-480/136-174 Tx:430-450/144-148',
            'Rx:400-520/136-174 Tx:400-520/136-174',
            'Rx:400-490/136-174 Tx:400-490/136-174',
            'Rx:400-480/136-174 Tx:403-470/136-174',
            'Rx:400-520/220-225/136-174 Tx:400-520/220-225/136-174',
            'Rx:420-520/144-148 Tx:420-520/144-148',
            'Rx:430-440/144-147 Tx:430-440/144-147',
            'Rx:430-440/136-174 Tx:136-174',
        ];
        return {
            band_frequency:       BAND_FREQ[buf[0x01]] ?? `0x${buf[0x01].toString(16).padStart(2,'0')}`,
            band_frequency_index: buf[0x01],
            chinese_mode:         buf[0x06] ? 'Off' : 'On',
            band_select:          buf[0x07] ? 'On' : 'Off',
            band_select_password: str(0x08, 4) || null,
            program_password:     str(0x20, 4) || null,
            area_code:            str(0x24, 4) || null,
            serial_number:        str(0x30, 16) || null,
            production_date:      str(0x40, 16) || null,
            manufacture_code:     str(0x50, 8)  || null,
            maintained_date:      str(0x60, 16) || null,
            dealer_code:          str(0x70, 16) || null,
            stock_date:           str(0x80, 16) || null,
            sell_date:            str(0x90, 16) || null,
            seller:               str(0xa0, 16) || null,
            maintained_desc:      str(0xb0, 80) || null,
        };
    }

    /**
     * Parse one 64-byte channel record.
     *
     * Layout per qdmr's AnytoneCodeplug::ChannelElement and the D878UV overrides, checked
     * against raw bytes from a D878UVII (V101):
     *   0x00-03  RX frequency   BCD, 10 Hz units
     *   0x04-07  TX offset      BCD, 10 Hz units
     *   0x08     bits 1-0 mode, 3-2 power, 4 bandwidth, 7-6 repeater mode (0 simplex, 1 +, 2 -)
     *   0x09     bits 1-0 RX signalling, 3-2 TX signalling, 4 reverse, 5 RX only, 6 call confirm, 7 talk around
     *   0x0a-0b  CTCSS TX / RX tone index (0 = 62.5 Hz, 1 = 67.0 ...)
     *   0x0c-0f  DCS TX / RX (binary, 512 added when inverted)
     *   0x10-11  custom CTCSS, 0.1 Hz units
     *   0x14-17  contact index (uint32 LE)
     *   0x18     radio ID index
     *   0x19     bits 1-0 PTT ID, 6-4 squelch mode
     *   0x1a     bits 1-0 admit criterion / busy lock, 5-4 optional signal
     *   0x1b     scan list     0x1c RX group list
     *   0x1d     2-Tone ID     0x1e 5-Tone ID     0x1f DTMF ID
     *   0x20     colour code (one value)
     *   0x21     bit 0 time slot, 1 SMS confirm, 4 TDMA adaption, 5 RX APRS, 7 lone worker
     *   0x22     AES key index (0 = none)
     *   0x23-32  name (16 bytes ASCII)
     *   0x34     bit 0 ranging, 1 DMR simplex, 2 exclude from roaming, 3 data ACK off, 4 auto scan
     *   0x35     APRS type  0x36 FM APRS PTT  0x37 DMR APRS PTT  0x38 DMR APRS system
     *   0x39     frequency correction (int8, 10 Hz units)
     *   0x3a     basic DMR key   0x3b flags   0x3c APRS frequency index   0x3d ARC4 key index
     */
    _parseChannelRecord(d, num) {
        try {
            const rxMHz = this._bcdToMHz(d, 0);

            const b8      = d[8];
            const repeaterMode = (b8 >> 6) & 0x03;   // 0 simplex, 1 positive offset, 2 negative offset
            const bw      = (b8 & 0x10) ? '25K' : '12.5K';
            const power   = ['Low','Mid','High','Turbo'][(b8 >> 2) & 0x03] || 'High';
            const typeIdx =  b8 & 0x03;

            const txOffsetMHz = this._bcdToMHz(d, 4);
            const txMHz = repeaterMode === 0 ? rxMHz : rxMHz + (repeaterMode === 1 ? 1 : -1) * txOffsetMHz;

            // Byte 9: TCPREEDD
            const b9         = d[9];
            const talk_around       = !!(b9 & 0x80);
            const call_confirmation = !!(b9 & 0x40);
            const ptt_prohibit      = !!(b9 & 0x20);
            const reverse           = !!(b9 & 0x10);
            const encodeType = (b9 >> 2) & 0x03;
            const decodeType =  b9       & 0x03;

            const ctcss_tx  = this._ctcssName(d[10], encodeType);
            const ctcss_rx  = this._ctcssName(d[11], decodeType);

            // DCS codes (qdmr): a binary value whose octal digits are the code, 512 added when inverted
            const dcsEnc = d[12] | (d[13] << 8);
            const dcsDec = d[14] | (d[15] << 8);
            const dcsStr = (v) => {
                if (v === 0xFFFF || v === 0x0000) return null;
                const inv  = v >= 512;
                const code = (inv ? v - 512 : v).toString(8).padStart(3, '0');
                return `D${code}${inv ? 'I' : 'N'}`;
            };

            const customCtcssRaw = d[16] | (d[17] << 8);
            const custom_ctcss = customCtcssRaw && customCtcssRaw !== 0xFFFF
                ? (customCtcssRaw / 10).toFixed(1) : null;

            // Offsets from here follow qdmr's AnytoneCodeplug::ChannelElement and D878UV overrides.
            // The reverse-engineered upstream notes place bytes 18 to 31 and everything after the
            // name too early, and a scan list check on a real D878UVII showed qdmr is right.
            // 0x14-0x17 contact index (uint32 LE), 0x18 radio ID index
            const contactIdx = (d[20] | (d[21] << 8) | (d[22] << 16) | (d[23] << 24)) >>> 0;
            const contact  = contactIdx === 0xFFFFFFFF ? null : contactIdx + 1;
            const radio_id = d[24] === 0xFF ? null : d[24] + 1;

            // 0x19: PTT ID (bits 1-0), squelch mode (bits 6-4)
            const squelch_mode = ['Carrier','CTCSS/DCS','Optional signal','CTCSS/DCS and optional signal',
                                  'CTCSS/DCS or optional signal'][(d[25] >> 4) & 0x07] || 'Carrier';
            const ptt_id       = ['Off','BOT','EOT','Both'][d[25] & 0x03];

            // 0x1a: admit criterion / busy lock (bits 1-0), optional signal (bits 5-4)
            const optional_signal = ['Off','DTMF','2Tone','5Tone'][(d[26] >> 4) & 0x03];
            // TX permit: dmrconfig and AnyTone's change log ("Same Color Code", "Channel free or Different CC")
            const tx_permit       = ['Always','Channel Free','Different Color Code','Same Color Code'][d[26] & 0x03];

            const scan_list        = d[27] === 0xFF ? null : d[27] + 1;
            const receive_group_list = d[28] === 0xFF ? null : d[28] + 1;

            const two_tone_id  = d[29] === 0xFF ? null : d[29] + 1;
            const five_tone_id = d[30] === 0xFF ? null : d[30] + 1;
            const dtmf_id      = d[31] === 0xFF ? null : d[31] + 1;

            // 0x20: colour code, one value for both receive and transmit
            const rx_color_code = d[32] & 0x0F;
            const tx_color_code = d[32] & 0x0F;

            // 0x21: time slot (bit 0), SMS confirm (1), TDMA adaption (4), RX APRS (5), lone worker (7)
            const b33 = d[33];
            const work_alone       = !!(b33 & 0x80);
            const aprs_rx          = !!(b33 & 0x20);
            const slot_suit        = !!(b33 & 0x10);   // TDMA Adaption
            const sms_confirmation = !!(b33 & 0x02);
            const slot             = (b33 & 0x01) ? 2 : 1;

            const aes_key = d[34] === 0x00 ? null : d[34];

            // Channel name: bytes 35-50 (16 bytes ASCII)
            let name = '';
            for (let i = 35; i < 51 && d[i] !== 0x00 && d[i] !== 0xFF; i++)
                name += String.fromCharCode(d[i]);
            name = name.trim();

            // 0x34: ranging (bit 0), DMR mode (bit 1), exclude from roaming (bit 2),
            // data ACK disabled (bit 3), auto scan (bit 4)
            const b52 = d[52] ?? 0;
            const ranging              = !!(b52 & 0x01);
            // Set on the simplex channels of a D878UVII (rx equal to tx, named "... Simplex"), clear on the
            // channels with a transmit offset
            const dmr_mode             = (b52 & 0x02) ? 'Simplex' : 'Repeater';
            const exclude_from_roaming = !!(b52 & 0x04);
            const data_ack_disable     = !!(b52 & 0x08);
            const auto_scan            = !!(b52 & 0x10);

            // 0x35 APRS type, 0x36 FM APRS PTT, 0x37 DMR APRS PTT, 0x38 DMR APRS system, 0x39 correction
            const aprs_report_type     = ['Off','Analog','Digital'][(d[53] ?? 0) & 0x03] || 'Off';
            const analog_aprs_ptt_mode = ['Off','BOT','EOT'][d[54] ?? 0] || 'Off';
            const digital_aprs_ptt_mode= (d[55] ?? 0) ? 'On' : 'Off';
            const digital_aprs_report_channel = (d[56] ?? 0) === 0 ? null : d[56];

            // Byte 0x39: signed freq correction, x10 Hz
            const co = d[57] ?? 0;
            const correct_frequency = co > 127 ? (co - 256) * 10 : co * 10;

            // 0x3a basic DMR encryption key (0 or 0xFF = none), 0x3d ARC4 key slot (0 = none)
            const basicKey = d[58] ?? 0;
            const arc4Raw  = d[61] ?? 0;
            const arc4_encryption_code = arc4Raw === 0 ? null : arc4Raw;
            const basic_encryption     = basicKey !== 0 && basicKey !== 0xFF;
            const digital_encryption   = (aes_key !== null || arc4_encryption_code !== null || basic_encryption) ? 'On' : 'Off';

            // 0x3b: mute FM APRS (bit 3), talker alias (bit 4); SMS forbid, random key and multiple key
            // (bits 2-0) are from the upstream notes, shifted one byte to match
            const b59 = d[59] ?? 0;
            const sms_forbid        = !!(b59 & 0x04);
            const random_key        = !!(b59 & 0x02);
            const multiple_key      = !!(b59 & 0x01);
            const ana_aprs_mute     = !!(b59 & 0x08);
            const send_talker_alias = !!(b59 & 0x10);

            // 0x3c: analog APRS report frequency index (0 = off)
            const aarf = d[60] ?? 0;
            const analog_aprs_report_freq = aarf === 0 || aarf === 0xFF ? null : aarf;

            // 0x3e-0x3f: R5Tone BOT/EOT indices (5-tone encode list, 1-based)
            const r5b = d[62] ?? 0xFF;
            const r5e = d[63] ?? 0xFF;
            const r5tone_bot = r5b === 0xFF ? null : r5b + 1;
            const r5tone_eot = r5e === 0xFF ? null : r5e + 1;

            // Extend encryption: AES if an AES key is configured, Basic if only arc4
            const extend_encryption = aes_key !== null ? 'AES'
                : arc4_encryption_code !== null ? 'ARC4'
                : basic_encryption ? 'Basic' : 'Off';
            const aes_digital_encryption = aes_key;

            return {
                number:          num,
                name,
                rx_frequency:    rxMHz.toFixed(5),
                tx_frequency:    txMHz.toFixed(5),
                correct_frequency,
                ptt_prohibit,
                talk_around,
                aprs_rx,
                work_alone,
                data_ack_disable,
                auto_scan,
                ana_aprs_mute,
                channel_type:    ['A-Analog','D-Digital','A+D','D+A'][typeIdx] || 'A-Analog',
                transmit_power:  power,
                bandwidth:       bw,
                tx_permit,
                scan_list,
                aprs_report_type,
                analog_aprs_ptt_mode,
                digital_aprs_ptt_mode,
                digital_aprs_report_channel,
                exclude_from_roaming,
                dmr_mode,
                analog_aprs_report_freq,
                digital: {
                    contact,
                    radio_id,
                    rx_color_code,
                    tx_color_code,
                    slot,
                    receive_group_list,
                    digital_encryption,
                    extend_encryption,
                    arc4_encryption_code,
                    aes_digital_encryption,
                    multiple_key,
                    random_key,
                    sms_forbid,
                    send_talker_alias,
                    call_confirmation,
                    ranging,
                    slot_suit,
                    sms_confirmation,
                },
                analog: {
                    ctcss_dcs_decode: {
                        mode: decodeType === 0 ? 'Off' : decodeType === 1 ? 'CTCSS' : 'DCS',
                        tone: ctcss_rx,
                        dcs:  decodeType === 2 ? dcsStr(dcsDec) : null,
                    },
                    ctcss_dcs_encode: {
                        mode: encodeType === 0 ? 'Off' : encodeType === 1 ? 'CTCSS' : 'DCS',
                        tone: ctcss_tx,
                        dcs:  encodeType === 2 ? dcsStr(dcsEnc) : null,
                    },
                    squelch_mode,
                    optional_signal,
                    dtmf_id,
                    two_tone_id,
                    five_tone_id,
                    ptt_id,
                    reverse,
                    two_tone_decode: null,   // TODO: per-channel 2-tone decode not in documented memory map
                    custom_ctcss: {
                        frequency: custom_ctcss,
                        r5tone_bot,
                        r5tone_eot,
                    },
                },
            };
        } catch (e) {
            console.warn(`Channel ${num} parse error:`, e.message);
            return null;
        }
    }

    /**
     * Auto reset time of the 2-Tone, 5-Tone and DTMF settings, as the string shown in the views.
     * AnyTone's change log for D878UV V1.24 raised its maximum to 250 s (its example is 25 s), so the
     * byte is whole seconds on current firmware and on a D878UVII. Earlier D878UV firmware used 0.1 s steps.
     */
    _autoResetSeconds(raw) {
        const info = this.radioInfo || {};
        const digits = String(info.firmware || '').replace(/\D/g, '');   // "V121", "V1.21" and " V121 " all give 121
        const old = info.model === 'ID878UV' && digits.length === 3 && Number(digits) < 124;
        return old ? (raw / 10).toFixed(1) : String(raw);
    }

    /** Decode 4-byte BCD frequency (10 Hz resolution) to MHz. */
    _bcdToMHz(buf, offset) {
        let hz10 = 0;
        for (let i = 0; i < 4; i++) {
            const hi = (buf[offset + i] >> 4) & 0x0F;
            const lo =  buf[offset + i]       & 0x0F;
            hz10 = hz10 * 100 + hi * 10 + lo;
        }
        return (hz10 * 10) / 1_000_000;
    }

    _ctcssName(index, squelchType) {
        if (squelchType === 0) return 'None';
        if (squelchType === 2) return 'DCS';
        const freq = this.CTCSS[index];
        return freq != null ? freq.toFixed(1) : 'None';
    }

    _isEmpty(rec) {
        return rec.every(b => b === 0xFF) || rec.every(b => b === 0x00);
    }


    // ── Private: serial write ─────────────────────────────────────────────────

    async _write(data) { await this._writer.write(data); }
}

// ─── Global instance ──────────────────────────────────────────────────────────

const anytoneProtocol = new AnyToneProtocol();
window.anytoneProtocol = anytoneProtocol;

// ─── UI entry point ───────────────────────────────────────────────────────────

/** Disconnect button: take the radio out of PC mode. The radio restarts. */
window.disconnectRadio = async function () {
    const toast = (kind, title, msg) => {
        if (typeof window.cpsToast === 'function') cpsToast(kind, title, msg); else alert(title + '\n\n' + msg);
    };
    try {
        if (await anytoneProtocol.endSession())
            toast('success', 'Radio disconnected', 'The radio left PC mode and is restarting.');
    } catch (err) {
        console.error('Radio disconnect error:', err);
        toast('danger', 'Could not disconnect the radio', err.message);
    }
};

/**
 * Called by Program → Read From Radio.
 * Overrides the placeholder defined in index.html.
 */
window.readFromRadio = async function () {
    if (!anytoneProtocol.isSupported()) {
        const msg = 'Open this page in Chrome, Edge or Opera on a desktop computer.';
        if (typeof window.cpsToast === 'function') {
            cpsToast('danger', 'Web Serial is not available', msg);
        } else {
            alert('Web Serial is not available.\n\n' + msg);
        }
        return;
    }

    document.getElementById('radio-read-modal')?.remove();
    const opener = document.activeElement;
    document.body.insertAdjacentHTML('beforeend', _radioReadModalHTML());

    const el = (id) => document.getElementById(id);
    const modal = el('radio-read-modal');
    modal.focus();

    const isDone = () => { const b = el('rrm-close'); return !!b && !b.hidden; };
    const closeModal = () => {
        modal.remove();
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
    el('rrm-close').addEventListener('click', closeModal);
    // Escape closes only once the read has ended. Tab stays inside the dialog.
    modal.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isDone()) {
            closeModal();
        } else if (e.key === 'Tab') {
            const focusable = Array.from(modal.querySelectorAll('button')).filter((b) => !b.hidden);
            if (focusable.length === 0) {
                e.preventDefault();
                modal.focus();
                return;
            }
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    });

    const setStatus = (pct, msg) => {
        const rounded = Math.round(pct);
        if (el('rrm-bar'))    el('rrm-bar').style.width   = `${rounded}%`;
        if (el('rrm-track'))  el('rrm-track').setAttribute('aria-valuenow', String(rounded));
        if (el('rrm-pct'))    el('rrm-pct').textContent   = `${rounded}%`;
        if (el('rrm-status')) el('rrm-status').textContent = msg;
    };
    const setChannels = (n) => {
        if (el('rrm-channels')) el('rrm-channels').textContent = n;
    };
    const setInfo = (txt) => {
        if (el('rrm-info')) el('rrm-info').textContent = txt;
    };
    const finish = () => {
        const closeBtn = el('rrm-close');
        if (!closeBtn) return;
        closeBtn.hidden = false;
        closeBtn.focus();
    };

    try {
        setStatus(0, 'Requesting serial port…');
        const info = await anytoneProtocol.connect((pct, msg) => setStatus(pct, msg));
        setInfo(`${info.model} — firmware ${info.firmware}`);

        const codeplug = await anytoneProtocol.readCodeplug((pct, msg, chCount) => {
            setStatus(pct, msg);
            if (chCount != null) setChannels(chCount);
        });

        setChannels(codeplug.common_settings.channels.length);

        // Push data into the app state so views can use it
        let storeError = null;
        window.lastRadioRead = codeplug; // keep the read even if the app state refuses it
        if (window.stateManager) {
            try {
                await window.stateManager.setActiveCodeplug(codeplug, 'radio');
            } catch (e) {
                storeError = e;
                console.error('Radio read worked but the app state refused it:', e);
                if (window.sessionLogger) sessionLogger.error('Could not store radio read', { error: e.message });
            }
        }

        if (window.sessionLogger) {
            sessionLogger.info(`Radio read complete: ${codeplug.common_settings.channels.length} channels`, {
                model: codeplug.metadata.radio_model,
                firmware: codeplug.metadata.firmware
            });
        }

        modal.classList.add('is-done');
        setStatus(100, `Read complete: ${codeplug.common_settings.channels.length} channels.`);
        const warnings = (codeplug.metadata.warnings || []).slice();
        if (storeError) warnings.push('The read worked, but the codeplug could not be loaded into the app: ' + storeError.message + '. The data is still in memory as window.lastRadioRead until you reload.');
        if (warnings.length && el('rrm-warn')) {
            el('rrm-warn').textContent = warnings.join(' ');
            el('rrm-warn').hidden = false;
        }

    } catch (err) {
        console.error('Radio read error:', err);
        modal.classList.add('is-error');
        if (el('rrm-info') && el('rrm-info').textContent === 'Connecting…') setInfo('Not connected');
        setStatus(0, `Read failed: ${err.message}`);
        if (el('rrm-help')) {
            el('rrm-help').hidden = false;
        }
        if (window.sessionLogger) sessionLogger.error('Radio read failed', { error: err.message });
    } finally {
        try {
            await anytoneProtocol.disconnect();
        } catch (disconnectErr) {
            console.warn('Radio disconnect failed:', disconnectErr);
        }
        finish();
    }
};

function _radioReadModalHTML() {
    return `
<div id="radio-read-modal" class="cps-modal-backdrop" role="dialog" aria-modal="true"
     aria-labelledby="rrm-title" aria-describedby="rrm-status" tabindex="-1">
  <div class="cps-modal">
    <div class="cps-modal-head">
      <h4 id="rrm-title" class="cps-modal-title">Read From Radio</h4>
      <div id="rrm-info" class="cps-modal-sub">Connecting…</div>
    </div>

    <div class="cps-modal-body">
      <div id="rrm-track" class="cps-progress" role="progressbar"
           aria-label="Read progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <div id="rrm-bar" class="cps-progress-bar"></div>
      </div>

      <p id="rrm-status" class="cps-modal-status" role="status" aria-live="polite">Initialising…</p>

      <dl class="cps-readout">
        <div><dt>Progress</dt><dd id="rrm-pct">0%</dd></div>
        <div><dt>Channels</dt><dd id="rrm-channels">0</dd></div>
      </dl>

      <p id="rrm-warn" class="cps-modal-help" role="status" hidden></p>

      <p id="rrm-help" class="cps-modal-help" hidden>
        Check that the radio is switched on and the USB cable is connected, then close this
        window and try again. If no port is listed, make sure no other program is using the radio.
      </p>
    </div>

    <div class="cps-modal-foot">
      <button id="rrm-close" type="button" class="btn btn-default" hidden>Close</button>
    </div>
  </div>
</div>`;
}

console.log('📡 AnyTone protocol ready (anytone-flash-tools implementation, 921600 baud)');
