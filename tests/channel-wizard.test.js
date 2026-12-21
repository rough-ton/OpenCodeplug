const assert = require('assert');
const { SETS } = require('../frontend/js/standard-channel-sets.js');
const w = require('../frontend/js/channel-wizard.js');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }
const set = id => SETS.find(s => s.id === id);

t('sets have the expected channel counts', () => {
    assert.deepStrictEqual(
        { frs: 22, gmrs: 30, murs: 5, pmr446: 16, weather: 7, 'ham-simplex': 12, 'bc-resource-roads': 49 },
        { frs: set('frs').channels.length, gmrs: set('gmrs').channels.length, murs: set('murs').channels.length,
          pmr446: set('pmr446').channels.length, weather: set('weather').channels.length, 'ham-simplex': set('ham-simplex').channels.length, 'bc-resource-roads': set('bc-resource-roads').channels.length });
});

t('FRS and GMRS share the same first 22 frequencies', () => {
    const f = set('frs').channels.map(c => c.rx), g = set('gmrs').channels.slice(0, 22).map(c => c.rx);
    assert.deepStrictEqual(f, g);
});

t('known anchor frequencies', () => {
    const rx = (id, name) => set(id).channels.find(c => c.name === name).rx;
    assert.strictEqual(rx('frs', 'FRS 1'), '462.56250');
    assert.strictEqual(rx('frs', 'FRS 15'), '462.55000');
    assert.strictEqual(rx('frs', 'FRS 22'), '462.72500');
    assert.strictEqual(rx('frs', 'FRS 8'), '467.56250');
    assert.strictEqual(rx('murs', 'MURS 1'), '151.82000');
    assert.strictEqual(rx('murs', 'MURS 5 Green'), '154.60000');
    assert.strictEqual(rx('pmr446', 'PMR 01'), '446.00625');
    assert.strictEqual(rx('pmr446', 'PMR 16'), '446.19375');
    assert.strictEqual(rx('weather', 'WX 1'), '162.40000');
    assert.strictEqual(rx('weather', 'WX 7'), '162.55000');
    assert.strictEqual(rx('marine', 'Marine 16'), '156.80000');
});

t('GMRS repeater channels transmit 5 MHz above their receive frequency', () => {
    const rpt = set('gmrs').channels.filter(c => /RPT$/.test(c.name));
    assert.strictEqual(rpt.length, 8);
    rpt.forEach(c => assert.strictEqual((parseFloat(c.tx) - parseFloat(c.rx)).toFixed(3), '5.000'));
});

t('every channel is valid: name length, 5 decimals, unique names', () => {
    SETS.forEach(s => {
        const names = {};
        s.channels.forEach(c => {
            assert(c.name.length <= 16, s.id + ' name too long: ' + c.name);
            assert(/^\d+\.\d{5}$/.test(c.rx), s.id + ' bad rx ' + c.rx);
            if (c.tx) assert(/^\d+\.\d{5}$/.test(c.tx), s.id + ' bad tx ' + c.tx);
            assert(!names[c.name], s.id + ' duplicate name ' + c.name);
            names[c.name] = true;
        });
    });
});

t('every frequency is inside the radio range (136-174 or 400-480 MHz)', () => {
    SETS.forEach(s => s.channels.forEach(c => [c.rx, c.tx].filter(Boolean).forEach(f => {
        const v = parseFloat(f);
        assert((v >= 136 && v <= 174) || (v >= 400 && v <= 480), s.id + ' ' + c.name + ' ' + f);
    })));
});

t('licence free sets keep transmit on, weather is receive only', () => {
    assert(w.buildChannels('frs').every(c => !c.ptt_prohibit));
    assert(w.buildChannels('pmr446').every(c => !c.ptt_prohibit));
    assert(w.buildChannels('weather').every(c => c.ptt_prohibit));
});

t('licensed sets are receive only until the user holds the licence', () => {
    assert(w.buildChannels('gmrs').every(c => c.ptt_prohibit));
    assert(w.buildChannels('gmrs', { licences: ['gmrs'] }).every(c => !c.ptt_prohibit));
    assert(w.buildChannels('marine', { licences: ['gmrs'] }).every(c => c.ptt_prohibit));
});

t('receive only repeater channels do not point tx away from rx', () => {
    w.buildChannels('gmrs').filter(c => /RPT$/.test(c.name)).forEach(c => assert.strictEqual(c.tx_frequency, c.rx_frequency));
    const live = w.buildChannels('gmrs', { licences: ['gmrs'] }).filter(c => /RPT$/.test(c.name));
    live.forEach(c => assert.notStrictEqual(c.tx_frequency, c.rx_frequency));
});

t('records carry mode, bandwidth and power', () => {
    const c = w.buildChannels('murs')[0];
    assert.strictEqual(c.channel_type, 'A-Analog');
    assert.strictEqual(c.bandwidth, '12.5K');
    assert.strictEqual(c.transmit_power, 'Low');
    assert.strictEqual(w.buildChannels('marine')[0].bandwidth, '25K');
});

t('amateur set is receive only without the amateur licence', () => {
    assert(w.buildChannels('ham-simplex').every(c => c.ptt_prohibit));
    assert(w.buildChannels('ham-simplex', { licences: ['amateur'] }).every(c => !c.ptt_prohibit));
    assert.strictEqual(set('ham-simplex').channels.find(c => c.name === 'US 2m Call').rx, '146.52000');
    assert.strictEqual(set('ham-simplex').channels.find(c => c.name === 'US 70cm Call').rx, '446.00000');
});

t('BC resource roads match ISED Appendix RR anchors', () => {
    const rx = n => set('bc-resource-roads').channels.find(c => c.name === n).rx;
    assert.strictEqual(rx('RR-1'), '150.08000');
    assert.strictEqual(rx('RR-35'), '151.67000');
    assert.strictEqual(rx('LD-1'), '151.70000');
    assert.strictEqual(rx('LD-6'), '150.48500');
    assert.strictEqual(rx('LD-14'), '165.96000');
    assert.strictEqual(set('bc-resource-roads').channels.filter(c => /^RR-/.test(c.name)).length, 35);
    assert.strictEqual(set('bc-resource-roads').channels.filter(c => /^LD-/.test(c.name)).length, 14);
});

t('BC resource roads are receive only without the Appendix RR licence', () => {
    assert(w.buildChannels('bc-resource-roads').every(c => c.ptt_prohibit));
    assert(w.buildChannels('bc-resource-roads', { licences: ['bc-rr'] }).every(c => !c.ptt_prohibit));
});

t('airport channels are receive only, named and inside the radio range', () => {
    const r = w.airportChannels([{ ident: 'CYYJ', type: 'MISC', frequency_mhz: 136.5 }, { ident: 'CYVR', type: 'OPS', frequency_mhz: 151.625 }]);
    assert.deepStrictEqual(r.map(c => [c.name, c.rx_frequency]), [['CYYJ MISC', '136.50000'], ['CYVR OPS', '151.62500']]);
    assert(r.every(c => c.ptt_prohibit && c.tx_frequency === c.rx_frequency));
    assert.throws(() => w.airportChannels([{ ident: 'X', type: 'ATIS', frequency_mhz: 127.15 }]), /outside the radio range/);
});

t('airport channel names fit in 16 characters', () => {
    assert(w.airportChannels([{ ident: 'ABCDEFGHIJ', type: 'GROUND-CONTROL', frequency_mhz: 140 }])[0].name.length <= 16);
});

t('distance formats in km and miles', () => {
    assert.strictEqual(w.formatDistance(16.09344, 'mi'), '10.0 mi');
    assert.strictEqual(w.formatDistance(12.34, 'km'), '12.3 km');
});

t('analog repeater: listen on output, transmit on input with the tone, when licensed', () => {
    const pick = { callsign: 'W7AAA', frequency_mhz: 146.96, input_mhz: 146.36, tone: '100.0', mode: 'analog' };
    const c = w.repeaterChannels([pick], { licences: ['amateur'] })[0];
    assert.deepStrictEqual([c.name, c.rx_frequency, c.tx_frequency, c.channel_type, c.ptt_prohibit],
        ['W7AAA', '146.96000', '146.36000', 'A-Analog', false]);
    assert.deepStrictEqual(c.analog.ctcss_dcs_encode, { mode: 'CTCSS', tone: '100.0', dcs: null });
});

t('repeater without the amateur licence is receive only on the output frequency', () => {
    const c = w.repeaterChannels([{ callsign: 'W7AAA', frequency_mhz: 146.96, input_mhz: 146.36, tone: '', mode: 'analog' }])[0];
    assert.strictEqual(c.ptt_prohibit, true);
    assert.strictEqual(c.tx_frequency, c.rx_frequency);
    assert.strictEqual(c.analog.ctcss_dcs_encode.mode, 'Off');
});

t('unknown or odd tone is dropped, not written', () => {
    const c = w.repeaterChannels([{ callsign: 'X', frequency_mhz: 146.96, input_mhz: 146.36, tone: '99.9', mode: 'analog' }])[0];
    assert.strictEqual(c.analog.ctcss_dcs_encode.mode, 'Off');
});

t('DMR repeater is digital with its colour code on slot 1', () => {
    const c = w.repeaterChannels([{ callsign: 'W7BBB', frequency_mhz: 444.1, input_mhz: 449.1, color_code: 3, mode: 'DMR' }], { licences: ['amateur'] })[0];
    assert.strictEqual(c.channel_type, 'D-Digital');
    assert.deepStrictEqual([c.digital.rx_color_code, c.digital.tx_color_code, c.digital.slot], [3, 3, 1]);
    assert.strictEqual(c.tx_frequency, '449.10000');
    assert.strictEqual(w.repeaterChannels([{ callsign: 'W7BBB', frequency_mhz: 444.1, input_mhz: 449.1, mode: 'DMR' }])[0].digital.rx_color_code, 1);
});

t('repeater outside the radio range throws', () => {
    assert.throws(() => w.repeaterChannels([{ callsign: 'HF', frequency_mhz: 29.6, input_mhz: 29.5, mode: 'analog' }]), /outside the radio range/);
});

t('unknown set throws', () => assert.throws(() => w.buildChannels('nope'), /Unknown channel set/));

t('merge appends after existing channels and leaves them untouched', () => {
    const existing = [{ number: 1, name: 'A', rx_frequency: '1.00000', tx_frequency: '1.00000', channel_type: 'A-Analog', bandwidth: '25K' }];
    const before = JSON.stringify(existing);
    const r = w.mergeChannels(existing, w.buildChannels('murs'));
    assert.strictEqual(JSON.stringify(existing), before);
    assert.strictEqual(r.added, 5);
    assert.deepStrictEqual(r.channels.map(c => c.number), [1, 2, 3, 4, 5, 6]);
    assert.strictEqual(r.channels[0], existing[0]);
});

t('merge skips channels already in the codeplug', () => {
    const first = w.mergeChannels([], w.buildChannels('murs'));
    const again = w.mergeChannels(first.channels, w.buildChannels('murs'));
    assert.strictEqual(again.added, 0);
    assert.strictEqual(again.duplicates, 5);
    assert.strictEqual(again.channels.length, 5);
});

t('merge respects the channel limit', () => {
    const r = w.mergeChannels([], w.buildChannels('frs'), 10);
    assert.strictEqual(r.channels.length, 10);
    assert.strictEqual(r.added, 10);
    assert.strictEqual(r.overLimit, 12);
});

t('merge from a full codeplug adds nothing', () => {
    const full = Array.from({ length: 4000 }, (_, i) => ({ number: i + 1, name: 'x', rx_frequency: 'a' + i, tx_frequency: 'a' + i, channel_type: 'A-Analog' }));
    const r = w.mergeChannels(full, w.buildChannels('frs'));
    assert.strictEqual(r.added, 0);
    assert.strictEqual(r.overLimit, 22);
});

console.log(n + ' passed');
