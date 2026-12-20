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

const byPath = (p) => CF.CHANNEL_FIELDS.find((f) => f.path === p);

test('every schema field has a unique path, a label and a group', () => {
    const seen = new Set();
    for (const f of CF.CHANNEL_FIELDS) {
        assert.ok(f.path && f.label && f.group && f.kind, JSON.stringify(f));
        assert.ok(!seen.has(f.path), 'duplicate ' + f.path);
        seen.add(f.path);
    }
    assert.ok(!seen.has('number'), 'channel number must not be editable');
});

test('getPath and setPath handle nested paths', () => {
    const o = { a: { b: 1 } };
    assert.strictEqual(CF.getPath(o, 'a.b'), 1);
    assert.strictEqual(CF.getPath(o, 'a.c.d'), undefined);
    CF.setPath(o, 'x.y.z', 5);
    assert.strictEqual(o.x.y.z, 5);
});

test('parseField covers each kind', () => {
    assert.deepStrictEqual(CF.parseField(byPath('rx_frequency'), '146.5'), { ok: true, value: '146.50000' });
    assert.strictEqual(CF.parseField(byPath('rx_frequency'), 'x').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('correct_frequency'), '-30'), { ok: true, value: -30 });
    assert.strictEqual(CF.parseField(byPath('correct_frequency'), '35').ok, false);
    assert.strictEqual(CF.parseField(byPath('correct_frequency'), '5000').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('scan_list'), ''), { ok: true, value: null });
    assert.deepStrictEqual(CF.parseField(byPath('scan_list'), '3'), { ok: true, value: 3 });
    assert.strictEqual(CF.parseField(byPath('scan_list'), '0').ok, false);
    assert.strictEqual(CF.parseField(byPath('scan_list'), '1.5').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('digital.slot'), '2'), { ok: true, value: 2 });
    assert.strictEqual(CF.parseField(byPath('digital.slot'), '3').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('bandwidth'), '25K'), { ok: true, value: '25K' });
    assert.strictEqual(CF.parseField(byPath('bandwidth'), '7K').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('talk_around'), true), { ok: true, value: true });
    assert.strictEqual(CF.parseField(byPath('digital.rx_color_code'), '16').ok, false);
    assert.deepStrictEqual(CF.parseField(byPath('digital.rx_color_code'), '15'), { ok: true, value: 15 });
});

test('tone helpers read, validate and write CTCSS and DCS', () => {
    assert.strictEqual(CF.toneText({ mode: 'CTCSS', tone: '88.5', dcs: null }), '88.5');
    assert.strictEqual(CF.toneText({ mode: 'DCS', tone: 'DCS', dcs: 'D023N' }), 'D023N');
    assert.strictEqual(CF.toneText({ mode: 'Off', tone: 'None' }), '');
    assert.strictEqual(CF.validateTone('Off', ''), null);
    assert.strictEqual(CF.validateTone('CTCSS', '88.5'), null);
    assert.match(CF.validateTone('CTCSS', 'abc'), /CTCSS/);
    assert.match(CF.validateTone('CTCSS', '5'), /CTCSS/);
    assert.strictEqual(CF.validateTone('DCS', 'D023N'), null);
    assert.match(CF.validateTone('DCS', 'D089N'), /DCS/);
    const t = { mode: 'Off', tone: 'None', dcs: null };
    CF.applyTone(t, 'CTCSS', '100');
    assert.deepStrictEqual(t, { mode: 'CTCSS', tone: '100.0', dcs: null });
    CF.applyTone(t, 'DCS', 'D023N');
    assert.deepStrictEqual(t, { mode: 'DCS', tone: 'DCS', dcs: 'D023N' });
    CF.applyTone(t, 'Off', '');
    assert.deepStrictEqual(t, { mode: 'Off', tone: 'None', dcs: null });
});

test('editing a draft copy and applying it round trips through a file', () => {
    const cp = sample();
    const ch = cp.common_settings.channels[0];
    const draft = JSON.parse(JSON.stringify(ch));
    CF.setPath(draft, 'digital.rx_color_code', 3);
    CF.setPath(draft, 'analog.ctcss_dcs_encode', { mode: 'CTCSS', tone: '88.5', dcs: null });
    CF.applyDraft(ch, draft);
    const back = CF.parse(CF.serialize(cp)).codeplug.common_settings.channels[0];
    assert.strictEqual(back.digital.rx_color_code, 3);
    assert.strictEqual(back.analog.ctcss_dcs_encode.tone, '88.5');
    assert.strictEqual(back.number, 1);
});

console.log(passed + ' passed');

(function () {
    const assert = require('assert');
    const cf = require('../frontend/js/codeplug-file.js');
    assert.throws(() => cf.parse(JSON.stringify({ common_settings: [] })), /invalid "common_settings"/);
    assert.throws(() => cf.parse(JSON.stringify({ format: 'opencodeplug', version: 1, codeplug: { digital: 5 } })), /invalid "digital"/);
    assert.strictEqual(cf.parse(JSON.stringify({ metadata: {} })).version, 0);
    console.log('ok - parse rejects sections that are not objects');
})();
