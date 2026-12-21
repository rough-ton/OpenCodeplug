/**
 * Standard channel sets for the channel wizard.
 * Plain data, easy to review and update. Frequencies are MHz as strings with 5 decimals.
 * A channel has name, rx and optional tx (default: same as rx), plus optional bandwidth, power, rxOnly.
 * Set fields:
 *   region      country or region the set is for
 *   tx          'free' transmit needs no licence, 'licence' needs the licence in `licence`, 'rx' receive only
 *   licence     licence key the user must hold to transmit (see channel-wizard.js LICENCES)
 *   certified   true when the rules require type-accepted equipment, which this radio is not
 *   bandwidth   '12.5K' or '25K' for the whole set unless a channel overrides it
 *   power       transmit power for the whole set unless a channel overrides it
 * Not included yet, until the frequencies are checked against an official source: the BC, AB and SK
 * forestry resource road channels.
 */
(function (root) {
    'use strict';

    function seq(prefix, start, step, count, first, pad) {
        var out = [];
        for (var i = 0; i < count; i++) {
            out.push({ name: prefix + String(first + i).padStart(pad || 2, '0'), rx: (start + step * i).toFixed(5) });
        }
        return out;
    }

    var FRS_GMRS_462 = [462.5625, 462.5875, 462.6125, 462.6375, 462.6625, 462.6875, 462.7125];
    var FRS_GMRS_467 = [467.5625, 467.5875, 467.6125, 467.6375, 467.6625, 467.6875, 467.7125];
    var GMRS_462_MAIN = [462.5500, 462.5750, 462.6000, 462.6250, 462.6500, 462.6750, 462.7000, 462.7250];

    function fmt(v) { return v.toFixed(5); }

    var frs = [];
    FRS_GMRS_462.forEach(function (f, i) { frs.push({ name: 'FRS ' + (i + 1), rx: fmt(f) }); });
    FRS_GMRS_467.forEach(function (f, i) { frs.push({ name: 'FRS ' + (i + 8), rx: fmt(f), power: 'Low' }); });
    GMRS_462_MAIN.forEach(function (f, i) { frs.push({ name: 'FRS ' + (i + 15), rx: fmt(f) }); });

    var gmrs = [];
    FRS_GMRS_462.forEach(function (f, i) { gmrs.push({ name: 'GMRS ' + (i + 1), rx: fmt(f) }); });
    FRS_GMRS_467.forEach(function (f, i) { gmrs.push({ name: 'GMRS ' + (i + 8), rx: fmt(f), power: 'Low' }); });
    GMRS_462_MAIN.forEach(function (f, i) { gmrs.push({ name: 'GMRS ' + (i + 15), rx: fmt(f) }); });
    GMRS_462_MAIN.forEach(function (f, i) {
        gmrs.push({ name: 'GMRS ' + (i + 15) + ' RPT', rx: fmt(f), tx: fmt(f + 5) });
    });

    var marine = [
        ['06', '156.30000'], ['07A', '156.35000'], ['08', '156.40000'], ['09', '156.45000'], ['10', '156.50000'],
        ['11', '156.55000'], ['12', '156.60000'], ['13', '156.65000'], ['14', '156.70000'], ['16', '156.80000'],
        ['17', '156.85000'], ['22A', '157.10000'], ['65A', '156.27500'], ['66A', '156.32500'], ['67', '156.37500'],
        ['68', '156.42500'], ['69', '156.47500'], ['71', '156.57500'], ['72', '156.62500'], ['73', '156.67500'],
        ['74', '156.72500'], ['77', '156.87500'], ['78A', '156.92500']
    ].map(function (c) { return { name: 'Marine ' + c[0], rx: c[1] }; });

    var SETS = [
        { id: 'frs', label: 'FRS', region: 'US', tx: 'free', certified: true, bandwidth: '12.5K', power: 'Low',
          notes: 'Licence free in the US, but only with FRS certified equipment. Channels 8 to 14 are limited to 0.5 W.',
          channels: frs },
        { id: 'gmrs', label: 'GMRS', region: 'US', tx: 'licence', licence: 'gmrs', certified: true, bandwidth: '12.5K', power: 'Low',
          notes: 'Needs a GMRS licence and GMRS certified equipment. Repeater channels listen on 462 MHz and transmit 5 MHz higher.',
          channels: gmrs },
        { id: 'murs', label: 'MURS', region: 'US', tx: 'free', certified: true, bandwidth: '12.5K', power: 'Low',
          notes: 'Licence free in the US with MURS certified equipment. Blue and Green Dot are limited to 20 kHz, so 12.5 kHz is used for all five.',
          channels: [
              { name: 'MURS 1', rx: '151.82000' }, { name: 'MURS 2', rx: '151.88000' }, { name: 'MURS 3', rx: '151.94000' },
              { name: 'MURS 4 Blue', rx: '154.57000' }, { name: 'MURS 5 Green', rx: '154.60000' }
          ] },
        { id: 'pmr446', label: 'PMR446', region: 'EU', tx: 'free', certified: true, bandwidth: '12.5K', power: 'Low',
          notes: 'Licence free across Europe with PMR446 certified equipment (0.5 W ERP, fixed antenna).',
          channels: seq('PMR ', 446.00625, 0.0125, 16, 1, 2) },
        { id: 'ham-simplex', label: 'Amateur calling and simplex (2 m and 70 cm)', region: 'US/CA/EU', tx: 'licence', licence: 'amateur', bandwidth: '25K', power: 'Low',
          notes: 'Common FM calling and simplex channels. 146.520 and 446.000 are the US and Canada national calling channels, 145.500 and 433.500 the IARU Region 1 ones. Needs an amateur licence for your country.',
          channels: [
              { name: 'US 2m Call', rx: '146.52000' }, { name: 'US 2m Simplex 1', rx: '146.55000' }, { name: 'US 2m Simplex 2', rx: '146.58000' },
              { name: 'US 2m Simplex 3', rx: '147.42000' }, { name: 'US 2m Simplex 4', rx: '147.45000' }, { name: 'US 2m Simplex 5', rx: '147.48000' },
              { name: 'US 70cm Call', rx: '446.00000' }, { name: 'US 70cm Simplex', rx: '446.50000' },
              { name: 'APRS NA', rx: '144.39000' }, { name: 'APRS EU', rx: '144.80000' },
              { name: 'EU 2m Call', rx: '145.50000' }, { name: 'EU 70cm Call', rx: '433.50000' }
          ] },
        { id: 'weather', label: 'Weather (NOAA / Environment Canada)', region: 'US/CA', tx: 'rx', bandwidth: '12.5K', power: 'Low',
          notes: 'Receive only.',
          channels: seq('WX ', 162.4, 0.025, 7, 1, 1) },
        { id: 'marine', label: 'Marine VHF simplex (US and Canada)', region: 'US/CA', tx: 'licence', licence: 'marine', certified: true, bandwidth: '25K', power: 'Low',
          notes: 'Simplex channels only. Marine transmit needs approved marine equipment and a ship or operator authorisation, so transmit is off unless you hold it. Duplex channels are not included yet.',
          channels: marine }
    ];

    var api = { SETS: SETS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.standardChannelSets = api;
})(typeof window !== 'undefined' ? window : this);
