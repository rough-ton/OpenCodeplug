#!/usr/bin/env node
/**
 * Checks for the compression helpers in frontend/js/codeplug-storage.js.
 * No dependencies:
 *
 *     node tests/codeplug-storage.test.js
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const win = {};
vm.runInNewContext(
    fs.readFileSync(__dirname + '/../frontend/js/codeplug-storage.js', 'utf8') +
    '\nwindow.CodeplugStorage = CodeplugStorage;',
    {
        window: win, console: { log() {}, error() {}, warn() {} },
        CompressionStream, DecompressionStream, TextEncoder, TextDecoder, Uint8Array, JSON, Math
    });
const store = new win.CodeplugStorage();

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('ok - ' + name); }

(async () => {
    await test('compress then decompress returns the original object', async () => {
        const data = { metadata: { model: 'D878UV' }, digital: { channels: [{ name: 'Ch 1', rx: '146.520' }] } };
        const packed = await store.compressData(data);
        assert(packed instanceof Uint8Array);
        const out = await store.decompressData(packed);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), data);
    });

    await test('decompress passes through data that was never compressed', async () => {
        const obj = { a: 1 };
        assert.strictEqual(await store.decompressData(obj), obj);
    });

    await test('decompress of corrupt bytes throws instead of returning raw bytes', async () => {
        await assert.rejects(
            () => store.decompressData(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])),
            /could not be decompressed/);
    });

    await test('formatBytes', () => {
        assert.strictEqual(store.formatBytes(0), '0 Bytes');
        assert.strictEqual(store.formatBytes(1536), '1.5 KB');
    });

    console.log(passed + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
