/**
 * Keeps number references valid after rows of a list are moved or deleted.
 * A reference is a slot number stored in another list, such as a channel's contact number.
 * fix(cp, targetPath, map) rewrites every reference to the list at targetPath.
 * map is { oldNumber: newNumber }. An old number missing from the map means the row was
 * deleted: a single reference becomes null and a list reference drops the entry.
 * No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    /* kind 'one' holds a number or null, kind 'list' holds an array of numbers */
    var REFERENCES = {
        'common_settings.channels': [
            { path: 'common_settings.zones', field: 'channels', kind: 'list' },
            { path: 'common_settings.scan_lists', field: 'channels', kind: 'list' },
            { path: 'common_settings.scan_lists', field: 'priority_ch1', kind: 'one' },
            { path: 'common_settings.scan_lists', field: 'priority_ch2', kind: 'one' },
            { path: 'common_settings.alarm_settings.analog', field: 'emergency_channel', kind: 'one', single: true },
            { path: 'common_settings.alarm_settings.digital', field: 'emergency_channel', kind: 'one', single: true },
            { path: 'common_settings.aprs.digital', field: 'report_channels', kind: 'list', single: true }
        ],
        'digital.contacts': [
            { path: 'common_settings.channels', field: 'digital.contact', kind: 'one' },
            { path: 'digital.rx_group_list', field: 'members', kind: 'list' },
            { path: 'common_settings.hot_key.hot_keys', field: 'call_object', kind: 'one' }
        ],
        'digital.rx_group_list': [
            { path: 'common_settings.channels', field: 'digital.receive_group_list', kind: 'one' }
        ],
        'digital.radio_id_list': [
            { path: 'common_settings.channels', field: 'digital.radio_id', kind: 'one' }
        ],
        'digital.arc4_encryption': [
            { path: 'common_settings.channels', field: 'digital.arc4_encryption_code', kind: 'one' }
        ],
        'digital.aes_encryption': [
            { path: 'common_settings.channels', field: 'digital.aes_digital_encryption', kind: 'one' }
        ],
        'common_settings.scan_lists': [
            { path: 'common_settings.channels', field: 'scan_list', kind: 'one' }
        ],
        'common_settings.roaming_channels': [
            { path: 'common_settings.roaming_zones', field: 'roaming_channels', kind: 'list' }
        ],
        'common_settings.roaming_zones': [
            { path: 'common_settings', field: 'gps_roaming.roaming_zone', kind: 'one', single: true }
        ],
        'common_settings.zones': [
            { path: 'common_settings.optional_settings', field: 'zone_a', kind: 'one', single: true },
            { path: 'common_settings.optional_settings', field: 'zone_b', kind: 'one', single: true },
            { path: 'common_settings.optional_settings', field: 'startup_zone_a', kind: 'one', single: true },
            { path: 'common_settings.optional_settings', field: 'startup_zone_b', kind: 'one', single: true },
            { path: 'common_settings.optional_settings', field: 'priority_zone_a', kind: 'one', single: true }
        ]
    };

    function get(obj, path) {
        var parts = path.split('.');
        for (var i = 0; i < parts.length; i++) {
            if (obj == null || typeof obj !== 'object') return undefined;
            obj = obj[parts[i]];
        }
        return obj;
    }

    function parent(obj, path) {
        var parts = path.split('.');
        for (var i = 0; i < parts.length - 1; i++) {
            if (obj == null || typeof obj !== 'object') return null;
            obj = obj[parts[i]];
        }
        return obj && typeof obj === 'object' ? { holder: obj, key: parts[parts.length - 1] } : null;
    }

    function has(map, n) { return Object.prototype.hasOwnProperty.call(map, n); }

    /** True when some row got a new number or was removed (totalOld is the row count before the edit). */
    function changes(map, totalOld) {
        if (totalOld != null && Object.keys(map).length < totalOld) return true;
        return Object.keys(map).some(function (k) { return map[k] !== Number(k); });
    }

    /**
     * Rewrites references to the list at targetPath. Returns { remapped, cleared }.
     * totalOld is the row count before the edit: numbers above it were never valid, so they are left alone.
     */
    function fix(cp, targetPath, map, totalOld) {
        var out = { remapped: 0, cleared: 0 };
        (REFERENCES[targetPath] || []).forEach(function (ref) {
            var holders = ref.single ? [get(cp, ref.path)] : get(cp, ref.path);
            if (!holders) return;
            if (!Array.isArray(holders)) holders = [holders];
            holders.forEach(function (rec) {
                var at = parent(rec, ref.field);
                if (!at) return;
                var v = at.holder[at.key];
                if (ref.kind === 'one') {
                    if (typeof v !== 'number' || v > totalOld) return;
                    if (!has(map, v)) { at.holder[at.key] = null; out.cleared++; }
                    else if (map[v] !== v) { at.holder[at.key] = map[v]; out.remapped++; }
                } else if (Array.isArray(v)) {
                    var next = [];
                    v.forEach(function (n) {
                        if (typeof n !== 'number' || n > totalOld) { next.push(n); return; }
                        if (!has(map, n)) { out.cleared++; return; }
                        if (map[n] !== n) out.remapped++;
                        next.push(map[n]);
                    });
                    at.holder[at.key] = next;
                }
            });
        });
        return out;
    }

    /**
     * Builds the map for fix() from the old slot numbers listed in their new order.
     * A new row has no old number, so pass null for it.
     */
    function orderMap(oldNumbersInNewOrder) {
        var map = {};
        oldNumbersInNewOrder.forEach(function (old, i) { if (old != null) map[old] = i + 1; });
        return map;
    }

    var api = { REFERENCES: REFERENCES, fix: fix, changes: changes, orderMap: orderMap };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.referenceFixer = api;
})(typeof window !== 'undefined' ? window : this);
