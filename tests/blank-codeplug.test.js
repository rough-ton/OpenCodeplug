const assert = require('assert');
const cf = require('../frontend/js/codeplug-file.js');
const { VIEW_SCHEMAS } = require('../frontend/js/view-schemas.js');
const bc = require('../frontend/js/blank-codeplug.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }

const cp = bc.createBlankCodeplug({ now: '2026-01-01T00:00:00.000Z' });

t('has the same top-level groups as a radio read', () => {
    assert.deepStrictEqual(Object.keys(cp).sort(), ['analog', 'common_settings', 'digital', 'metadata', 'other']);
    assert.strictEqual(cp.metadata.radio_model, 'AT-D878UV');
    assert.strictEqual(cp.metadata.created, '2026-01-01T00:00:00.000Z');
    assert.strictEqual(cp.common_settings.device_information.model, 'AT-D878UV');
});

t('has no channels or other records', () => {
    assert.deepStrictEqual(cp.common_settings.channels, []);
    assert.deepStrictEqual(cp.digital.contact_id_table, []);
    assert.deepStrictEqual(cp.common_settings.zones, []);
});

t('every schema section exists with the right shape', () => {
    Object.keys(VIEW_SCHEMAS).forEach(view => {
        VIEW_SCHEMAS[view].sections.forEach(sec => {
            const v = cf.getPath(cp, sec.path);
            if (sec.shape === 'array') assert(Array.isArray(v), view + ': ' + sec.path + ' is not an array');
            else assert(v && typeof v === 'object' && !Array.isArray(v), view + ': ' + sec.path + ' is not an object');
        });
    });
});

t('every setting default passes its own field check', () => {
    Object.keys(VIEW_SCHEMAS).forEach(view => {
        VIEW_SCHEMAS[view].sections.filter(s => s.shape === 'object').forEach(sec => {
            const obj = cf.getPath(cp, sec.path);
            sec.fields.filter(f => !f.readOnly).forEach(def => {
                assert(def.path in obj, view + ': missing ' + sec.path + '.' + def.path);
                const raw = Array.isArray(obj[def.path]) ? obj[def.path].join(',') : obj[def.path];
                const r = cf.parseField(def, raw == null ? '' : raw);
                assert(r.ok, view + ': ' + sec.path + '.' + def.path + ' default fails: ' + r.error);
            });
        });
    });
});

t('survives save and open', () => {
    const back = cf.parse(cf.serialize(cp)).codeplug;
    assert.deepStrictEqual(back, cp);
});

t('suggests a file name from the model', () => {
    assert.strictEqual(cf.suggestFilename(cp, '2026-01-01'), 'AT-D878UV_2026-01-01.opencodeplug.json');
});

t('each call returns an independent object', () => {
    const a = bc.createBlankCodeplug();
    a.common_settings.zones.push({});
    assert.strictEqual(bc.createBlankCodeplug().common_settings.zones.length, 0);
});

t('model option is used', () => {
    const x = bc.createBlankCodeplug({ model: 'AT-D578UV' });
    assert.strictEqual(x.metadata.radio_model, 'AT-D578UV');
    assert.strictEqual(x.common_settings.device_information.model, 'AT-D578UV');
});

console.log(n + ' passed');
