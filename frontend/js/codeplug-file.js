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
    var SECTIONS = ['metadata', 'common_settings', 'digital', 'analog', 'other'];

    /** Sections that are present must be plain objects, so views do not throw on bad files. */
    function checkShape(cp) {
        SECTIONS.forEach(function (k) {
            var v = cp[k];
            if (v !== undefined && (v === null || typeof v !== 'object' || Array.isArray(v))) {
                throw new Error('File has an invalid "' + k + '" section');
            }
        });
        return cp;
    }

    function parse(text) {
        var data;
        try { data = JSON.parse(text); } catch (e) { throw new Error('File is not valid JSON'); }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('File is not an OpenCodeplug file');
        }
        if (data.format === undefined) {
            if (data.common_settings || data.metadata) return { version: 0, codeplug: checkShape(data) };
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
        return { version: data.version, codeplug: checkShape(data.codeplug) };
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

    /*
     * Channel field schema. One entry per editable value. `path` is relative to the channel record.
     * The channel number is not listed on purpose: it is the record position and cannot be edited.
     * Kinds: text, freq, int, intnull (blank means none), select, bool.
     */
    var CH = {
        TYPE: ['A-Analog', 'D-Digital', 'A+D', 'D+A'],
        BW: ['12.5K', '25K'],
        PERMIT: ['Always', 'Channel Free', 'Different Color Code', 'Same Color Code'],
        APRS_TYPE: ['Off', 'Analog', 'Digital'],
        APRS_PTT: ['Off', 'BOT', 'EOT'],
        ON_OFF: ['Off', 'On'],
        DMR_MODE: ['Repeater', 'Simplex'],
        ENCRYPTION: ['Off', 'Basic', 'ARC4', 'AES'],
        SQUELCH: ['Carrier', 'CTCSS/DCS', 'Optional signal', 'CTCSS/DCS and optional signal', 'CTCSS/DCS or optional signal'],
        OPT_SIGNAL: ['Off', 'DTMF', '2Tone', '5Tone'],
        PTT_ID: ['Off', 'BOT', 'EOT', 'Both']
    };
    function f(path, label, group, kind, extra) {
        var o = { path: path, label: label, group: group, kind: kind };
        for (var k in (extra || {})) o[k] = extra[k];
        return o;
    }
    var CHANNEL_FIELDS = [
        f('name', 'Name', 'main', 'text', { maxLen: NAME_MAX }),
        f('rx_frequency', 'Receive Frequency (MHz)', 'main', 'freq'),
        f('tx_frequency', 'Transmit Frequency (MHz)', 'main', 'freq'),
        f('correct_frequency', 'Correct Frequency (Hz)', 'main', 'int', { min: -1280, max: 1270, step: 10 }),
        f('ptt_prohibit', 'PTT Prohibit', 'flags', 'bool'),
        f('talk_around', 'Talk Around', 'flags', 'bool'),
        f('aprs_rx', 'APRS RX', 'flags', 'bool'),
        f('work_alone', 'Work Alone', 'flags', 'bool'),
        f('data_ack_disable', 'DataACK Disable', 'flags', 'bool'),
        f('auto_scan', 'Auto Scan', 'flags', 'bool'),
        f('ana_aprs_mute', 'Ana APRS Mute', 'flags', 'bool'),
        f('exclude_from_roaming', 'Exclude channel from roaming', 'flags', 'bool'),
        f('channel_type', 'Channel Type', 'general', 'select', { options: CH.TYPE }),
        f('transmit_power', 'Transmit Power', 'general', 'select', { options: POWER_LEVELS }),
        f('bandwidth', 'Band Width', 'general', 'select', { options: CH.BW }),
        f('tx_permit', 'TX Permit', 'general', 'select', { options: CH.PERMIT }),
        f('scan_list', 'Scan List (number)', 'general', 'intnull', { min: 1, max: 250 }),
        f('aprs_report_type', 'APRS Report Type', 'general', 'select', { options: CH.APRS_TYPE }),
        f('analog_aprs_ptt_mode', 'Analog APRS PTT Mode', 'general', 'select', { options: CH.APRS_PTT }),
        f('digital_aprs_ptt_mode', 'Digital APRS PTT Mode', 'general', 'select', { options: CH.ON_OFF }),
        f('digital_aprs_report_channel', 'Digital APRS Report Channel', 'general', 'intnull', { min: 1, max: 255 }),
        f('dmr_mode', 'DMR MODE', 'general', 'select', { options: CH.DMR_MODE }),
        f('analog_aprs_report_freq', 'Analog APRS Report Freq (number)', 'general', 'intnull', { min: 1, max: 255 }),
        f('digital.contact', 'Contact (number)', 'digital', 'intnull', { min: 1, max: 100000 }),
        f('digital.radio_id', 'Radio ID (number)', 'digital', 'intnull', { min: 1, max: 250 }),
        f('digital.rx_color_code', 'RX Color Code', 'digital', 'int', { min: 0, max: 15 }),
        f('digital.tx_color_code', 'TX Color Code', 'digital', 'int', { min: 0, max: 15 }),
        f('digital.slot', 'Slot', 'digital', 'select', { options: [1, 2] }),
        f('digital.receive_group_list', 'Receive Group List (number)', 'digital', 'intnull', { min: 1, max: 250 }),
        f('digital.digital_encryption', 'Digital Encryption', 'digital', 'select', { options: ['Off', 'On'] }),
        f('digital.extend_encryption', 'Extend Encryption', 'digital', 'select', { options: CH.ENCRYPTION }),
        f('digital.arc4_encryption_code', 'ARC4 Encryption', 'digital', 'intnull', { min: 1, max: 255 }),
        f('digital.aes_digital_encryption', 'AES Encryption', 'digital', 'intnull', { min: 1, max: 255 }),
        f('digital.multiple_key', 'Multiple Key', 'digital', 'bool'),
        f('digital.random_key', 'Random Key', 'digital', 'bool'),
        f('digital.sms_forbid', 'SMS Forbid', 'digital', 'bool'),
        f('digital.send_talker_alias', 'Send Talker Alias', 'digital', 'bool'),
        f('digital.call_confirmation', 'Call Confirmation', 'digital', 'bool'),
        f('digital.ranging', 'Ranging', 'digital', 'bool'),
        f('digital.slot_suit', 'Slot Suit', 'digital', 'bool'),
        f('digital.sms_confirmation', 'SMS Confirmation', 'digital', 'bool'),
        f('analog.ctcss_dcs_decode', 'CTCSS/DCS Decode', 'analog', 'tone'),
        f('analog.ctcss_dcs_encode', 'CTCSS/DCS Encode', 'analog', 'tone'),
        f('analog.squelch_mode', 'Squelch Mode', 'analog', 'select', { options: CH.SQUELCH }),
        f('analog.optional_signal', 'Optional Signal', 'analog', 'select', { options: CH.OPT_SIGNAL }),
        f('analog.dtmf_id', 'DTMF ID (number)', 'analog', 'intnull', { min: 1, max: 250 }),
        f('analog.two_tone_id', '2Tone ID (number)', 'analog', 'intnull', { min: 1, max: 250 }),
        f('analog.five_tone_id', '5Tone ID (number)', 'analog', 'intnull', { min: 1, max: 250 }),
        f('analog.ptt_id', 'PTT ID', 'analog', 'select', { options: CH.PTT_ID }),
        f('analog.reverse', 'Reverse', 'analog', 'bool'),
        f('analog.custom_ctcss.r5tone_bot', 'R5ToneBot (number)', 'analog', 'intnull', { min: 1, max: 250 }),
        f('analog.custom_ctcss.r5tone_eot', 'R5ToneEot (number)', 'analog', 'intnull', { min: 1, max: 250 })
    ];

    function getPath(obj, path) {
        var parts = path.split('.');
        for (var i = 0; i < parts.length; i++) {
            if (obj == null || typeof obj !== 'object') return undefined;
            obj = obj[parts[i]];
        }
        return obj;
    }

    function setPath(obj, path, value) {
        var parts = path.split('.');
        for (var i = 0; i < parts.length - 1; i++) {
            if (obj[parts[i]] == null || typeof obj[parts[i]] !== 'object') obj[parts[i]] = {};
            obj = obj[parts[i]];
        }
        obj[parts[parts.length - 1]] = value;
    }

    function fieldByPath(path) {
        for (var i = 0; i < CHANNEL_FIELDS.length; i++) if (CHANNEL_FIELDS[i].path === path) return CHANNEL_FIELDS[i];
        return null;
    }

    /** Checks a raw form value. Returns { ok: true, value } or { ok: false, error }. */
    function parseField(def, raw) {
        var s, n, i;
        switch (def.kind) {
            case 'text':
                s = String(raw == null ? '' : raw).replace(/\s+$/, '');
                if (s.length > def.maxLen) return { ok: false, error: 'Can be at most ' + def.maxLen + ' characters' };
                if (def.pattern && s !== '' && !def.pattern.test(s)) return { ok: false, error: def.patternMsg || 'Invalid format' };
                if (s === '' && def.nullable) return { ok: true, value: null };
                return { ok: true, value: s };
            case 'freq':
                s = String(raw == null ? '' : raw).trim();
                var err = validateFrequency(s);
                return err ? { ok: false, error: err } : { ok: true, value: parseFloat(s).toFixed(5) };
            case 'int':
            case 'intnull':
                s = String(raw == null ? '' : raw).trim();
                if (s === '' && (def.kind === 'intnull' || def.nullable)) return { ok: true, value: null };
                if (!/^-?\d+$/.test(s)) return { ok: false, error: 'Enter a whole number' };
                n = parseInt(s, 10);
                if (n < def.min || n > def.max) return { ok: false, error: 'Must be from ' + def.min + ' to ' + def.max };
                if (def.step && n % def.step !== 0) return { ok: false, error: 'Must be a multiple of ' + def.step };
                return { ok: true, value: n };
            case 'intor':
                /* a fixed word such as Off, or a whole number */
                s = String(raw == null ? '' : raw).trim();
                if (s.toLowerCase() === String(def.word).toLowerCase()) return { ok: true, value: def.word };
                if (!/^-?\d+$/.test(s)) return { ok: false, error: 'Enter ' + def.word + ' or a whole number' };
                n = parseInt(s, 10);
                if (n < def.min || n > def.max) return { ok: false, error: 'Must be ' + def.word + ' or from ' + def.min + ' to ' + def.max };
                return { ok: true, value: n };
            case 'intlist':
                /* comma separated whole numbers, blank means none */
                s = String(raw == null ? '' : raw).trim();
                if (s === '') return { ok: true, value: [] };
                var parts = s.split(/\s*,\s*/), out = [];
                if (def.maxItems && parts.length > def.maxItems) return { ok: false, error: 'At most ' + def.maxItems + ' items' };
                for (i = 0; i < parts.length; i++) {
                    if (!/^\d+$/.test(parts[i])) return { ok: false, error: 'Use whole numbers separated by commas' };
                    n = parseInt(parts[i], 10);
                    if (n < def.min || n > def.max) return { ok: false, error: 'Each number must be from ' + def.min + ' to ' + def.max };
                    out.push(n);
                }
                return { ok: true, value: out };
            case 'csv':
                /* comma separated words or numbers; words must be in def.options when it is set */
                s = String(raw == null ? '' : raw).trim();
                if (s === '') return { ok: true, value: [] };
                var items = s.split(/\s*,\s*/), res = [];
                for (i = 0; i < items.length; i++) {
                    if (def.options && def.options.indexOf(items[i]) === -1) return { ok: false, error: 'Items must be from: ' + def.options.join(', ') };
                    res.push(/^\d+$/.test(items[i]) && !def.options ? parseInt(items[i], 10) : items[i]);
                }
                return { ok: true, value: res };
            case 'select':
                if (raw === '' && def.nullable) return { ok: true, value: null };
                for (i = 0; i < def.options.length; i++) {
                    if (String(def.options[i]) === String(raw)) return { ok: true, value: def.options[i] };
                }
                return { ok: false, error: 'Must be one of ' + def.options.join(', ') };
            case 'bool':
                return { ok: true, value: !!raw };
            default:
                return { ok: false, error: 'unknown field kind: ' + def.kind };
        }
    }

    var DCS_RE = /^D[0-7]{3}[NI]$/;

    /** Tone text as shown in an input: the CTCSS tone, the DCS code, or empty when off. */
    function toneText(t) {
        if (!t || t.mode === 'Off' || !t.mode) return '';
        if (t.mode === 'DCS') return t.dcs || '';
        return t.tone && t.tone !== 'None' ? t.tone : '';
    }

    function validateTone(mode, text) {
        var s = String(text == null ? '' : text).trim();
        if (mode === 'Off') return null;
        if (mode === 'CTCSS') {
            var n = parseFloat(s);
            if (!/^\d+(\.\d)?$/.test(s) || n < 60 || n > 300) return 'CTCSS tone must be 60.0 to 300.0 Hz';
            return null;
        }
        if (mode === 'DCS') return DCS_RE.test(s) ? null : 'DCS code looks like D023N or D023I';
        return 'Mode must be one of Off, CTCSS, DCS';
    }

    /** Writes mode and tone into a tone object, keeping the shape the radio reader produces. */
    function applyTone(t, mode, text) {
        var s = String(text == null ? '' : text).trim();
        t.mode = mode;
        if (mode === 'CTCSS') { t.tone = parseFloat(s).toFixed(1); t.dcs = null; }
        else if (mode === 'DCS') { t.tone = 'DCS'; t.dcs = s; }
        else { t.tone = 'None'; t.dcs = null; }
    }

    /** Copies an edited draft of a channel onto the live channel record. */
    function applyDraft(channel, draft) {
        Object.keys(channel).forEach(function (k) { if (!(k in draft)) delete channel[k]; });
        Object.keys(draft).forEach(function (k) { channel[k] = draft[k]; });
    }

    /** Returns an error message, or null when the value is valid. */
    function validateChannelField(field, value) {
        var def = fieldByPath(field);
        if (!def) return 'unknown field: ' + field;
        var r = parseField(def, value);
        return r.ok ? null : r.error;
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
        CHANNEL_FIELDS: CHANNEL_FIELDS,
        getPath: getPath,
        setPath: setPath,
        fieldByPath: fieldByPath,
        parseField: parseField,
        toneText: toneText,
        validateTone: validateTone,
        applyTone: applyTone,
        applyDraft: applyDraft,
        createDirtyTracker: createDirtyTracker
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    } else {
        root.codeplugFile = api;
    }
})(typeof window !== 'undefined' ? window : this);
