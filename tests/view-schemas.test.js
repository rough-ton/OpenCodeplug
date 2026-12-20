const assert = require('assert');
const cf = require('../frontend/js/codeplug-file.js');
const { VIEW_SCHEMAS } = require('../frontend/js/view-schemas.js');
const ed = require('../frontend/js/view-editor.js');
const fs = require('fs');
const path = require('path');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }

const KINDS = ['text', 'freq', 'int', 'intnull', 'intor', 'intlist', 'csv', 'select', 'bool'];

t('every schema has a view file and valid sections', () => {
    const files = [];
    ['analog', 'common-settings', 'digital'].forEach(d => {
        fs.readdirSync(path.join(__dirname, '../frontend/views', d)).forEach(f => files.push(f.replace('.html', '')));
    });
    Object.keys(VIEW_SCHEMAS).forEach(name => {
        assert(files.includes(name), 'no view file for ' + name);
        const s = VIEW_SCHEMAS[name];
        assert(s.sections.length > 0, name);
        s.sections.forEach(sec => {
            assert(['array', 'object'].includes(sec.shape), name + ' shape');
            assert(/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(sec.path), name + ' path ' + sec.path);
            const seen = new Set();
            sec.fields.forEach(f => {
                assert(KINDS.includes(f.kind), name + '.' + f.path + ' kind ' + f.kind);
                assert(!seen.has(f.path), name + ' duplicate ' + f.path);
                seen.add(f.path);
                assert(f.path !== 'number', name + ' must not edit record number');
                if (f.kind === 'select') assert(f.options && f.options.length, name + '.' + f.path + ' options');
                if (['int', 'intnull', 'intor', 'intlist'].includes(f.kind)) assert(f.min <= f.max, name + '.' + f.path + ' range');
            });
        });
    });
});

t('selects accept each of their own options', () => {
    Object.values(VIEW_SCHEMAS).forEach(s => s.sections.forEach(sec => sec.fields.forEach(f => {
        if (f.kind !== 'select') return;
        f.options.forEach(o => assert(cf.parseField(f, String(o)).ok, f.path + ' ' + o));
    })));
});

t('parseField round trips', () => {
    const roam = VIEW_SCHEMAS['roaming-zone'].sections[0].fields[1];
    assert.deepStrictEqual(cf.parseField(roam, '1, 2,3').value, [1, 2, 3]);
    assert(!cf.parseField(roam, '1,x').ok);
    const dtmf = VIEW_SCHEMAS['analog-contacts'].sections[0].fields[0];
    assert(cf.parseField(dtmf, '12AB*#').ok);
    assert(!cf.parseField(dtmf, '12E').ok);
    const ar = VIEW_SCHEMAS['aprs'].sections[0].fields.find(f => f.path === 'other_options');
    assert.deepStrictEqual(cf.parseField(ar, 'Position, Object').value, ['Position', 'Object']);
    assert(!cf.parseField(ar, 'Bogus').ok);
});

t('editor helpers', () => {
    assert.strictEqual(ed.fieldText({ kind: 'intlist' }, [1, 2]), '1, 2');
    assert.strictEqual(ed.fieldText({ kind: 'text' }, null), '');
    const rec = {};
    const def = VIEW_SCHEMAS['local-info'].sections[0].fields.find(f => f.path === 'band_frequency');
    ed.applyValue(def, rec, def.options[2]);
    assert.strictEqual(rec.band_frequency_index, 2);
    assert.strictEqual(ed.recordsOf({ shape: 'array' }, [1]).length, 1);
    assert.strictEqual(ed.recordsOf({ shape: 'object' }, { a: 1 }).length, 1);
});

console.log(n + ' passed');
