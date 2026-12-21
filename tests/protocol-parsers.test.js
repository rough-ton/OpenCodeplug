#!/usr/bin/env node
/**
 * Checks for the byte parsers in frontend/js/anytone-client-pure.js. No dependencies:
 *
 *     node tests/protocol-parsers.test.js
 *
 * Test data:
 *  - 5-Tone general settings: the hex dump of 0x024c1020..0x024c1047 printed in
 *    anytone-flash-tools' at-d878uv_memory.md, with the decoding that document gives for it.
 *  - ARC4 keys: records built by hand in qdmr's ARC4EncryptionKeyElement layout
 *    (byte 0 = id + 1, bytes 1..5 = key, rest unused), with the in-use bitmap bit order qdmr uses.
 * Neither was captured from the radio this app is used with, so a read on real hardware is still
 * the final check.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'js', 'anytone-client-pure.js'), 'utf8');
const sandbox = {
    window: {}, navigator: {}, console: { log() {}, warn: console.warn, error: console.error },
    document: { addEventListener() {}, getElementById() { return null; } },
    setTimeout, clearTimeout, TextDecoder, Uint8Array, ReadableStream,
};
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: 'anytone-client-pure.js' });
const protocol = vm.runInContext('new AnyToneProtocol()', sandbox);

let failed = 0;
function test(name, fn) {
    try { fn(); console.log('ok   - ' + name); }
    catch (err) { failed++; console.log('FAIL - ' + name + '\n       ' + err.message.split('\n').join('\n       ')); }
}
const bytes = (...rows) => Uint8Array.from([].concat(...rows));
// Objects built inside the vm context have a different Array prototype, which deepStrictEqual
// rejects, so compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

// ── ARC4 keys ────────────────────────────────────────────────────────────────

function arc4Fixture(slots) {
    const keys = new Uint8Array(255 * 16);
    const used = new Uint8Array(32);
    for (const s of slots) {
        if (s.record) keys.set(s.record, s.slot * 16);
        if (s.inBitmap !== false) used[s.slot >> 3] |= 1 << (s.slot & 7);
    }
    return { keys, used };
}

test('ARC4: reads keys for slots marked in use, least significant bit first', () => {
    const { keys, used } = arc4Fixture([
        { slot: 0, record: [0x01, 0xaa, 0xbb, 0xcc, 0xdd, 0xee] },
        { slot: 9, record: [0x0a, 0x01, 0x02, 0x03, 0x04, 0x05] },   // bit 1 of byte 1
        { slot: 254, record: [0xff, 0x00, 0x00, 0x00, 0x00, 0x09] }, // last slot
    ]);
    assert.deepStrictEqual(plain(protocol._parseARC4Encryption(used, keys)), [
        { number: 1, key: 'AABBCCDDEE', name: null },
        { number: 10, key: '0102030405', name: null },
        { number: 255, key: '0000000009', name: null },
    ]);
});

test('ARC4: the number is the slot position, not the stored id byte', () => {
    const { keys, used } = arc4Fixture([{ slot: 2, record: [0x07, 1, 2, 3, 4, 5] }]);
    assert.strictEqual(plain(protocol._parseARC4Encryption(used, keys))[0].number, 3);
});

test('ARC4: skips slots not in the bitmap and in-use slots with id byte 0', () => {
    const { keys, used } = arc4Fixture([
        { slot: 3, record: [0x04, 1, 2, 3, 4, 5], inBitmap: false },
        { slot: 5, record: [0x00, 1, 2, 3, 4, 5] },
    ]);
    assert.deepStrictEqual(plain(protocol._parseARC4Encryption(used, keys)), []);
});

test('ARC4: an erased (all 0xFF) area with an empty bitmap gives no keys', () => {
    const keys = new Uint8Array(255 * 16).fill(0xff);
    assert.deepStrictEqual(plain(protocol._parseARC4Encryption(new Uint8Array(32), keys)), []);
});

// ── Channel records (qdmr ChannelElement layout, checked against raw bytes from a D878UVII) ──

function bcd8(n) { const s = String(n).padStart(8, '0'); const b = []; for (let i = 0; i < 8; i += 2) b.push((parseInt(s[i], 16) << 4) | parseInt(s[i + 1], 16)); return b; }

/** A 64-byte channel record with the fields at qdmr's offsets. */
function channelRecord(o = {}) {
    const r = new Uint8Array(64);
    r.set(bcd8(o.rx ?? 14600000), 0);                       // x 10 Hz: 146.000 MHz
    r.set(bcd8(o.txOffset ?? 0), 4);
    r[0x08] = (o.mode ?? 0) | ((o.power ?? 0) << 2) | ((o.wide ? 1 : 0) << 4) | ((o.repeater ?? 0) << 6);
    r[0x09] = (o.rxSig ?? 0) | ((o.txSig ?? 0) << 2);
    r[0x0a] = o.txTone ?? 0; r[0x0b] = o.rxTone ?? 0;
    r[0x0c] = (o.txDcs ?? 0) & 0xff; r[0x0d] = (o.txDcs ?? 0) >> 8;
    r[0x0e] = (o.rxDcs ?? 0) & 0xff; r[0x0f] = (o.rxDcs ?? 0) >> 8;
    new DataView(r.buffer).setUint32(0x14, (o.contact ?? 0) >>> 0, true);          // uint32 LE
    r[0x18] = o.radioId ?? 0;
    r[0x19] = (o.pttId ?? 0) | ((o.squelch ?? 0) << 4);
    r[0x1a] = (o.admit ?? 0) | ((o.optSig ?? 0) << 4);
    r[0x1b] = o.scanList ?? 0xff; r[0x1c] = o.groupList ?? 0xff;
    r[0x1d] = o.twoTone ?? 0; r[0x1e] = o.fiveTone ?? 0; r[0x1f] = o.dtmf ?? 0;
    r[0x20] = o.colorCode ?? 1;
    r[0x21] = (o.ts2 ? 1 : 0) | ((o.smsConfirm ? 1 : 0) << 1) | ((o.adaptive ? 1 : 0) << 4) | ((o.rxAprs ? 1 : 0) << 5) | ((o.loneWorker ? 1 : 0) << 7);
    r[0x22] = o.aesKey ?? 0;
    [...(o.name ?? 'TEST')].forEach((c, i) => { r[0x23 + i] = c.charCodeAt(0); });
    r[0x34] = o.flags34 ?? 0;
    r[0x35] = o.aprsType ?? 0; r[0x36] = o.fmAprsPtt ?? 0; r[0x37] = o.dmrAprsPtt ?? 0; r[0x38] = o.dmrAprsSystem ?? 0;
    r[0x39] = o.correction ?? 0; r[0x3a] = o.dmrKey ?? 0; r[0x3b] = o.flags3b ?? 0; r[0x3c] = o.aprsFreq ?? 0; r[0x3d] = o.arc4Key ?? 0;
    return r;
}
const channel = (o) => plain(protocol._parseChannelRecord(channelRecord(o), 7));

test('channel: scan list, group list and the tone and DTMF IDs are at 0x1b to 0x1f', () => {
    const c = channel({ scanList: 16, groupList: 0, twoTone: 4, fiveTone: 2, dtmf: 3 });
    assert.strictEqual(c.scan_list, 17);
    assert.strictEqual(c.digital.receive_group_list, 1);
    assert.strictEqual(c.analog.two_tone_id, 5);
    assert.strictEqual(c.analog.five_tone_id, 3);
    assert.strictEqual(c.analog.dtmf_id, 4);
    assert.strictEqual(channel({ scanList: 0xff }).scan_list, null);
});

test('channel: contact index is 32 bits and the radio ID index is at 0x18', () => {
    const c = channel({ mode: 1, contact: 300, radioId: 2 });
    assert.strictEqual(c.digital.contact, 301);
    assert.strictEqual(channel({ mode: 1, contact: 70000 }).digital.contact, 70001);   // needs bytes 0x16 and 0x17
    assert.strictEqual(channel({ mode: 1, contact: 0xFFFFFFFF }).digital.contact, null);
    assert.strictEqual(c.digital.radio_id, 3);
});

test('channel: colour code is one value used for both receive and transmit', () => {
    const c = channel({ mode: 1, colorCode: 7 });
    assert.strictEqual(c.digital.rx_color_code, 7);
    assert.strictEqual(c.digital.tx_color_code, 7);
});

test('channel: squelch mode, PTT ID, busy lock and optional signalling', () => {
    const c = channel({ squelch: 1, pttId: 3, admit: 1, optSig: 2 });
    assert.strictEqual(c.analog.squelch_mode, 'CTCSS/DCS');
    assert.strictEqual(c.analog.ptt_id, 'Both');
    assert.strictEqual(c.tx_permit, 'Channel Free');
    assert.strictEqual(c.analog.optional_signal, '2Tone');
    assert.strictEqual(channel({}).analog.squelch_mode, 'Carrier');
});

test('channel: TX permit is Always, Channel Free, Different Color Code or Same Color Code', () => {
    assert.deepStrictEqual([0, 1, 2, 3].map(a => channel({ admit: a }).tx_permit),
        ['Always', 'Channel Free', 'Different Color Code', 'Same Color Code']);
});

test('channel: time slot, SMS confirmation, TDMA adaption, lone worker and RX APRS', () => {
    const c = channel({ mode: 1, ts2: true, smsConfirm: true, adaptive: true, loneWorker: true, rxAprs: true });
    assert.strictEqual(c.digital.slot, 2);
    assert.strictEqual(c.digital.sms_confirmation, true);
    assert.strictEqual(c.digital.slot_suit, true);
    assert.strictEqual(c.work_alone, true);
    assert.strictEqual(c.aprs_rx, true);
    assert.strictEqual(channel({ mode: 1 }).digital.slot, 1);
});

test('channel: roaming exclusion, data ACK and auto scan come from 0x34 as qdmr has them', () => {
    const c = channel({ flags34: 0b00000100 });
    assert.strictEqual(c.exclude_from_roaming, true);
    assert.strictEqual(c.data_ack_disable, false);
    assert.strictEqual(channel({ flags34: 0b00001000 }).data_ack_disable, true);
    assert.strictEqual(channel({ flags34: 0b00010000 }).auto_scan, true);
});

test('channel: DMR mode bit 1 of 0x34 set means simplex', () => {
    assert.strictEqual(channel({ mode: 1, flags34: 0b00000010 }).dmr_mode, 'Simplex');
    assert.strictEqual(channel({ mode: 1, flags34: 0 }).dmr_mode, 'Repeater');
});

test('channel: APRS settings are at 0x35 to 0x39 and the frequency correction is signed', () => {
    const c = channel({ aprsType: 1, fmAprsPtt: 1, dmrAprsPtt: 1, dmrAprsSystem: 3, correction: 0xfe });
    assert.strictEqual(c.aprs_report_type, 'Analog');
    assert.strictEqual(c.analog_aprs_ptt_mode, 'BOT');
    assert.strictEqual(c.digital_aprs_ptt_mode, 'On');
    assert.strictEqual(c.digital_aprs_report_channel, 3);
    assert.strictEqual(c.correct_frequency, -20);
    assert.strictEqual(channel({ aprsType: 2 }).aprs_report_type, 'Digital');
    assert.strictEqual(channel({}).aprs_report_type, 'Off');
});

test('channel: encryption keys come from 0x22 (AES) and 0x3d (ARC4)', () => {
    const c = channel({ mode: 1, aesKey: 2, flags3b: 0 });
    assert.strictEqual(c.digital.aes_digital_encryption, 2);
    const d = channel({ mode: 1, arc4Key: 5, flags3b: 0b00100000 });
    assert.strictEqual(d.digital.arc4_encryption_code, 5);
    assert.strictEqual(d.digital.extend_encryption, 'ARC4');
    assert.strictEqual(channel({ mode: 1 }).digital.digital_encryption, 'Off');
});

test('channel: DCS codes are octal, with 512 added for inverted', () => {
    const c = channel({ rxSig: 2, txSig: 2, rxDcs: 19, txDcs: 19 + 512 });   // binary 19 = octal 23
    assert.strictEqual(c.analog.ctcss_dcs_decode.dcs, 'D023N');
    assert.strictEqual(c.analog.ctcss_dcs_encode.dcs, 'D023I');
});

test('channel: the 62.5 Hz CTCSS tone at index 0 is not read as no tone', () => {
    const c = channel({ rxSig: 1, rxTone: 0, txSig: 1, txTone: 9 });
    assert.strictEqual(c.analog.ctcss_dcs_decode.tone, '62.5');
    assert.strictEqual(c.analog.ctcss_dcs_encode.tone, '88.5');
    assert.strictEqual(channel({}).analog.ctcss_dcs_decode.tone, 'None');
});

test('channel: transmit frequency follows the repeater mode bits', () => {
    assert.strictEqual(channel({ rx: 14600000, txOffset: 60000, repeater: 2 }).tx_frequency, '145.40000');   // negative
    assert.strictEqual(channel({ rx: 14600000, txOffset: 60000, repeater: 1 }).tx_frequency, '146.60000');   // positive
    assert.strictEqual(channel({ rx: 14600000, txOffset: 60000, repeater: 0 }).tx_frequency, '146.00000');   // simplex
});

test('channel: mixed mode channels are labelled as such', () => {
    assert.deepStrictEqual([0, 1, 2, 3].map(m => channel({ mode: m }).channel_type), ['A-Analog', 'D-Digital', 'A+D', 'D+A']);
});

// ── Analog address book (qdmr DTMFContactElement, 24 byte records) ───────────

function addressBookRecord(digits, name) {
    const r = new Uint8Array(24).fill(0xff);
    r.fill(0, 0, 8);
    const tab = '0123456789ABCD*#';
    [...digits].forEach((c, i) => { r[i >> 1] |= (i % 2 === 0) ? tab.indexOf(c) << 4 : tab.indexOf(c); });
    r[7] = digits.length;
    r.fill(0, 8, 24);
    [...name].forEach((c, i) => { r[8 + i] = c.charCodeAt(0); });
    return r;
}
function addressBook(records) {
    const buf = new Uint8Array(128 * 24).fill(0xff);
    records.forEach((r, i) => buf.set(r, i * 24));
    return plain(protocol._parseAnalogAddressBook(buf));
}

test('address book: digits at 0x00, digit count at 0x07 and the name at 0x08', () => {
    assert.deepStrictEqual(addressBook([addressBookRecord('12345', 'Contact1')]),
        [{ number: 1, phone_number: '12345', name: 'Contact1' }]);
});

test('address book: DTMF digits include A to D, star and hash', () => {
    assert.strictEqual(addressBook([addressBookRecord('9A*#BCD0', 'Tones')])[0].phone_number, '9A*#BCD0');
});

test('address book: blank and half erased records are skipped, and numbers keep their slot', () => {
    const blank = new Uint8Array(24).fill(0xff);
    const half = new Uint8Array(24).fill(0xff); half.fill(0, 0, 8);   // as read from a real radio: zero digits, no name
    const list = addressBook([blank, half, addressBookRecord('7', 'Third')]);
    assert.deepStrictEqual(list, [{ number: 3, phone_number: '7', name: 'Third' }]);
});

// ── FM broadcast channels (100 x 4 bytes, BCD in 100 Hz units, plus used and scan bitmaps) ──

test('FM: frequencies are 4 byte BCD in 100 Hz units', () => {
    const buf = new Uint8Array(400).fill(0xff);
    buf.set([0x00, 0x92, 0x90, 0x00], 0);    // 92.90 MHz
    buf.set([0x01, 0x00, 0x30, 0x00], 4);    // 100.30 MHz
    buf.set([0x00, 0x87, 0x50, 0x00], 8);    // 87.50 MHz
    const used = new Uint8Array(16); used[0] = 0b00000111;
    const scan = new Uint8Array(16); scan[0] = 0b00000101;
    assert.deepStrictEqual(plain(protocol._parseFM(buf, used, scan)).channels, [
        { number: 1, frequency: '92.90 MHz', scan: true },
        { number: 2, frequency: '100.30 MHz', scan: false },
        { number: 3, frequency: '87.50 MHz', scan: true },
    ]);
});

// ── 2-Tone general settings (qdmr TwoToneSettingsElement: 0x09 first tone ... 0x0e sidetone) ──

test('2-Tone general: tone and long tone durations are in 100 ms units at 0x09 to 0x0b, gap at 0x0c', () => {
    const g = new Uint8Array(16);
    g.set([5, 5, 10, 3, 10, 1], 9);   // first, second, long, gap (10 ms steps), auto reset, sidetone
    const r = plain(protocol._parseTwoTone(new Uint8Array(384).fill(0xff), new Uint8Array(4), new Uint8Array(768).fill(0xff), new Uint8Array(4), g)).general;
    assert.strictEqual(r.tone1_duration_s, '0.5');
    assert.strictEqual(r.tone2_duration_s, '0.5');
    assert.strictEqual(r.long_tone_duration_s, '1.0');
    assert.strictEqual(r.gap_time_ms, 30);
    assert.strictEqual(r.side_tone, 'On');
    assert.strictEqual(plain(protocol._parseTwoTone(new Uint8Array(384).fill(0xff), new Uint8Array(4), new Uint8Array(768).fill(0xff), new Uint8Array(4), new Uint8Array(16))).general.side_tone, 'Off');
});

// ── General settings (0x02500000 and 0x02501400) at qdmr's offsets ──────────

// [buffer, offset, raw bytes, field, expected]. The offsets are qdmr's GeneralSettingsElement /
// ExtendedSettingsElement; on a D878UVII the auto repeater ranges at 0xc4 and 0x24 (136, 174, 400
// and 500 MHz) confirm that layout.
const u32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
const settingsCases = [
    ['m', 0x22, [1], 'record_function', 'On'],
    ['m', 0x23, [2], 'dtmf_tx_time', '200ms'],
    ['m', 0x26, [3], 'display_brightness', 4],
    ['m', 0x27, [2], 'backlight_duration', '10s'],
    ['m', 0x28, [1], 'gps', 'On'],
    ['m', 0x29, [1], 'sms_alert', 'Ring'],
    ['m', 0x2b, [1], 'fm_monitor', 'On'],
    ['m', 0x2c, [1], 'main_channel', 'B'],
    ['m', 0x2d, [1], 'sub_channel_mode', 'On'],
    ['m', 0x2e, [2], 'tbst', '1750Hz'],
    ['m', 0x2f, [1], 'call_alert', 'Ring'],
    ['m', 0x3e, [1], 'remote_monitor', 'On'],
    ['m', 0x57, [1], 'enhance_sound', 'On'],
    ['m', 0x58, u32(40000000), 'vfo_scan_start_uhf', '400.0000 MHz'],
    ['m', 0x5c, u32(47000000), 'vfo_scan_end_uhf', '470.0000 MHz'],
    ['m', 0x6e, [1], 'call_maintained', 'On'],
    ['m', 0x6f, [3], 'priority_zone_a', 3],
    ['m', 0xd4, [1], 'auto_repeater_b', 'Positive'],
    ['m', 0xd7, [1], 'default_startup_ch', 'On'],
    ['m', 0xd8, [4], 'startup_zone_a', 5],
    ['m', 0xd9, [6], 'startup_zone_b', 7],
    ['m', 0x53, [1], 'gps_template', 'On'],
    ['m', 0x70, [2], 'priority_zone_b', 2],
    ['m', 0xae, [5], 'record_delay', '1.0s'],
    ['m', 0xaf, [1], 'call_display_mode', 'Call Sign'],
    ['m', 0xb5, [30], 'ranging_interval', '30s'],
    ['m', 0xb9, [1], 'show_current_contact', 'On'],
    ['m', 0xbb, [0], 'key_tone_level', 'Adjustable'],
    ['m', 0xbb, [7], 'key_tone_level', 7],
    ['m', 0xbc, [1], 'call_sign_color', 'Red'],
    ['m', 0xbd, [1], 'ranging_display', 'Feet'],
    ['m', 0xbe, [0x01], 'knob_lock', 'On'],
    ['m', 0xbe, [0x02], 'keyboard_lock', 'On'],
    ['m', 0xbe, [0x08], 'side_key_lock', 'On'],
    ['m', 0xbe, [0x10], 'profession_lock', 'On'],
    ['m', 0xbe, [0x04], 'side_key_lock', 'Off'],
    ['m', 0xc2, [1], 'show_last_heard', 'On'],
    ['m', 0xc3, [1], 'sms_format', 'Hytera'],
    ['m', 0xda, [0xff], 'startup_channel_a', 'VFO'],
    ['m', 0xdb, [9], 'startup_channel_b', 10],
    ['m', 0xe3, [1], 'keep_last_caller', 'On'],
    ['m', 0x31, [3], 'call_tone', 'Digital&Analog'],
    ['x', 0x35, [1], 'gps_mode', 'BDS'],
    ['x', 0x36, [3], 'ste_time', '30ms'],
];
for (const [buf, off, bytes, field, expected] of settingsCases) {
    test(`settings: ${field} is read from ${buf === 'm' ? '0x0250' : '0x0250 14'}${off.toString(16).padStart(2, '0')}`, () => {
        const m = new Uint8Array(240), x = new Uint8Array(256);
        (buf === 'm' ? m : x).set(bytes, off);
        assert.deepStrictEqual(plain(protocol._parseSettings(m, x))[field], expected);
    });
}

test('GPS roaming: fields are at qdmr offsets 0xdc to 0xdf, 0xe5 and 0xea', () => {
    const m = new Uint8Array(240);
    m[0xdc] = 2; m[0xdd] = 1; m[0xde] = 3; m[0xdf] = 2; m[0xe5] = 2; m[0xea] = 4;
    assert.deepStrictEqual(plain(protocol._parseGPSRoaming(m)), {
        roaming_zone: 3, repeater_check: 'On', repeater_check_interval: '20s', repeater_check_reconnections: 5,
        timed_roaming_start: 'Fixed Time', auto_roaming: 'Off', alert_out_of_range: 'Voice', out_of_range_reminder: 5,
    });
});

// ── APRS settings (0x02501000, qdmr D878UV APRSSettingsElement) ─────────────

test('APRS: callsigns, path, symbol, power and report options are at qdmr offsets', () => {
    const b = new Uint8Array(256);
    const put = (off, s) => [...s].forEach((c, i) => { b[off + i] = c.charCodeAt(0); });
    b.set([0x14, 0x43, 0x90, 0x00], 0xac);                    // 144.390 MHz
    b[0x05] = 30; b[0x06] = 1; b[0x0a] = 120; b[0x0b] = 4;
    b[0x0d] = 1; b[0x0e] = 39; b[0x0f] = 45; b[0x10] = 30; b[0x11] = 0;
    b[0x12] = 104; b[0x13] = 59; b[0x14] = 5; b[0x15] = 1;
    put(0x16, 'APAT81'); b[0x1c] = 0;
    put(0x1d, 'KF0TST'); b[0x23] = 7;
    put(0x24, 'WIDE1-1,WIDE2-2');
    b[0x39] = 0x2f; b[0x3a] = 0x26; b[0x3b] = 3; b[0x3c] = 60;
    b[0xa6] = 0xa0; b[0xa7] = 0x14;                           // 5280 ft
    b[0xa8] = 0b00100101; b[0xa9] = 1;
    b.set([0x00, 0x31, 0x09, 0x99], 0x50); b.fill(1, 0x70, 0x78);   // one talk group, the other seven slots empty
    const d = plain(protocol._parseAPRS(b, new Uint8Array(64), new Uint8Array(48), new Uint8Array(256))).digital;
    assert.strictEqual(d.tx_frequency, '144.39000 MHz');
    assert.strictEqual(d.tx_delay, '600ms');
    assert.strictEqual(d.send_sub_tone, 'CTCSS');
    assert.strictEqual(d.manual_tx_interval, '120s');
    assert.strictEqual(d.auto_tx_interval, '120s');
    assert.strictEqual(d.fixed_beacon, 'On');
    assert.strictEqual(d.latitude, "39°45.30'N");
    assert.strictEqual(d.longitude, "104°59.05'W");
    assert.strictEqual(d.dest_callsign, 'APAT81');
    assert.strictEqual(d.dest_ssid, 0);
    assert.strictEqual(d.your_callsign, 'KF0TST');
    assert.strictEqual(d.ssid, 7);
    assert.strictEqual(d.signal_path, 'WIDE1-1,WIDE2-2');
    assert.strictEqual(d.symbol_table, '/');
    assert.strictEqual(d.map_icon, '&');
    assert.strictEqual(d.tx_power, 'Turbo');
    assert.strictEqual(d.prewave_time, '600ms');
    assert.strictEqual(d.altitude_ft, 5280);
    assert.deepStrictEqual(d.other_options, ['Position', 'Object', 'WX Report', 'Other']);
    assert.deepStrictEqual(d.tg_list, [{ tg: '310999', call_type: 'Group Call', slot: 'Channel Slot' }]);
});

// ── Hot keys (qdmr HotKeyElement: 0x00 type 0 = call, 1 = menu; 0x01 menu item; 0x02 call type) ──

function hotKeyCombos(records) {
    const buf = new Uint8Array(18 * 48);
    records.forEach((r, i) => buf.set(r, i * 48));
    return plain(protocol._parseHotKey(new Uint8Array(16), new Uint8Array(1024), new Uint8Array(4), buf)).hot_keys;
}
const hk = (bytes) => { const r = new Uint8Array(48).fill(0); r.set(bytes, 0); return r; };

test('hot keys: type 1 is a menu item, using the SMS menu numbering', () => {
    const keys = hotKeyCombos([hk([1, 1, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), hk([1, 4, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), hk([1, 7, 0, 0xff])]);
    assert.deepStrictEqual(keys.slice(0, 3).map(k => [k.name, k.mode, k.menu]),
        [['Hot Key 1', 'Menu', 'SMS'], ['Hot Key 2', 'Menu', 'Received SMS'], ['Hot Key 3', 'Menu', 'Manual Dial']]);
});

test('hot keys: type 0 is a call, with its call type and object', () => {
    const k = hotKeyCombos([hk([0, 0, 1, 0, 4, 0, 0, 0, 0xff])])[0];   // digital group call to contact index 4
    assert.deepStrictEqual([k.mode, k.call_type, k.digital_call_type, k.call_object], ['Call', 'Digital', 'Group Call', 5]);
});

test('hot keys: an erased slot (0xff) is skipped', () => {
    const erased = new Uint8Array(48).fill(0xff);
    const keys = hotKeyCombos([erased]);
    assert.ok(!keys.some(k => k.name === 'Hot Key 1'), 'the erased first slot is not listed');
});

test('device info: a flag byte after a 6 character radio type is not part of it', () => {
    const buf = new Uint8Array(256).fill(0xff);
    [...'D878UV'].forEach((c, i) => { buf[0x10 + i] = c.charCodeAt(0); }); buf[0x16] = 1;
    assert.strictEqual(plain(protocol._parseDeviceInfo(buf)).radio_type, 'D878UV');
});

test('device info: the radio type keeps all of "D878UV2"', () => {
    const buf = new Uint8Array(256).fill(0xff);
    [...'D878UV2'].forEach((c, i) => { buf[0x10 + i] = c.charCodeAt(0); }); buf[0x17] = 1;
    assert.strictEqual(plain(protocol._parseDeviceInfo(buf)).radio_type, 'D878UV2');
});

// ── Auto reset time unit: 1 s on current firmware, 0.1 s before D878UV V1.24 ──
// AnyTone's change log (V1.24): "2Tone / 5Tone / DTMF Auto Reset Time changes to maximum 250S".

function withRadio(info, fn) {
    protocol.radioInfo = info;
    try { return fn(); } finally { protocol.radioInfo = undefined; }
}
const autoResetOf = (info) => withRadio(info, () => {
    const dtmf = new Uint8Array(16); dtmf[0x05] = 10;
    const two = new Uint8Array(16); two[0x0d] = 10;
    const five = new Uint8Array(0x80); five[0x20 + 0x0e] = 10;
    return [
        plain(protocol._parseDTMF(dtmf, new Uint8Array(16).fill(0xff), new Uint8Array(16).fill(0xff), new Uint8Array(256).fill(0xff))).general.auto_reset_s,
        plain(protocol._parseTwoTone(new Uint8Array(384).fill(0xff), new Uint8Array(4), new Uint8Array(768).fill(0xff), new Uint8Array(4), two)).general.auto_reset_s,
        plain(protocol._parseFiveTone(new Uint8Array(3200), new Uint8Array(16), new Uint8Array(512), five)).general.auto_reset_s,
    ];
});

test('auto reset: a D878UVII and current firmware use whole seconds', () => {
    assert.deepStrictEqual(autoResetOf({ model: 'ID878UV2', firmware: 'V101' }), ['10', '10', '10']);
    assert.deepStrictEqual(autoResetOf({ model: 'ID878UV', firmware: 'V124' }), ['10', '10', '10']);
    assert.deepStrictEqual(autoResetOf(undefined), ['10', '10', '10']);
});

test('auto reset: D878UV firmware before V1.24 used 0.1 s steps, however the version is written', () => {
    for (const fw of ['V121', 'V1.21', ' V121 ', 'v121']) {
        assert.deepStrictEqual(autoResetOf({ model: 'ID878UV', firmware: fw }), ['1.0', '1.0', '1.0'], fw);
    }
    assert.deepStrictEqual(autoResetOf({ model: 'ID878UV', firmware: 'V1.24' }), ['10', '10', '10']);
});

// ── GNSS mode (qdmr ExtendedSettingsElement::GNSS) ───────────────────────────

test('settings: GPS mode names', () => {
    const modes = [0, 1, 2, 3, 4, 5, 6].map(v => {
        const x = new Uint8Array(256); x[0x35] = v;
        return plain(protocol._parseSettings(new Uint8Array(240), x)).gps_mode;
    });
    assert.deepStrictEqual(modes, ['GPS', 'BDS', 'GPS+BDS', 'GLONASS', 'GPS+GLONASS', 'BDS+GLONASS', 'GPS+BDS+GLONASS']);
});

// ── Boot settings (qdmr BootSettingsElement) ─────────────────────────────────

test('boot settings: intro line 1, intro line 2 and an 8 digit boot password', () => {
    const b = new Uint8Array(48);
    [...'Line one'].forEach((c, i) => { b[i] = c.charCodeAt(0); });
    [...'Line two'].forEach((c, i) => { b[0x10 + i] = c.charCodeAt(0); });
    [...'12345678'].forEach((c, i) => { b[0x20 + i] = c.charCodeAt(0); });
    assert.deepStrictEqual(plain(protocol._parsePowerOnSettings(b)),
        { intro_line_1: 'Line one', intro_line_2: 'Line two', boot_password: '12345678' });
    assert.deepStrictEqual(plain(protocol._parsePowerOnSettings(new Uint8Array(48))),
        { intro_line_1: null, intro_line_2: null, boot_password: null });
});

// ── Encryption code lists: basic (0x024c1700, 2 byte keys) and enhanced (0x024c1800) ──

test('basic encryption: 32 two byte keys, 0xffff and 0 mean not set', () => {
    const b = new Uint8Array(64).fill(0xff);
    b.set([0x12, 0x34], 4);          // slot 3
    b.set([0x00, 0x00], 6);          // slot 4: not set
    b.set([0xab, 0xcd], 62);         // slot 32
    assert.deepStrictEqual(plain(protocol._parseBasicEncryption(b)), [{ number: 3, key: '1234' }, { number: 32, key: 'ABCD' }]);
});

test('readCodeplug: a failed basic key read leaves the rest of the codeplug and adds a warning', async () => {
    const cp = await readWith(async (a, size) => {
        if (a === 0x024c1700) throw new Error('Read timeout at 0x024c1700 after 5 attempts');
        return new Uint8Array(size);
    });
    assert.deepStrictEqual(cp.digital.encryption, []);
    assert.ok(cp.metadata.warnings.some(w => /basic encryption keys were not read: Read timeout/.test(w)));
    assert.ok(cp.metadata.radio_model);
});

test('readCodeplug: basic keys are read at 0x024c1700 and enhanced keys stay at 0x024c1800', async () => {
    const seen = [];
    const cp = await readWith(async (a, size) => {
        seen.push([a, size]);
        if (a === 0x024c1700) { const b = new Uint8Array(size).fill(0xff); b.set([0x12, 0x34], 0); return b; }
        return new Uint8Array(size).fill(a === 0x024c1800 ? 0xff : 0);
    });
    assert.ok(seen.some(([a, s]) => a === 0x024c1700 && s === 64));
    assert.deepStrictEqual(cp.digital.encryption, [{ number: 1, key: '1234' }]);
    assert.deepStrictEqual(cp.digital.enhanced_encryption, []);
});

// ── Friends list ─────────────────────────────────────────────────────────────

test('friends list: the talk group records carry no friend flag, so none is derived from them', () => {
    // The flags live in the radio\'s digital contact database (0x04000000), which is not read.
    const buf = new Uint8Array(100);
    buf[0] = 1; [...'TG'].forEach((c, i) => { buf[1 + i] = c.charCodeAt(0); });
    buf.set([0x00, 0x00, 0x00, 0x91], 0x23); buf[0x27] = 0x11;    // alert byte with a high nibble
    const used = new Uint8Array(1250).fill(0xff); used[0] = 0b11111110;
    const r = plain(protocol._parseTalkGroups(used, buf));
    assert.deepStrictEqual(r.friends_list, []);
    assert.strictEqual(r.contacts[0].call_alert, 'Ring');
});

// ── Contact ID table ─────────────────────────────────────────────────────────

// qdmr ContactMapElement: +0 (BCD ID << 1 | group) little-endian, +4 contact index little-endian.
function contactIdEntries(entries) {
    const buf = new Uint8Array(entries.length * 8).fill(0xff);
    const view = new DataView(buf.buffer);
    entries.forEach((e, i) => {
        if (e === null) return;                                    // leave the entry erased
        const bcd = parseInt(String(e.id).padStart(8, '0'), 16);   // decimal digits as hex digits
        view.setUint32(i * 8, ((bcd << 1) | (e.group ? 1 : 0)) >>> 0, true);
        view.setUint32(i * 8 + 4, e.index, true);
    });
    return buf;
}

test('contact ID table: decodes the BCD ID, the group flag and the index', () => {
    const buf = contactIdEntries([
        { id: 3123456, group: false, index: 0 },
        { id: 91, group: true, index: 5 },
        { id: 16777215, group: false, index: 9999 },
    ]);
    assert.deepStrictEqual(plain(protocol._parseContactIdTable(buf)), [
        { id: '3123456', group: false, index: 0 },
        { id: '91', group: true, index: 5 },
        { id: '16777215', group: false, index: 9999 },
    ]);
});

test('contact ID table: skips erased entries and entries that are not BCD', () => {
    const buf = contactIdEntries([null, { id: 100, group: false, index: 1 }, null]);
    new DataView(buf.buffer).setUint32(16, 0x0000001e, true);      // third entry: nibble 0xF, not BCD
    new DataView(buf.buffer).setUint32(20, 2, true);
    assert.deepStrictEqual(plain(protocol._parseContactIdTable(buf)), [{ id: '100', group: false, index: 1 }]);
});

test('contact ID table: zero-filled padding is not an entry', () => {
    const buf = new Uint8Array(24);
    buf.set(contactIdEntries([{ id: 100, group: false, index: 1 }]), 0);
    assert.deepStrictEqual(plain(protocol._parseContactIdTable(buf)), [{ id: '100', group: false, index: 1 }]);
});

// ── Primary radio ID ─────────────────────────────────────────────────────────

// qdmr PrimaryRadioIdElement: +0 ID as 8 packed BCD digits (big endian), +4 enabled, +5 name.
function primaryIdBlock({ id = [0x03, 0x12, 0x34, 0x56], enabled = 1, name = 'My Radio' } = {}) {
    const b = new Uint8Array(0x20);
    b.set(id, 0);
    b[4] = enabled;
    b.set(Array.from(name, (c) => c.charCodeAt(0)), 5);
    return b;
}
const parsePrimary = (block) => plain(protocol._parsePrimaryRadioId(block));

test('primary radio ID: decodes the BCD number, the enabled flag and the name', () => {
    assert.deepStrictEqual(parsePrimary(primaryIdBlock()), { dmr_id: '3123456', name: 'My Radio', enabled: true });
    assert.strictEqual(parsePrimary(primaryIdBlock({ enabled: 0 })).enabled, false);
});

test('primary radio ID: an empty, erased or invalid element gives null', () => {
    assert.strictEqual(protocol._parsePrimaryRadioId(new Uint8Array(0x20)), null);                          // zeros
    assert.strictEqual(protocol._parsePrimaryRadioId(new Uint8Array(0x20).fill(0xff)), null);               // erased
    assert.strictEqual(protocol._parsePrimaryRadioId(primaryIdBlock({ name: '' })), null);                  // no name
    assert.strictEqual(protocol._parsePrimaryRadioId(primaryIdBlock({ id: [0, 0, 0, 0] })), null);          // ID 0
    assert.strictEqual(protocol._parsePrimaryRadioId(primaryIdBlock({ id: [0x03, 0x1a, 0x34, 0x56] })), null); // not BCD
});

test('primary radio ID: the name stops at the first non-printable byte', () => {
    const bad = primaryIdBlock({ name: 'Abc' });
    bad.set([0xe9, 0x58], 8);                         // a high byte after "Abc", then more text
    assert.strictEqual(parsePrimary(bad).name, 'Abc');
});

test('primary radio ID: the name stops at the first NUL and is capped at 26 characters', () => {
    const long = primaryIdBlock({ name: 'A'.repeat(27) });   // the most that fits in the 0x20-byte block
    assert.strictEqual(parsePrimary(long).name.length, 26);
    const nul = primaryIdBlock({ name: 'Short' });
    nul.set([0x58, 0x58], 11);                       // text after the NUL terminator
    assert.strictEqual(parsePrimary(nul).name, 'Short');
});

// ── 5-Tone general settings ──────────────────────────────────────────────────

// 0x024c1020: DR=02 DS=00 LI=05 DT=46 SI=03 08 05 00 01 00 00 TL=14 PI=00 AR=64 DF=01
// 0x024c1030: SS=01 ??=0d SC=0f ST=00 DT=14 FD=32 PT=01
const upstreamDump = bytes(
    [0x00, 0x02, 0x00, 0x05, 0x46, 0x03, 0x08, 0x05, 0x00, 0x01, 0x00, 0x00, 0x14, 0x00, 0x64, 0x01],
    [0x01, 0x0d, 0x0f, 0x00, 0x14, 0x32, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

function fiveToneBlock(fieldsAt0x20) {
    // The block read from 0x024c1000 is 0x80 bytes; the first 0x20 are not settings.
    const block = new Uint8Array(0x80);
    block.set(fieldsAt0x20, 0x20);
    return block;
}
const parseGeneral = (block) => protocol._parseFiveTone(
    new Uint8Array(100 * 32), new Uint8Array(16), new Uint8Array(16 * 32), block).general;

test('5-Tone general settings: decodes the upstream hex dump as that document describes it', () => {
    // the dump predates the 1 s auto reset unit
    const g = withRadio({ model: 'ID878UV', firmware: 'V119' }, () => parseGeneral(fiveToneBlock(upstreamDump)));
    assert.strictEqual(g.decode_response, 'Beep Tone & Respond');   // DR 0x02
    assert.strictEqual(g.decode_standard, 'ZVEI1');                 // DS 0x00
    assert.strictEqual(g.decode_id_length, 5);                      // LI
    assert.strictEqual(g.decode_time_ms, 70);                       // DT 0x46 = 70 ms
    assert.strictEqual(g.time_lapse_ms, 200);                       // TL 0x14 * 10 ms
    assert.strictEqual(g.ptt_id, 'Off');                            // PI 0x00
    assert.strictEqual(g.auto_reset_s, '10.0');                     // AR 0x64 / 10 s
    assert.strictEqual(g.first_delay_ms, 10);                       // DF 0x01 * 10 ms
    assert.strictEqual(g.side_tone, 'On');                          // SS 0x01
    assert.strictEqual(g.stop_code, 'F');                           // SC 0x0f -> 'F'
    assert.strictEqual(g.stop_time_ms, 0);                          // ST
    assert.strictEqual(g.decode_time2_ms, 200);                     // DT 0x14 * 10 ms
    assert.strictEqual(g.first_delay2_ms, 500);                     // FD 0x32 * 10 ms
    assert.strictEqual(g.pre_time_ms, 10);                          // PT 0x01 * 10 ms
});

test('5-Tone general settings: the unused byte at 0x20 is not read as the response', () => {
    // If the parser started one byte early, the 0x00 here would read as response 'None'.
    const g = parseGeneral(fiveToneBlock(upstreamDump));
    assert.notStrictEqual(g.decode_response, 'None');
});

test('5-Tone stop codes: 0 is off, 10 to 15 are A to F', () => {
    const stop = (v) => {
        const f = Uint8Array.from(upstreamDump);
        f[0x12] = v;
        return parseGeneral(fiveToneBlock(f)).stop_code;
    };
    assert.deepStrictEqual([0, 10, 11, 15].map(stop), ['Off', 'A', 'B', 'F']);
});

test('5-Tone standards follow the qdmr order', () => {
    const standard = (v) => {
        const f = Uint8Array.from(upstreamDump);
        f[0x02] = v;
        return parseGeneral(fiveToneBlock(f)).decode_standard;
    };
    assert.deepStrictEqual([0, 8, 10, 11, 13, 14].map(standard),
        ['ZVEI1', 'PCCIR', 'EuroSignal', 'NATEL', 'CCITT', 'EIA']);
});

// ── Whole read, with the serial layer replaced ───────────────────────────────

async function readWith(readRegion, model = 'ID878UV') {
    sandbox.window.stateManager = { setActiveCodeplug: async () => {} };
    const p = vm.runInContext('new AnyToneProtocol()', sandbox);
    p.connected = true;
    p.radioInfo = { model, firmware: 'V100' };   // the identify response gives 'ID878UV' or 'ID878UV2'
    p._readRegion = readRegion;
    return plain(await p.readCodeplug());
}
const blank = async (addr, size) => new Uint8Array(size);

// A fake serial port that answers every write with an ACK, like a radio in PC mode
function fakeRadioPort(log = { writes: [], opened: 0, closed: 0 }) {
    let ctrl;
    return {
        log,
        open: async () => { log.opened++; },
        close: async () => { log.closed++; },
        readable: new ReadableStream({ start(c) { ctrl = c; } }),
        writable: { getWriter: () => ({ write: async (d) => { log.writes.push(Array.from(d)); ctrl.enqueue(new Uint8Array([0x06])); }, releaseLock() {} }) },
    };
}

const asyncTests = [
    ['readCodeplug: reads the ARC4 key area and bitmap, and 0x80 bytes of 5-Tone settings', async () => {
        const seen = [];
        await readWith(async (addr, size) => { seen.push([addr, size]); return blank(addr, size); });
        const has = (addr, size) => seen.some(([a, s]) => a === addr && s === size);
        assert.ok(has(0x025c0c00, 255 * 16), 'ARC4 keys');
        assert.ok(has(0x025c1c00, 32), 'ARC4 bitmap');
        assert.ok(has(0x024c1000, 0x80), '5-Tone settings');
        assert.ok(!seen.some(([a, s]) => a === 0x024c1500 && s !== 500), 'the ARC4 keys are not read at 0x024c1500 any more (only the 500-byte channel bitmap is)');
        assert.ok(!seen.some(([a]) => a === 0x024c1020), 'no read at the old 5-Tone address');
    }],
    ['readCodeplug: reads the primary radio ID and still reads the AES keys', async () => {
        const seen = [];
        await readWith(async (addr, size) => { seen.push([addr, size]); return blank(addr, size); });
        const has = (addr, size) => seen.some(([a, s]) => a === addr && s === size);
        assert.ok(has(0x02582000, 0x20), 'primary radio ID');
        assert.ok(has(0x024c4000, 255 * 64), 'AES keys');
    }],
    ['readCodeplug: the master ID is the primary radio ID, matched to its list entry', async () => {
        const cp = await readWith(async (addr, size) => {
            const buf = new Uint8Array(size);
            if (addr === 0x02580000) { buf.set([0x03, 0x12, 0x34, 0x56], 0); buf.set(Array.from('Club', (c) => c.charCodeAt(0)), 5); }
            if (addr === 0x02582000) buf.set(primaryIdBlock(), 0);
            return buf;
        });
        assert.deepStrictEqual(cp.digital.master_id,
            { number: 1, dmr_id: '3123456', name: 'My Radio', source: 'primary_radio_id', primary_enabled: true });
    }],
    ['readCodeplug: a primary radio ID that is not in the list still becomes the master ID', async () => {
        const cp = await readWith(async (addr, size) => {
            const buf = new Uint8Array(size);
            if (addr === 0x02582000) buf.set(primaryIdBlock({ id: [0x03, 0x99, 0x99, 0x99], enabled: 0 }), 0);
            return buf;
        });
        assert.strictEqual(cp.digital.master_id.number, null);
        assert.strictEqual(cp.digital.master_id.dmr_id, '3999999');
        assert.strictEqual(cp.digital.master_id.primary_enabled, false);
    }],
    ['readCodeplug: without a primary radio ID the master is the list entry chosen in settings', async () => {
        const cp = await readWith(async (addr, size) => {
            const buf = new Uint8Array(size);
            if (addr === 0x02580000) {                    // the whole 250-entry list is one read
                buf.set([0x03, 0x11, 0x11, 0x11], 2 * 32);
                buf.set(Array.from('Third', (c) => c.charCodeAt(0)), 2 * 32 + 5);
            }
            if (addr === 0x02500000) buf[0x1f] = 0;       // settings byte 0x1f = list index
            return buf;
        });
        // entries that are all zero bytes are skipped, so the third slot is the only list entry
        assert.strictEqual(cp.digital.master_id.source, 'radio_id_list');
        assert.strictEqual(cp.digital.master_id.dmr_id, '3111111');
    }],
    ['readCodeplug: the settings index picks the entry by slot, even when earlier slots are blank', async () => {
        const cp = await readWith(async (addr, size) => {
            const buf = new Uint8Array(size);
            if (addr === 0x02580000) {                    // slots 1 and 2 used, slot 0 blank
                buf.set([0x03, 0x11, 0x11, 0x11], 1 * 32); buf.set(Array.from('One', (c) => c.charCodeAt(0)), 1 * 32 + 5);
                buf.set([0x03, 0x22, 0x22, 0x22], 2 * 32); buf.set(Array.from('Two', (c) => c.charCodeAt(0)), 2 * 32 + 5);
            }
            if (addr === 0x02500000) buf[0x1f] = 2;       // the radio's master is slot 2
            return buf;
        });
        assert.strictEqual(cp.digital.master_id.dmr_id, '3222222');
        assert.strictEqual(cp.digital.master_id.number, 3);
    }],
    ['readCodeplug: the contact ID table is read at the address for the radio model, sized by the contacts in use', async () => {
        const inUse = (n) => { const b = new Uint8Array(1250).fill(0xff); for (let i = 0; i < n; i++) b[i >> 3] &= ~(1 << (i & 7)); return b; };
        for (const [model, addr] of [['ID878UV', 0x04340000], ['ID878UV2', 0x04800000]]) {
            const seen = [];
            await readWith(async (a, size) => {
                seen.push([a, size]);
                return a === 0x02640000 ? inUse(3) : new Uint8Array(size);
            }, model);
            const read = seen.find(([a]) => a === addr);
            assert.ok(read, model + ': table read at ' + addr.toString(16));
            assert.strictEqual(read[1], 32, model + ': 3 contacts + 1 entry = 4 entries of 8 bytes');
            const other = model === 'ID878UV' ? 0x04800000 : 0x04340000;
            assert.ok(!seen.some(([a]) => a === other), model + ': the other model\'s address is not read');
        }
    }],
    ['readCodeplug: only the contacts up to the last one in use are read, and the ID and alert sit at qdmr\'s offsets', async () => {
        const seen = [];
        const cp = await readWith(async (a, size, upTo) => {
            seen.push([a, size, upTo]);
            if (a === 0x02640000) { const b = new Uint8Array(size).fill(0xff); b[0] = 0b11111010; return b; }   // contacts 0 and 2
            const b = new Uint8Array(size);
            if (a === 0x02680000) {
                // record 2: Group Call, name 'TG 505', number 505 (BCD big-endian at 0x23), alert Ring at 0x27
                const r = 2 * 100;
                b[r] = 1; [...'TG 505'].forEach((c, i) => { b[r + 1 + i] = c.charCodeAt(0); });
                b.set([0x00, 0x00, 0x05, 0x05], r + 0x23); b[r + 0x27] = 1;
                b[1] = 0x41;   // record 0: name 'A', number 0
            }
            return b;
        });
        assert.deepStrictEqual(seen.find(([a]) => a === 0x02680000), [0x02680000, 1000000, 300]);
        const c = cp.digital.contacts.find(x => x.name === 'TG 505');
        assert.strictEqual(c.dmr_id, '505');
        assert.strictEqual(c.call_alert, 'Ring');
    }],
    ['readCodeplug: channel sections the bitmap marks empty are not read', async () => {
        const seen = [];
        await readWith(async (a, size) => {
            seen.push(a);
            if (a === 0x024c1500) { const b = new Uint8Array(size); b[0] = 0x01; b[17] = 0x01; return b; }   // channels 0 and 136
            return new Uint8Array(size);
        });
        const sections = seen.filter(a => a >= 0x800000 && a <= 0xfc0000 && a % 0x40000 === 0);
        assert.deepStrictEqual(sections, [0x800000, 0x840000]);   // sections 0 (channels 0-127) and 1 (128-255)
    }],
    ['readCodeplug: with no usable channel bitmap every channel section is read', async () => {
        for (const bitmap of ['fail', 'empty']) {
            const seen = [];
            const cp = await readWith(async (a, size) => {
                seen.push(a);
                if (a === 0x024c1500) { if (bitmap === 'fail') throw new Error('timeout'); return new Uint8Array(size); }
                return new Uint8Array(size);
            });
            assert.strictEqual(seen.filter(a => a >= 0x800000 && a <= 0xfc0000 && a % 0x40000 === 0).length, 32, bitmap);
            if (bitmap === 'fail') assert.ok(cp.metadata.warnings.some(w => /channel bitmap was not read/.test(w)));
        }
    }],
    ['readCodeplug: zones are read only up to the last zone in use, and scan lists only when in use', async () => {
        const seen = [];
        await readWith(async (a, size, upTo) => {
            seen.push([a, size, upTo]);
            if (a === 0x024c1300) { const b = new Uint8Array(size); b[0] = 0b00000101; return b; }   // zones 0 and 2
            if (a === 0x024c1340) { const b = new Uint8Array(size); b[0] = 0b00000010; return b; }   // scan list 1 only
            return new Uint8Array(size);
        });
        assert.deepStrictEqual(seen.find(([a]) => a === 0x02540000), [0x02540000, 8000, 96]);
        assert.deepStrictEqual(seen.find(([a]) => a === 0x01000000), [0x01000000, 128000, 1536]);
        assert.strictEqual(seen.filter(([, s]) => s === 144).length, 1);
    }],
    ['readCodeplug: the contact ID table comes through into the codeplug', async () => {
        const cp = await readWith(async (a, size) => {
            if (a === 0x02640000) { const b = new Uint8Array(size).fill(0xff); b[0] = 0b11111100; return b; }   // contacts 0 and 1
            if (a === 0x04340000) return contactIdEntries([{ id: 3100, group: true, index: 0 }, { id: 3101, group: false, index: 1 }, null]);
            return new Uint8Array(size);
        });
        assert.deepStrictEqual(cp.digital.contact_id_table, [
            { id: '3100', group: true, index: 0 }, { id: '3101', group: false, index: 1 }]);
    }],
    ['readCodeplug: no contacts means an empty table and no read', async () => {
        const seen = [];
        const cp = await readWith(async (a, size) => {
            seen.push(a);
            return a === 0x02640000 ? new Uint8Array(size).fill(0xff) : new Uint8Array(size);
        });
        assert.deepStrictEqual(cp.digital.contact_id_table, []);
        assert.ok(!seen.includes(0x04340000));
    }],
    ['readCodeplug: an unrecognised model skips the table with a warning', async () => {
        const seen = [];
        const cp = await readWith(async (a, size) => { seen.push(a); return new Uint8Array(size); }, 'AT-D878UV');
        assert.strictEqual(cp.digital.contact_id_table, null);
        assert.ok(!seen.includes(0x04340000) && !seen.includes(0x04800000));
        assert.ok(cp.metadata.warnings.some((w) => /contact ID table was not read: radio model "AT-D878UV" is not recognised/.test(w)));
    }],
    ['readCodeplug: a failed contact ID table read leaves the rest of the codeplug and adds a warning', async () => {
        const cp = await readWith(async (a, size) => {
            if (a === 0x04340000) throw new Error('Read timeout at 0x04340000 after 5 attempts');
            return new Uint8Array(size);
        });
        assert.strictEqual(cp.digital.contact_id_table, null);
        assert.ok(cp.metadata.warnings.some((w) => /The contact ID table was not read: Read timeout/.test(w)));
        assert.ok(cp.metadata.radio_model);
    }],
    ['SerialBuffer.cancel releases the stream lock, so the port can be closed', async () => {
        const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); } });
        const buf = vm.runInContext('SerialBuffer', sandbox);
        const b = new buf(stream);
        assert.strictEqual(stream.locked, true);
        await b.cancel();
        assert.strictEqual(stream.locked, false, 'port.close() fails while the readable is locked');
    }],
    ['disconnect: closes the port and does not swallow a close failure silently', async () => {
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        let closed = 0;
        p._writer = { releaseLock() {} };
        p._buf = { cancel: async () => {} };
        p._port = { close: async () => { closed++; } };
        await p.disconnect();
        assert.strictEqual(closed, 1);
        assert.strictEqual(p._port, null);
    }],
    ['endSession: reopens the granted port, sends END, closes it and ends the session', async () => {
        const events = [];
        const port = fakeRadioPort();
        sandbox.navigator = { serial: { getPorts: async () => [port], requestPort: async () => { throw new Error('should not ask'); } } };
        sandbox.window.dispatchEvent = (e) => events.push(e.detail.open);
        sandbox.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o.detail; } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p._setSession(true);                                   // as after a read: port closed, radio still in PC mode
        assert.strictEqual(p.sessionOpen, true);
        assert.strictEqual(await p.endSession(), true);
        assert.deepStrictEqual(port.log.writes, [[0x02], [0x45, 0x4e, 0x44]]);   // ident to check it is the radio, then END
        assert.strictEqual(port.log.opened, 1); assert.strictEqual(port.log.closed, 1);
        assert.strictEqual(p.sessionOpen, false);
        assert.deepStrictEqual(events, [true, false]);
        delete sandbox.window.dispatchEvent; delete sandbox.CustomEvent; sandbox.navigator = {};
    }],
    ['endSession: if END cannot be written the session stays open and the error is reported', async () => {
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        let closed = 0;
        p._setSession(true);
        p._writer = { releaseLock() {} };
        p._buf = { readUntil: async () => new Uint8Array([0x06]), cancel: async () => {}, drain() {} };
        p._port = { close: async () => { closed++; } };
        p._write = async () => { throw new Error('device lost'); };
        await assert.rejects(() => p.endSession(), /device lost/);
        assert.strictEqual(p.sessionOpen, true, 'the user can retry');
        assert.strictEqual(closed, 1, 'the port is still closed');
    }],
    ['endSession: reopens the port used for the read, not whichever one is granted', async () => {
        const radio = fakeRadioPort(), other = fakeRadioPort();
        sandbox.navigator = { serial: { getPorts: async () => [other, radio] } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p._radioPort = radio; p._setSession(true);
        await p.endSession();
        assert.strictEqual(radio.log.opened, 1);
        assert.strictEqual(other.log.opened, 0);
        sandbox.navigator = {};
    }],
    ['endSession: a device that does not answer ident gets no END, and the session is cleared', async () => {
        const writes = []; let closed = 0;
        const port = { open: async () => {}, close: async () => { closed++; },
            readable: new ReadableStream({ start() {} }),   // never answers
            writable: { getWriter: () => ({ write: async (d) => { writes.push(Array.from(d)); }, releaseLock() {} }) } };
        sandbox.navigator = { serial: { getPorts: async () => [port] } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p._setSession(true);
        await assert.rejects(() => p.endSession(), /did not answer/);
        assert.deepStrictEqual(writes, [[0x02]], 'no END');
        assert.strictEqual(closed, 1);
        assert.strictEqual(p.sessionOpen, false);
        assert.strictEqual(p._port, null);
        sandbox.navigator = {};
    }],
    ['endSession: a failure while reopening closes the port and leaves nothing half set up', async () => {
        let closed = 0;
        const port = { open: async () => {}, close: async () => { closed++; }, readable: new ReadableStream({ start() {} }),
            writable: { getWriter: () => { throw new Error('locked'); } } };
        sandbox.navigator = { serial: { getPorts: async () => [port] } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p._setSession(true);
        await assert.rejects(() => p.endSession(), /locked/);
        assert.strictEqual(closed, 1);
        assert.strictEqual(p._port, null); assert.strictEqual(p._buf, null);
        assert.strictEqual(p.sessionOpen, true);
        sandbox.navigator = {};
    }],
    ['session: an unrelated serial device disconnecting does not end it', async () => {
        let handler;
        sandbox.navigator = { serial: { addEventListener: (n, h) => { if (n === 'disconnect') handler = h; } } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        const radio = {}, other = {};
        p._radioPort = radio; p._setSession(true);
        handler({ target: other });
        assert.strictEqual(p.sessionOpen, true);
        handler({ target: radio });
        assert.strictEqual(p.sessionOpen, false);
        sandbox.navigator = {};
    }],
    ['session: it survives a page reload (kept in sessionStorage)', async () => {
        const store = {};
        sandbox.sessionStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
        const a = vm.runInContext('new AnyToneProtocol()', sandbox);
        assert.strictEqual(a.sessionOpen, false);
        a._setSession(true);
        assert.strictEqual(vm.runInContext('new AnyToneProtocol()', sandbox).sessionOpen, true);
        a._setSession(false);
        assert.strictEqual(vm.runInContext('new AnyToneProtocol()', sandbox).sessionOpen, false);
        delete sandbox.sessionStorage;
    }],
    ['readCodeplug: PROGRAM is not sent after a failed read', async () => {
        const writes = [];
        sandbox.window.stateManager = { setActiveCodeplug: async () => {} };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p.connected = true; p.radioInfo = { model: 'ID878UV2', firmware: 'V101' };
        p._readRegion = async () => { throw new Error('timeout'); };
        p._writer = {}; p._write = async (d) => { writes.push(d); };
        p._buf = { readExact: async () => new Uint8Array([0x51, 0x58, 0x06]), drain() {} };
        await assert.rejects(() => p.readCodeplug());
        assert.deepStrictEqual(writes, []);
    }],
    ['endSession: does nothing when no session is open', async () => {
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        let touched = false;
        sandbox.navigator = { serial: { getPorts: async () => { touched = true; return []; } } };
        assert.strictEqual(await p.endSession(), false);
        assert.strictEqual(touched, false);
        sandbox.navigator = {};
    }],
    ['endSession: if the radio is unplugged the session is marked ended by the serial disconnect event', async () => {
        let handler;
        sandbox.navigator = { serial: { addEventListener: (n, h) => { if (n === 'disconnect') handler = h; } } };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p._setSession(true);
        handler();
        assert.strictEqual(p.sessionOpen, false);
        sandbox.navigator = {};
    }],
    ['readCodeplug: ends with PROGRAM so the radio shows PC Mode again, and never sends END', async () => {
        const writes = [];
        sandbox.window.stateManager = { setActiveCodeplug: async () => {} };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p.connected = true; p.radioInfo = { model: 'ID878UV2', firmware: 'V101' };
        p._readRegion = async (a, s) => new Uint8Array(s);
        p._writer = {};
        p._write = async (d) => { writes.push(String.fromCharCode(...d)); };
        p._buf = { readExact: async () => new Uint8Array([0x51, 0x58, 0x06]), drain() {} };
        await p.readCodeplug();
        assert.deepStrictEqual(writes, ['PROGRAM']);
    }],
    ['readCodeplug: a radio that does not answer the final PROGRAM does not fail the read', async () => {
        sandbox.window.stateManager = { setActiveCodeplug: async () => {} };
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        p.connected = true; p.radioInfo = { model: 'ID878UV2', firmware: 'V101' };
        p._readRegion = async (a, s) => new Uint8Array(s);
        p._writer = {};
        p._write = async () => {};
        p._buf = { readExact: async () => { throw new Error('timeout'); }, drain() {} };
        const cp = await p.readCodeplug();
        assert.ok(cp.metadata);
    }],
    ['connect: a radio already in PC mode is reused, with no PROGRAM and no END', async () => {
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        const sent = [];
        p._write = async (d) => { sent.push(Array.from(d)); };
        p._buf = { readUntil: async () => new Uint8Array([0x49, 0x44, 0x06]), drain() {} };
        await p._enterProgrammingMode();
        assert.deepStrictEqual(sent, [[0x02]]);
    }],
    ['connect: a radio in normal mode gets PROGRAM, and END is never sent', async () => {
        const p = vm.runInContext('new AnyToneProtocol()', sandbox);
        const sent = [];
        p._write = async (d) => { sent.push(Array.from(d)); };
        p._buf = {
            readUntil: async () => { throw new Error('timeout'); },        // ident: no answer
            readExact: async () => new Uint8Array([0x51, 0x58, 0x06]),     // PROGRAM: "QX" + ACK
            drain() {},
        };
        await p._enterProgrammingMode();
        assert.deepStrictEqual(sent, [[0x02], Array.from('PROGRAM', c => c.charCodeAt(0))]);
        assert.ok(!sent.some(d => d[0] === 0x45), 'no END');
    }],
    ['disconnect: END is sent only when exitProgramming is true', async () => {
        for (const [opts, expectEnd] of [[undefined, false], [{ exitProgramming: true }, true]]) {
            const p = vm.runInContext('new AnyToneProtocol()', sandbox);
            const sent = [];
            p._write = async (d) => { sent.push(Array.from(d)); };
            p._writer = { releaseLock() {} };
            p._buf = { readUntil: async () => new Uint8Array([0x06]), cancel() {} };
            p._port = { close: async () => {} };
            await p.disconnect(opts);
            assert.strictEqual(sent.some(d => d.join() === '69,78,68'), expectEnd, JSON.stringify(opts));
        }
    }],
    ['readCodeplug: a failed primary radio ID read falls back to the list and adds a warning', async () => {
        const cp = await readWith(async (addr, size) => {
            if (addr === 0x02582000) throw new Error('Read timeout at 0x02582000 after 5 attempts');
            const buf = new Uint8Array(size);
            if (addr === 0x02580000) { buf.set([0x03, 0x12, 0x34, 0x56], 0); buf.set(Array.from('Club', (c) => c.charCodeAt(0)), 5); }
            return buf;
        });
        assert.strictEqual(cp.digital.master_id.source, 'radio_id_list');
        assert.strictEqual(cp.digital.master_id.name, 'Club');
        assert.ok(cp.metadata.warnings.some((w) => /The primary radio ID was not read: Read timeout/.test(w)));
    }],
    ['readCodeplug: a failed ARC4 read gives no keys and does not fail the whole read', async () => {
        const cp = await readWith(async (addr, size) => {
            if (addr === 0x025c0c00) throw new Error('Read timeout at 0x025c0c00 after 5 attempts');
            return blank(addr, size);
        });
        assert.deepStrictEqual(cp.digital.arc4_encryption, []);
        assert.ok(cp.metadata.radio_model);
        assert.strictEqual(cp.metadata.warnings.length, 1);
        assert.ok(/ARC4 keys were not read: Read timeout/.test(cp.metadata.warnings[0]));
    }],
    ['readCodeplug: ARC4 keys come through into the codeplug', async () => {
        const cp = await readWith(async (addr, size) => {
            const buf = new Uint8Array(size);
            if (addr === 0x025c0c00) buf.set([0x02, 1, 2, 3, 4, 5], 16);   // slot 1
            if (addr === 0x025c1c00) buf[0] = 0b10;                          // bit 1
            return buf;
        });
        assert.deepStrictEqual(cp.digital.arc4_encryption, [{ number: 2, key: '0102030405', name: null }]);
        assert.strictEqual(cp.metadata.warnings, undefined, 'no warning when the read worked');
    }],
];

(async () => {
    for (const [name, fn] of asyncTests) {
        try { await fn(); console.log('ok   - ' + name); }
        catch (err) { failed++; console.log('FAIL - ' + name + '\n       ' + String(err.message).split('\n').join('\n       ')); }
    }
    console.log(failed ? '\n' + failed + ' failed' : '\nall passed');
    process.exit(failed ? 1 : 0);
})();
