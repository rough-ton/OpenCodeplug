#!/usr/bin/env node
/**
 * Behavior test for the Open File path in frontend/index.html: file text goes
 * through codeplugFile.parse and into stateManager.setActiveCodeplug, and
 * failures raise a toast without touching state. No dependencies:
 *
 *     node tests/open-file.test.js
 */
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync(__dirname + '/../frontend/index.html', 'utf8');
const start = html.indexOf('window.openCodeplugFile = function()');
const end = html.indexOf('// Start from an empty codeplug', start);
assert(start > 0 && end > start, 'openCodeplugFile not found in index.html');
const source = html.slice(start, end);

const codeplugFile = require('../frontend/js/codeplug-file.js');

function run(text, opts) {
    opts = opts || {};
    const toasts = [], calls = [];
    let input;
    const win = {
        confirmDiscardChanges: () => opts.confirm !== false,
        codeplugFile,
        stateManager: { setActiveCodeplug: async (cp, src) => { calls.push([cp, src]); } }
    };
    const sandbox = {
        window: win,
        cpsToast: (kind, title, msg) => toasts.push([kind, title, msg]),
        document: { createElement: () => (input = { click() {} }) }
    };
    vm.runInNewContext(source, sandbox);
    win.openCodeplugFile();
    if (!input) return Promise.resolve({ toasts, calls, opened: false });
    input.files = text === null ? [] : [{ text: async () => text }];
    input.onchange();
    return new Promise(r => setTimeout(() => r({ toasts, calls, opened: true }), 20));
}

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('ok - ' + name); }

(async () => {
    await test('does nothing when the user declines to discard changes', async () => {
        const r = await run('{}', { confirm: false });
        assert.strictEqual(r.opened, false);
    });

    await test('valid file loads into state with source "file"', async () => {
        const text = codeplugFile.serialize({ metadata: {}, common_settings: {}, digital: {}, analog: {}, other: {} });
        const r = await run(text);
        assert.strictEqual(r.calls.length, 1);
        assert.strictEqual(r.calls[0][1], 'file');
        assert.deepStrictEqual(r.toasts, []);
    });

    await test('malformed JSON toasts an error and leaves state alone', async () => {
        const r = await run('{ not json');
        assert.strictEqual(r.calls.length, 0);
        assert.strictEqual(r.toasts[0][0], 'danger');
        assert.strictEqual(r.toasts[0][1], 'Could not open file');
    });

    await test('wrong-shaped file is rejected before it replaces the codeplug', async () => {
        const r = await run(JSON.stringify({ metadata: [], digital: 'x' }));
        assert.strictEqual(r.calls.length, 0);
        assert.strictEqual(r.toasts[0][0], 'danger');
    });

    await test('cancelling the file dialog does nothing', async () => {
        const r = await run(null);
        assert.strictEqual(r.calls.length, 0);
        assert.deepStrictEqual(r.toasts, []);
    });

    console.log(passed + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
