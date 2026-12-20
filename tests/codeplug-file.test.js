#!/usr/bin/env node
/**
 * Checks for frontend/js/codeplug-file.js. No dependencies:
 *
 *     node tests/codeplug-file.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CF = require('../frontend/js/codeplug-file.js');

const sample = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-codeplug.json'), 'utf8'));

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok - ' + name); }

test('serialize wraps the codeplug with format name and version', () => {
    const doc = JSON.parse(CF.serialize(sample(), { savedAt: '2026-12-20T00:00:00Z' }));
    assert.strictEqual(doc.format, 'opencodeplug');
    assert.strictEqual(doc.version, CF.FORMAT_VERSION);
    assert.strictEqual(doc.savedAt, '2026-12-20T00:00:00Z');
    assert.deepStrictEqual(doc.codeplug, sample());
});

test('edit, save and reload round trip keeps the edit', () => {
    const cp = sample();
    cp.common_settings.channels[0].name = 'Edited';
    cp.common_settings.channels[0].rx_frequency = '145.50000';
    const back = CF.parse(CF.serialize(cp)).codeplug;
    assert.strictEqual(back.common_settings.channels[0].name, 'Edited');
    assert.strictEqual(back.common_settings.channels[0].rx_frequency, '145.50000');
    assert.deepStrictEqual(back, cp);
});

test('parse accepts a plain codeplug saved by older versions', () => {
    const res = CF.parse(JSON.stringify(sample()));
    assert.strictEqual(res.version, 0);
    assert.deepStrictEqual(res.codeplug, sample());
});

test('parse rejects bad JSON, wrong format and newer versions', () => {
    assert.throws(() => CF.parse('{nope'), /not valid JSON/);
    assert.throws(() => CF.parse('[]'), /not an OpenCodeplug file/);
    assert.throws(() => CF.parse(JSON.stringify({ format: 'other', version: 1, codeplug: {} })), /not an OpenCodeplug file/);
    assert.throws(() => CF.parse(JSON.stringify({ format: 'opencodeplug', version: CF.FORMAT_VERSION + 1, codeplug: {} })), /newer version/);
    assert.throws(() => CF.parse(JSON.stringify({ format: 'opencodeplug', version: 1 })), /no codeplug/);
});

test('suggestFilename is safe and uses the model', () => {
    assert.strictEqual(CF.suggestFilename(sample(), '2026-12-20'),
        'AT-D878UVII_PLUS_(sample)_2026-12-20.opencodeplug.json');
    assert.strictEqual(CF.suggestFilename({}, '2026-12-20'), 'codeplug_2026-12-20.opencodeplug.json');
});

test('validateChannelField accepts good values', () => {
    assert.strictEqual(CF.validateChannelField('name', 'Local RPT'), null);
    assert.strictEqual(CF.validateChannelField('rx_frequency', '146.52000'), null);
    assert.strictEqual(CF.validateChannelField('tx_frequency', '446.00625'), null);
    assert.strictEqual(CF.validateChannelField('transmit_power', 'Turbo'), null);
});

test('validateChannelField rejects bad values', () => {
    assert.match(CF.validateChannelField('name', 'A'.repeat(17)), /16/);
    assert.match(CF.validateChannelField('rx_frequency', 'abc'), /MHz/);
    assert.match(CF.validateChannelField('rx_frequency', '10.00000'), /range/);
    assert.match(CF.validateChannelField('tx_frequency', ''), /required/);
    assert.match(CF.validateChannelField('transmit_power', 'Huge'), /one of/);
    assert.match(CF.validateChannelField('bogus', 'x'), /unknown field/);
});

test('dirty tracker follows edits and saves', () => {
    const cp = sample();
    const t = CF.createDirtyTracker(cp);
    assert.strictEqual(t.isDirty(cp), false);
    cp.common_settings.channels[0].name = 'Changed';
    assert.strictEqual(t.isDirty(cp), true);
    t.markSaved(cp);
    assert.strictEqual(t.isDirty(cp), false);
    cp.common_settings.channels[0].name = 'Calling 446.000 ';
    assert.strictEqual(t.isDirty(cp), true);
});

test('dirty tracker is clean again when an edit is undone', () => {
    const cp = sample();
    const t = CF.createDirtyTracker(cp);
    cp.common_settings.channels[0].name = 'X';
    cp.common_settings.channels[0].name = 'Calling 446.000 ';
    assert.strictEqual(t.isDirty(cp), false);
});

console.log(passed + ' passed');
