/**
 * Builds an empty codeplug for File > New Codeplug.
 * The skeleton has the same top-level groups as a codeplug read from a radio.
 * Settings start at the first valid value of each field; lists start empty.
 * Settings are taken from the view schemas, so every editable view has something to edit.
 * No DOM access, so it runs under Node for tests.
 */
(function (root) {
    'use strict';

    var DEFAULT_MODEL = 'AT-D878UV';

    // Array sections the schemas do not list, plus groups every reader output has.
    var EXTRA_ARRAYS = ['common_settings.channels', 'digital.contact_id_table'];
    var EXTRA_OBJECTS = ['other.power_on_settings', 'other.zone_channel_selection'];

    function schemasApi() {
        if (root.viewSchemas) return root.viewSchemas;
        if (typeof require === 'function') return require('./view-schemas.js');
        throw new Error('view-schemas.js must load before blank-codeplug.js');
    }

    function ensureObject(parent, key) {
        if (parent[key] == null || typeof parent[key] !== 'object' || Array.isArray(parent[key])) parent[key] = {};
        return parent[key];
    }

    function objectAt(cp, path) {
        var node = cp;
        path.split('.').forEach(function (key) { node = ensureObject(node, key); });
        return node;
    }

    function arrayAt(cp, path) {
        var keys = path.split('.');
        var last = keys.pop();
        var parent = keys.length ? objectAt(cp, keys.join('.')) : cp;
        if (!Array.isArray(parent[last])) parent[last] = [];
        return parent[last];
    }

    function clamp(n, min, max) {
        if (typeof min === 'number' && n < min) n = min;
        if (typeof max === 'number' && n > max) n = max;
        return n;
    }

    /** First valid value for one schema field. */
    function defaultValue(def) {
        switch (def.kind) {
            case 'text': return def.nullable ? null : '';
            case 'freq': return '';
            case 'int': return clamp(0, def.min, def.max);
            case 'intnull': return null;
            case 'intor': return def.word;
            case 'intlist':
            case 'csv': return [];
            case 'select': return def.nullable || !def.options.length ? null : def.options[0];
            case 'bool': return false;
            default: return null;
        }
    }

    function createBlankCodeplug(opts) {
        opts = opts || {};
        var model = opts.model || DEFAULT_MODEL;
        var now = opts.now || new Date().toISOString();
        var schemas = schemasApi().VIEW_SCHEMAS;
        var cp = {
            metadata: { radio_model: model, firmware: '', read_timestamp: null, created: now, source: 'new' },
            common_settings: {},
            digital: {},
            analog: {},
            other: {}
        };

        Object.keys(schemas).forEach(function (view) {
            schemas[view].sections.forEach(function (sec) {
                if (sec.shape === 'array') {
                    arrayAt(cp, sec.path);
                    return;
                }
                var target = objectAt(cp, sec.path);
                sec.fields.forEach(function (def) {
                    if (def.readOnly) { target[def.path] = ''; return; }
                    if (!(def.path in target)) target[def.path] = defaultValue(def);
                    if (def.sets) Object.keys(def.sets).forEach(function (k) { if (!(k in target)) target[k] = 0; });
                });
            });
        });

        EXTRA_ARRAYS.forEach(function (p) { arrayAt(cp, p); });
        EXTRA_OBJECTS.forEach(function (p) { objectAt(cp, p); });
        objectAt(cp, 'common_settings.device_information').model = model;
        return cp;
    }

    var api = { createBlankCodeplug: createBlankCodeplug, defaultValue: defaultValue, DEFAULT_MODEL: DEFAULT_MODEL };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.blankCodeplug = api;
})(typeof window !== 'undefined' ? window : this);
