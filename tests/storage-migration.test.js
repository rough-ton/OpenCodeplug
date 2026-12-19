#!/usr/bin/env node
/**
 * Checks for frontend/js/storage-migration.js. No dependencies:
 *
 *     node tests/storage-migration.test.js
 */
const assert = require('assert');
const { LEGACY_KEYS, migrateLocalStorage } = require('../frontend/js/storage-migration.js');

function fakeStorage(initial) {
    const data = new Map(Object.entries(initial || {}));
    return {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: (k) => { data.delete(k); },
        keys: () => [...data.keys()]
    };
}

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('ok - ' + name); }

test('copies every legacy key to its new name', () => {
    const initial = {};
    for (const oldKey of Object.keys(LEGACY_KEYS)) initial[oldKey] = 'v:' + oldKey;
    const s = fakeStorage(initial);
    migrateLocalStorage(s);
    for (const [oldKey, newKey] of Object.entries(LEGACY_KEYS)) {
        assert.strictEqual(s.getItem(newKey), 'v:' + oldKey);
    }
});

test('removes the legacy key after copying', () => {
    const s = fakeStorage({ 'cps-theme': 'dark' });
    migrateLocalStorage(s);
    assert.strictEqual(s.getItem('cps-theme'), null);
});

test('never overwrites a value already stored under the new name', () => {
    const s = fakeStorage({ 'cps-theme': 'dark', 'opencodeplug-theme': 'light' });
    migrateLocalStorage(s);
    assert.strictEqual(s.getItem('opencodeplug-theme'), 'light');
});

test('is idempotent and ignores missing keys', () => {
    const s = fakeStorage({ 'at-cps-radio-connection': '{"a":1}' });
    migrateLocalStorage(s);
    migrateLocalStorage(s);
    assert.strictEqual(s.getItem('opencodeplug-radio-connection'), '{"a":1}');
    assert.deepStrictEqual(s.keys(), ['opencodeplug-radio-connection']);
});

test('survives unavailable storage', () => {
    const broken = { getItem() { throw new Error('denied'); }, setItem() {}, removeItem() {} };
    assert.doesNotThrow(() => migrateLocalStorage(broken));
    assert.doesNotThrow(() => migrateLocalStorage(null));
});

console.log(passed + ' passed');
