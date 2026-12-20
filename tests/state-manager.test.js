#!/usr/bin/env node
/**
 * Checks for frontend/js/state-manager.js with a fake storage. No dependencies:
 *
 *     node tests/state-manager.test.js
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

function load(storage) {
    const win = { codeplugStorage: storage };
    const doc = new EventTarget();
    const sandbox = {
        window: win, document: doc, console: { log() {}, error() {}, warn() {} },
        EventTarget, CustomEvent, Event, setInterval, clearInterval, Date
    };
    vm.runInNewContext(
        fs.readFileSync(__dirname + '/../frontend/js/state-manager.js', 'utf8') +
        '\nwindow.StateManager = StateManager;', sandbox);
    return win.StateManager;
}

function fakeStorage(initial) {
    const calls = { set: [], drafts: 0 };
    return {
        calls,
        getActiveCodeplug: async () => initial.active || null,
        getAppState: async (k) => (initial.app || {})[k] || null,
        setActiveCodeplug: async (d, s) => { calls.set.push([d, s]); },
        getAllDrafts: async () => [],
        clearDraft: async () => { calls.drafts++; },
        saveDraft: async () => {}
    };
}

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('ok - ' + name); }

(async () => {
    await test('init loads active codeplug and merges saved preferences', async () => {
        const SM = load(fakeStorage({}));
        const st = fakeStorage({
            active: { data: { metadata: { a: 1 } }, timestamp: 't1' },
            app: { preferences: { autoSave: false, theme: 'dark' } }
        });
        const sm = new SM(st);
        await sm.init();
        assert.deepStrictEqual(sm.getActiveCodeplug(), { metadata: { a: 1 } });
        assert.strictEqual(sm.state.lastSaved, 't1');
        assert.strictEqual(sm.state.preferences.theme, 'dark');
        assert.strictEqual(sm.state.preferences.showAdvanced, false);
        assert.strictEqual(sm.autoSaveTimer, null);
        sm.destroy();
    });

    await test('init survives storage failure and falls back to defaults', async () => {
        const SM = load(fakeStorage({}));
        const st = fakeStorage({});
        st.getActiveCodeplug = async () => { throw new Error('boom'); };
        const sm = new SM(st);
        await sm.init();
        assert.strictEqual(sm.initialized, true);
        assert.strictEqual(sm.getActiveCodeplug(), null);
    });

    await test('markDirty sets the flag, counts, and emits stateChanged', async () => {
        const SM = load(fakeStorage({}));
        const sm = new SM(fakeStorage({}));
        const seen = [];
        sm.addEventListener('stateChanged', () => seen.push(1));
        assert.strictEqual(sm.isDirty(), false);
        sm.markDirty(); sm.markDirty();
        assert.strictEqual(sm.isDirty(), true);
        assert.strictEqual(sm.state.changeCount, 2);
        assert.strictEqual(seen.length, 2);
    });

    await test('saveToStorage refuses with no codeplug, clears dirty after a save', async () => {
        const SM = load(fakeStorage({}));
        const st = fakeStorage({});
        const sm = new SM(st);
        await assert.rejects(() => sm.saveToStorage(), /No active codeplug/);
        await sm.setActiveCodeplug({ x: 1 }, 'test');
        sm.markDirty();
        await sm.saveToStorage();
        assert.strictEqual(sm.isDirty(), false);
        assert.strictEqual(sm.state.changeCount, 0);
        assert.strictEqual(st.calls.set.length, 2);
        assert.strictEqual(st.calls.set[1][1], 'stateManager');
    });

    await test('setActiveCodeplug resets dirty state and rethrows storage errors', async () => {
        const SM = load(fakeStorage({}));
        const st = fakeStorage({});
        const sm = new SM(st);
        sm.markDirty();
        await sm.setActiveCodeplug({ y: 2 }, 'file');
        assert.strictEqual(sm.isDirty(), false);
        assert.deepStrictEqual(sm.getActiveCodeplug(), { y: 2 });
        st.setActiveCodeplug = async () => { throw new Error('disk full'); };
        await assert.rejects(() => sm.setActiveCodeplug({ z: 3 }), /disk full/);
        assert.deepStrictEqual(sm.getActiveCodeplug(), { y: 2 });
    });

    console.log(passed + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
