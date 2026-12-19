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
    setTimeout, clearTimeout, TextDecoder, Uint8Array,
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
    const g = parseGeneral(fiveToneBlock(upstreamDump));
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

async function readWith(readRegion) {
    sandbox.window.stateManager = { setActiveCodeplug: async () => {} };
    const p = vm.runInContext('new AnyToneProtocol()', sandbox);
    p.connected = true;
    p.radioInfo = { model: 'AT-D878UV', firmware: 'V100' };
    p._readRegion = readRegion;
    return plain(await p.readCodeplug());
}
const blank = async (addr, size) => new Uint8Array(size);

const asyncTests = [
    ['readCodeplug: reads the ARC4 key area and bitmap, and 0x80 bytes of 5-Tone settings', async () => {
        const seen = [];
        await readWith(async (addr, size) => { seen.push([addr, size]); return blank(addr, size); });
        const has = (addr, size) => seen.some(([a, s]) => a === addr && s === size);
        assert.ok(has(0x025c0c00, 255 * 16), 'ARC4 keys');
        assert.ok(has(0x025c1c00, 32), 'ARC4 bitmap');
        assert.ok(has(0x024c1000, 0x80), '5-Tone settings');
        assert.ok(!seen.some(([a]) => a === 0x024c1500), 'no read at the old ARC4 address');
        assert.ok(!seen.some(([a]) => a === 0x024c1020), 'no read at the old 5-Tone address');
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
