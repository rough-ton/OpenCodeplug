/**
 * OpenCodeplug file format, field validation and unsaved-change tracking.
 * Format spec: docs/FILE_FORMAT.md. No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    var FORMAT_NAME = 'opencodeplug';
    var FORMAT_VERSION = 1;

    var POWER_LEVELS = ['Low', 'Mid', 'High', 'Turbo'];
    var NAME_MAX = 16;
    var FREQ_MIN_MHZ = 18;
    var FREQ_MAX_MHZ = 1300;

    function serialize(codeplug, info) {
        var doc = {
            format: FORMAT_NAME,
            version: FORMAT_VERSION,
            savedAt: (info && info.savedAt) || new Date().toISOString(),
            savedBy: 'OpenCodeplug',
            codeplug: codeplug
        };
        return JSON.stringify(doc, null, 2);
    }

    /** Returns { version, codeplug }. Version 0 means a plain codeplug with no wrapper. */
    function parse(text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { throw new Error('File is not valid JSON'); }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('File is not an OpenCodeplug file');
        }
        if (data.format === undefined) {
            if (data.common_settings || data.metadata) return { version: 0, codeplug: data };
            throw new Error('File is not an OpenCodeplug file');
        }
        if (data.format !== FORMAT_NAME) throw new Error('File is not an OpenCodeplug file');
        if (typeof data.version !== 'number' || data.version < 1) {
            throw new Error('File has no valid version number');
        }
        if (data.version > FORMAT_VERSION) {
            throw new Error('File was saved by a newer version of OpenCodeplug (format ' + data.version + ')');
        }
        if (!data.codeplug || typeof data.codeplug !== 'object') throw new Error('File has no codeplug');
        return { version: data.version, codeplug: data.codeplug };
    }

    function suggestFilename(codeplug, dateStr) {
        var cp = codeplug || {};
        var di = (cp.common_settings && cp.common_settings.device_information) || {};
        var model = di.model || (cp.metadata && cp.metadata.radio_model) || 'codeplug';
        model = String(model).trim().replace(/[^\w.()-]+/g, '_');
        return model + '_' + dateStr + '.opencodeplug.json';
    }

    function validateFrequency(value) {
        var s = String(value == null ? '' : value).trim();
        if (s === '') return 'Frequency is required';
        if (!/^\d+(\.\d{1,5})?$/.test(s)) return 'Enter a frequency in MHz, like 146.52000';
        var n = parseFloat(s);
        if (n < FREQ_MIN_MHZ || n > FREQ_MAX_MHZ) {
            return 'Frequency is out of range (' + FREQ_MIN_MHZ + ' to ' + FREQ_MAX_MHZ + ' MHz)';
        }
        return null;
    }

    /** Returns an error message, or null when the value is valid. */
    function validateChannelField(field, value) {
        switch (field) {
            case 'name':
                if (String(value == null ? '' : value).length > NAME_MAX) {
                    return 'Name can be at most ' + NAME_MAX + ' characters';
                }
                return null;
            case 'rx_frequency':
            case 'tx_frequency':
                return validateFrequency(value);
            case 'transmit_power':
                return POWER_LEVELS.indexOf(value) === -1
                    ? 'Power must be one of ' + POWER_LEVELS.join(', ') : null;
            default:
                return 'unknown field: ' + field;
        }
    }

    /** Compares the codeplug now with a snapshot taken at the last save or load. */
    function createDirtyTracker(codeplug) {
        var snapshot = JSON.stringify(codeplug);
        return {
            markSaved: function (cp) { snapshot = JSON.stringify(cp); },
            isDirty: function (cp) { return JSON.stringify(cp) !== snapshot; }
        };
    }

    var api = {
        FORMAT_NAME: FORMAT_NAME,
        FORMAT_VERSION: FORMAT_VERSION,
        POWER_LEVELS: POWER_LEVELS,
        serialize: serialize,
        parse: parse,
        suggestFilename: suggestFilename,
        validateChannelField: validateChannelField,
        createDirtyTracker: createDirtyTracker
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.codeplugFile = api;
    }
})(typeof window !== 'undefined' ? window : this);
