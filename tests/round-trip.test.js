/* Edit, save and reload round trips: edits go through the same helpers the views use. */
const assert = require('assert');
const cf = require('../frontend/js/codeplug-file.js');
const rf = require('../frontend/js/reference-fixer.js');
const { VIEW_SCHEMAS } = require('../frontend/js/view-schemas.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }
const clone = v => JSON.parse(JSON.stringify(v));

function sample() {
    const channels = [1, 2, 3, 4].map(i => ({
        number: i, name: 'CH ' + i, channel_type: i % 2 ? 'A-Analog' : 'D-Digital',
        rx_frequency: '14' + i + '.00000', tx_frequency: '14' + i + '.00000', transmit_power: 'High',
        scan_list: 1, analog: { ctcss_dcs_decode: { mode: 'Off' }, ctcss_dcs_encode: { mode: 'CTCSS', tone: '88.5' } },
        digital: { contact: i % 3 + 1, receive_group_list: 1, radio_id: 1 }
    }));
    return {
        metadata: { radio_model: 'AT-D878UV', firmware: 'V1.00' },
        common_settings: {
            channels,
            zones: [{ number: 1, name: 'Home', channels: [1, 2, 3] }, { number: 2, name: 'Work', channels: [4] }],
            scan_lists: [{ number: 1, name: 'All', channels: [1, 2, 3, 4], priority_ch1: 4, priority_ch2: null }],
            optional_settings: { key_tone: 'Ring', tot: 'Off' },
            local_information: { band_frequency: 'Rx:400-480/136-174 Tx:400-480/136-174', serial_number: null }
        },
        digital: {
            contacts: [1, 2, 3].map(i => ({ number: i, name: 'Contact ' + i, dmr_id: '31' + i, call_type: 'Group Call', call_alert: 'None' })),
            rx_group_list: [{ number: 1, name: 'Local', members: [1, 2, 3] }],
            radio_id_list: [{ number: 1, dmr_id: '3100001', name: 'Me' }]
        },
        analog: {}, other: {}
    };
}

function saveAndReload(cp) {
    return cf.parse(cf.serialize(cp, { savedAt: '2026-01-01T00:00:00.000Z' })).codeplug;
}

t('a channel edit survives save and reload', () => {
    const cp = sample();
    const draft = clone(cp.common_settings.channels[1]);
    const r = cf.parseField(cf.fieldByPath('name'), 'Repeater 2');
    assert(r.ok);
    cf.setPath(draft, 'name', r.value);
    cf.applyDraft(cp.common_settings.channels[1], draft);
    const back = saveAndReload(cp);
    assert.strictEqual(back.common_settings.channels[1].name, 'Repeater 2');
    assert.deepStrictEqual(back, cp);
});

t('a view edit (settings and a list) survives save and reload', () => {
    const cp = sample();
    const sec = VIEW_SCHEMAS['optional-settings'].sections.find(x => x.fields.some(f => f.path === 'tot'));
    const def = sec.fields.find(f => f.path === 'tot');
    const parsed = cf.parseField(def, '60s');
    assert(parsed.ok);
    const draft = clone(cf.getPath(cp, sec.path));
    draft.tot = parsed.value;
    cf.setPath(cp, sec.path, draft);
    const zsec = VIEW_SCHEMAS['zone'].sections[0];
    const zones = clone(cf.getPath(cp, zsec.path));
    zones[0].channels = cf.parseField(zsec.fields[1], '1, 4').value;
    cf.setPath(cp, zsec.path, zones);
    const back = saveAndReload(cp);
    assert.strictEqual(back.common_settings.optional_settings.tot, '60s');
    assert.deepStrictEqual(back.common_settings.zones[0].channels, [1, 4]);
    assert.deepStrictEqual(back, cp);
});

t('move and delete rows, fix references, then save and reload', () => {
    const cp = sample();
    const before = clone(cp);
    /* contacts: move 1 to the end, delete old 2 */
    const rows = cp.digital.contacts;
    const olds = rows.map(r => r.number);
    const first = rows.shift(); rows.push(first);
    const o1 = olds.shift(); olds.push(o1);
    const at = olds.indexOf(2);
    rows.splice(at, 1); olds.splice(at, 1);
    rows.forEach((r, i) => { r.number = i + 1; });
    const map = rf.orderMap(olds);
    assert(rf.changes(map, 3));
    rf.fix(cp, 'digital.contacts', map, 3);
    const back = saveAndReload(cp);
    assert.deepStrictEqual(back.digital.contacts.map(c => c.name), ['Contact 3', 'Contact 1']);
    assert.deepStrictEqual(back.digital.rx_group_list[0].members, [2, 1]);
    back.common_settings.channels.forEach((c, i) => {
        const was = before.common_settings.channels[i].digital.contact;
        const want = was === 1 ? 2 : was === 3 ? 1 : null;
        assert.strictEqual(c.digital.contact, want, 'channel ' + c.number);
    });
    assert.deepStrictEqual(back.common_settings.zones, before.common_settings.zones, 'untouched lists unchanged');
});

t('deleting a channel repairs zones and scan lists', () => {
    const cp = sample();
    const list = cp.common_settings.channels;
    const olds = list.map(c => c.number);
    list.splice(1, 1); olds.splice(1, 1);
    list.forEach((c, i) => { c.number = i + 1; });
    rf.fix(cp, 'common_settings.channels', rf.orderMap(olds), 4);
    const back = saveAndReload(cp);
    assert.deepStrictEqual(back.common_settings.zones.map(z => z.channels), [[1, 2], [3]]);
    assert.deepStrictEqual(back.common_settings.scan_lists[0].channels, [1, 2, 3]);
    assert.strictEqual(back.common_settings.scan_lists[0].priority_ch1, 3);
});

t('unsaved tracking follows edit, save and reload', () => {
    const cp = sample();
    const tracker = cf.createDirtyTracker(cp);
    assert(!tracker.isDirty(cp));
    cp.common_settings.zones[0].name = 'Base';
    assert(tracker.isDirty(cp));
    const text = cf.serialize(cp);
    tracker.markSaved(cp);
    assert(!tracker.isDirty(cp));
    assert(!cf.createDirtyTracker(cf.parse(text).codeplug).isDirty(cp), 'reloaded file matches');
});

t('a plain codeplug file loads, edits and saves as version 1', () => {
    const cp = sample();
    const loaded = cf.parse(JSON.stringify(cp));
    assert.strictEqual(loaded.version, 0);
    loaded.codeplug.common_settings.zones[1].name = 'Office';
    const saved = JSON.parse(cf.serialize(loaded.codeplug));
    assert.strictEqual(saved.version, cf.FORMAT_VERSION);
    assert.strictEqual(cf.parse(JSON.stringify(saved)).codeplug.common_settings.zones[1].name, 'Office');
});

t('saving without edits changes nothing', () => {
    const cp = sample();
    const once = cf.serialize(cp, { savedAt: 'x' });
    const twice = cf.serialize(cf.parse(once).codeplug, { savedAt: 'x' });
    assert.strictEqual(once, twice);
});

console.log(n + ' passed');
