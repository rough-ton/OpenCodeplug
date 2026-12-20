const assert = require('assert');
const rf = require('../frontend/js/reference-fixer.js');
const cf = require('../frontend/js/codeplug-file.js');
let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }
const mk = () => ({
    common_settings: {
        channels: [{ number: 1, digital: { contact: 3 } }, { number: 2, digital: { contact: 1 } }, { number: 3, digital: null }, { number: 4, digital: { contact: 2 } }],
        optional_settings: { zone_a: 2 },
        zones: [{}, {}, {}]
    },
    digital: { rx_group_list: [{ number: 1, members: [1, 2, 3] }] }
});

t('changes detects moves and deletes only', () => {
    assert(!rf.changes({ 1: 1, 2: 2 }));
    assert(rf.changes({ 1: 2, 2: 1 }));
    assert(rf.changes({ 2: 1 }));
    assert(rf.changes({ 1: 1, 2: 2 }, 3), 'last row deleted');
    assert(!rf.changes({ 1: 1, 2: 2 }, 2));
});

t('move remaps single and list references', () => {
    const cp = mk();
    const r = rf.fix(cp, 'digital.contacts', { 1: 3, 2: 1, 3: 2 }, 3);
    assert.deepStrictEqual(cp.common_settings.channels.map(c => c.digital && c.digital.contact), [2, 3, null, 1]);
    assert.deepStrictEqual(cp.digital.rx_group_list[0].members, [3, 1, 2]);
    assert.strictEqual(r.remapped, 6);
    assert.strictEqual(r.cleared, 0);
});

t('delete clears single refs and drops list entries', () => {
    const cp = mk();
    const r = rf.fix(cp, 'digital.contacts', { 1: 1, 3: 2 }, 3);
    assert.deepStrictEqual(cp.common_settings.channels.map(c => c.digital && c.digital.contact), [2, 1, null, null]);
    assert.deepStrictEqual(cp.digital.rx_group_list[0].members, [1, 2]);
    assert.strictEqual(r.cleared, 2);
});

t('fixes the single settings reference to zones', () => {
    const cp = mk();
    rf.fix(cp, 'common_settings.zones', { 1: 2, 2: 1, 3: 3 }, 3);
    assert.strictEqual(cp.common_settings.optional_settings.zone_a, 1);
});

t('unknown target and missing holders are safe', () => {
    assert.deepStrictEqual(rf.fix({}, 'digital.contacts', { 1: 2 }, 1), { remapped: 0, cleared: 0 });
    assert.deepStrictEqual(rf.fix(mk(), 'nope', { 1: 2 }, 1), { remapped: 0, cleared: 0 });
});

t('reference fields exist in the channel schema', () => {
    rf.REFERENCES['digital.contacts'].concat(rf.REFERENCES['common_settings.scan_lists'], rf.REFERENCES['digital.radio_id_list'])
        .filter(r => r.path === 'common_settings.channels')
        .forEach(r => assert(cf.fieldByPath(r.field), r.field));
});
t('orderMap and channel references', () => {
    assert.deepStrictEqual(rf.orderMap([2, 1, null, 3]), { 2: 1, 1: 2, 3: 4 });
    const cp = {
        common_settings: {
            zones: [{ channels: [1, 2, 3] }],
            scan_lists: [{ channels: [3], priority_ch1: 2, priority_ch2: null }],
            alarm_settings: { analog: { emergency_channel: 1 }, digital: { emergency_channel: null } },
            aprs: { digital: { report_channels: [1, 'Current', 2] } }
        }
    };
    const r = rf.fix(cp, 'common_settings.channels', rf.orderMap([2, 3]), 3);
    assert.deepStrictEqual(cp.common_settings.zones[0].channels, [1, 2]);
    assert.deepStrictEqual(cp.common_settings.scan_lists[0].channels, [2]);
    assert.strictEqual(cp.common_settings.scan_lists[0].priority_ch1, 1);
    assert.strictEqual(cp.common_settings.alarm_settings.analog.emergency_channel, null);
    assert.deepStrictEqual(cp.common_settings.aprs.digital.report_channels, ['Current', 1]);
    assert.strictEqual(r.cleared, 3);
});
console.log(n + ' passed');
