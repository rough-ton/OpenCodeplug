const assert = require('assert');
const ui = require('../frontend/js/edit-ui.js');
const fs = require('fs');
let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }

t('status text', () => {
    assert.strictEqual(ui.statusText(0, false), '');
    assert.strictEqual(ui.statusText(0, true), 'Unsaved changes');
    assert.strictEqual(ui.statusText(1, true), '1 field needs fixing');
    assert.strictEqual(ui.statusText(3, false), '3 fields need fixing');
});

t('messages and labels', () => {
    assert.deepStrictEqual(ui.LABELS, { edit: 'Edit', save: 'Save', cancel: 'Cancel' });
    assert.strictEqual(ui.discardMessage('this view'), 'Discard your changes to this view?');
    assert(ui.leaveMessage('this view').includes('unsaved edits in this view'));
    assert(ui.savedMessage('').endsWith('Use File > Save to File to keep them.'));
    assert(ui.savedMessage('Updated 2.').includes('Updated 2.'));
});

t('every edit flow uses the shared helpers, not its own wording', () => {
    ['frontend/js/view-editor.js', 'frontend/views/common-settings/channel.html'].forEach(f => {
        const src = fs.readFileSync(__dirname + '/../' + f, 'utf8');
        assert(!/window\.confirm\(\s*'(Discard|You have unsaved)/.test(src), f + ' has its own confirm text');
        assert(!/Changes applied\./.test(src), f + ' has its own saved text');
        assert(src.includes('editUi'), f + ' does not use editUi');
    });
});
console.log(n + ' passed');
