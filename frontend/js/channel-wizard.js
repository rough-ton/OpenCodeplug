/**
 * Channel wizard logic: turns standard channel sets into codeplug channel records and adds them
 * to a channel list without touching the channels that are already there.
 * Transmit is only left on where the user holds the licence the set needs; everything else gets
 * PTT prohibit. No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    var MAX_CHANNELS = 4000;
    var NAME_MAX = 16;
    // Licence keys the wizard asks about. A set whose `licence` is not in this list is receive only.
    var LICENCES = [
        { key: 'amateur', label: 'Amateur radio licence' },
        { key: 'bc-rr', label: 'BC resource road licence (ISED Appendix RR)' },
        { key: 'gmrs', label: 'GMRS licence (US)' },
        { key: 'marine', label: 'Marine radio authorisation' }
    ];

    function setsApi() {
        if (root.standardChannelSets) return root.standardChannelSets;
        if (typeof require === 'function') return require('./standard-channel-sets.js');
        throw new Error('standard-channel-sets.js must load before channel-wizard.js');
    }

    function findSet(id) {
        var found = setsApi().SETS.filter(function (s) { return s.id === id; })[0];
        if (!found) throw new Error('Unknown channel set: ' + id);
        return found;
    }

    function canTransmit(set, licences) {
        if (set.tx === 'rx') return false;
        if (set.tx === 'free') return true;
        return (licences || []).indexOf(set.licence) !== -1;
    }

    /** Channel records for one set. Numbers are filled in by mergeChannels. */
    function buildChannels(setId, options) {
        var set = findSet(setId);
        var tx = canTransmit(set, (options || {}).licences);
        return set.channels.map(function (c) {
            if (c.name.length > NAME_MAX) throw new Error('Channel name too long: ' + c.name);
            var rec = {
                name: c.name,
                rx_frequency: c.rx,
                tx_frequency: tx && c.tx ? c.tx : c.rx,
                channel_type: 'A-Analog',
                transmit_power: c.power || set.power || 'Low',
                bandwidth: c.bandwidth || set.bandwidth || '12.5K',
                ptt_prohibit: !tx,
                scan_list: null,
                analog: {
                    ctcss_dcs_decode: { mode: 'Off', tone: 'None', dcs: null },
                    ctcss_dcs_encode: { mode: 'Off', tone: 'None', dcs: null },
                    squelch_mode: 'Carrier'
                }
            };
            return rec;
        });
    }

    function key(c) { return [c.rx_frequency, c.tx_frequency, c.bandwidth || '', c.channel_type].join('|'); }

    /**
     * Append new channels after the existing ones. Existing channels keep their numbers, so zone
     * and scan list references stay valid. Channels already present (same frequencies, bandwidth
     * and type) are skipped. Stops at the channel limit.
     */
    function mergeChannels(existing, incoming, max) {
        var limit = max || MAX_CHANNELS;
        var out = existing.slice();
        var seen = {};
        existing.forEach(function (c) { seen[key(c)] = true; });
        var added = 0, duplicates = 0, overLimit = 0;
        incoming.forEach(function (c) {
            if (seen[key(c)]) { duplicates++; return; }
            if (out.length >= limit) { overLimit++; return; }
            seen[key(c)] = true;
            out.push(Object.assign({}, c, { number: out.length + 1 }));
            added++;
        });
        return { channels: out, added: added, duplicates: duplicates, overLimit: overLimit };
    }

    /**
     * Receive only channels for airport frequencies the user ticked.
     * Airband voice is AM and this radio's analog channels are FM, so these are for monitoring
     * at best and transmit is always prohibited.
     */
    function airportChannels(picks) {
        return picks.map(function (p) {
            var mhz = Number(p.frequency_mhz);
            if (!(mhz >= 136 && mhz <= 174) && !(mhz >= 400 && mhz <= 480)) throw new Error('Frequency outside the radio range: ' + p.frequency_mhz);
            var label = (p.ident + ' ' + (p.type || '')).trim().slice(0, NAME_MAX);
            return {
                name: label,
                rx_frequency: mhz.toFixed(5),
                tx_frequency: mhz.toFixed(5),
                channel_type: 'A-Analog',
                transmit_power: 'Low',
                bandwidth: '25K',
                ptt_prohibit: true,
                scan_list: null,
                analog: {
                    ctcss_dcs_decode: { mode: 'Off', tone: 'None', dcs: null },
                    ctcss_dcs_encode: { mode: 'Off', tone: 'None', dcs: null },
                    squelch_mode: 'Carrier'
                }
            };
        });
    }

    var CTCSS = ['62.5', '67.0', '69.3', '71.9', '74.4', '77.0', '79.7', '82.5', '85.4', '88.5', '91.5', '94.8', '97.4', '100.0',
        '103.5', '107.2', '110.9', '114.8', '118.8', '123.0', '127.3', '131.8', '136.5', '141.3', '146.2', '151.4', '156.7', '162.2',
        '167.9', '173.8', '179.9', '186.2', '192.8', '203.5', '210.7', '218.1', '225.7', '233.6', '241.8', '250.3'];

    function inRadio(mhz) { return (mhz >= 136 && mhz <= 174) || (mhz >= 400 && mhz <= 480); }

    /**
     * Channels for repeaters the user ticked. Receive on the repeater output, transmit on its input.
     * `mode` is 'analog' (FM with an optional CTCSS encode tone) or 'DMR' (digital, repeater slot 1,
     * colour code from the listing). Transmit stays prohibited unless the user holds an amateur licence.
     */
    function repeaterChannels(picks, options) {
        var tx = ((options || {}).licences || []).indexOf('amateur') !== -1;
        return picks.map(function (p) {
            var out = Number(p.frequency_mhz), inp = Number(p.input_mhz);
            if (!inRadio(out) || !inRadio(inp)) throw new Error('Frequency outside the radio range: ' + p.callsign);
            var dmr = p.mode === 'DMR';
            var tone = CTCSS.indexOf(String(p.tone)) !== -1 ? String(p.tone) : null;
            var rec = {
                name: String(p.callsign).slice(0, NAME_MAX),
                rx_frequency: out.toFixed(5),
                tx_frequency: (tx ? inp : out).toFixed(5),
                channel_type: dmr ? 'D-Digital' : 'A-Analog',
                transmit_power: 'Low',
                bandwidth: '12.5K',
                ptt_prohibit: !tx,
                scan_list: null
            };
            if (dmr) {
                var cc = Number(p.color_code);
                var color = cc >= 0 && cc <= 15 ? cc : 1;
                rec.digital = { contact: null, radio_id: null, rx_color_code: color, tx_color_code: color, slot: 1, receive_group_list: null };
            } else {
                rec.bandwidth = '25K';
                rec.analog = {
                    ctcss_dcs_decode: { mode: 'Off', tone: 'None', dcs: null },
                    ctcss_dcs_encode: tone ? { mode: 'CTCSS', tone: tone, dcs: null } : { mode: 'Off', tone: 'None', dcs: null },
                    squelch_mode: 'Carrier'
                };
            }
            return rec;
        });
    }

    function formatDistance(km, unit) {
        return unit === 'mi' ? (km / 1.609344).toFixed(1) + ' mi' : Number(km).toFixed(1) + ' km';
    }

    var api = { repeaterChannels: repeaterChannels, airportChannels: airportChannels, formatDistance: formatDistance, MAX_CHANNELS: MAX_CHANNELS, LICENCES: LICENCES, canTransmit: canTransmit, buildChannels: buildChannels, mergeChannels: mergeChannels };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.channelWizard = api;
})(typeof window !== 'undefined' ? window : this);
