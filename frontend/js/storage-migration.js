/**
 * One-time move of browser storage keys from the AT CPS names to the OpenCodeplug names.
 * Loaded before every script that reads these keys. A value already stored under the new
 * name is never overwritten, and the old key is removed only after the copy succeeded.
 */
(function (root) {
    var LEGACY_KEYS = {
        'atcps_session_logs': 'opencodeplug_session_logs',
        'at-cps-radio-connection': 'opencodeplug-radio-connection',
        'cps-theme': 'opencodeplug-theme',
        'cps.nav.open': 'opencodeplug.nav.open'
    };

    function migrateLocalStorage(storage) {
        if (!storage) return;
        Object.keys(LEGACY_KEYS).forEach(function (oldKey) {
            try {
                var value = storage.getItem(oldKey);
                if (value === null) return;
                var newKey = LEGACY_KEYS[oldKey];
                if (storage.getItem(newKey) === null) storage.setItem(newKey, value);
                storage.removeItem(oldKey);
            } catch (e) { /* storage full or blocked: keep the old key */ }
        });
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { LEGACY_KEYS: LEGACY_KEYS, migrateLocalStorage: migrateLocalStorage };
    } else {
        var ls = null;
        try { ls = root.localStorage; } catch (e) { /* blocked */ }
        migrateLocalStorage(ls);
    }
})(typeof window !== 'undefined' ? window : this);
