/**
 * Shared wording and behaviour for every edit flow in the app, so Edit, Save and Cancel
 * look and act the same in the view editor, the channel list and the channel dialog.
 *   Edit    starts editing a copy of the data.
 *   Save    applies the copy to the open codeplug. Nothing reaches disk until File > Save to File.
 *   Cancel  drops the copy and asks first when something changed.
 * Pure helpers are testable under Node. The toolbar and guard need a DOM.
 */
(function (root) {
    'use strict';

    var LABELS = { edit: 'Edit', save: 'Save', cancel: 'Cancel' };

    /** Status line next to Save and Cancel. */
    function statusText(errorCount, changed) {
        if (errorCount > 0) return errorCount + (errorCount === 1 ? ' field needs fixing' : ' fields need fixing');
        return changed ? 'Unsaved changes' : '';
    }

    function discardMessage(what) { return 'Discard your changes to ' + what + '?'; }
    function leaveMessage(what) { return 'You have unsaved edits in ' + what + '. Leave and discard them?'; }

    function savedMessage(extra) {
        return 'Changes applied.' + (extra ? ' ' + extra : '') + ' Use File > Save to File to keep them.';
    }

    var api = { LABELS: LABELS, statusText: statusText, discardMessage: discardMessage, leaveMessage: leaveMessage, savedMessage: savedMessage };

    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined' && module.exports) module.exports = api;
        return;
    }

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    /** Edit button for a page header. */
    api.editButton = function (onClick) {
        var b = el('button', 'btn btn-primary btn-sm', LABELS.edit);
        b.type = 'button';
        b.addEventListener('click', onClick);
        return b;
    };

    /**
     * Sticky toolbar shown while editing: title, Save, Cancel and a status line.
     * update(errorCount, changed) refreshes the status and the Save button.
     */
    api.createBar = function (opts) {
        var bar = el('div', 'cps-edit-bar');
        bar.style.cssText = 'position:sticky; top:0; z-index:20; display:flex; gap:8px; align-items:center;'
            + ' padding:8px 16px; background:var(--color-surface-light, #f4f7fb); border-bottom:1px solid var(--color-surface-border, #e0e6ef);';
        bar.appendChild(el('strong', null, 'Editing ' + opts.title));
        var spacer = el('span');
        spacer.style.flex = '1 1 auto';
        var status = el('span', 'text-muted');
        status.style.fontSize = '12px';
        status.setAttribute('role', 'status');
        var save = el('button', 'btn btn-primary btn-sm', LABELS.save);
        save.type = 'button';
        var cancel = el('button', 'btn btn-default btn-sm', LABELS.cancel);
        cancel.type = 'button';
        save.addEventListener('click', opts.onSave);
        cancel.addEventListener('click', opts.onCancel);
        bar.appendChild(spacer);
        bar.appendChild(status);
        bar.appendChild(save);
        bar.appendChild(cancel);
        return {
            el: bar,
            save: save,
            update: function (errorCount, changed) {
                save.disabled = errorCount > 0 || !changed;
                status.textContent = statusText(errorCount, changed);
                status.className = errorCount > 0 ? 'text-danger' : 'text-muted';
            }
        };
    };

    /* Only one edit can be open at a time. The open one registers here so that
       navigating away asks once, in the same words, whichever view is being edited. */
    var guard = null;
    api.setGuard = function (g) { guard = g; };   /* { what, changed(), discard() } */
    api.clearGuard = function () { guard = null; };
    api.isEditing = function () { return !!guard; };
    api.confirmLeave = function () {
        if (!guard) return true;
        if (guard.changed() && !window.confirm(leaveMessage(guard.what))) return false;
        guard.discard();
        guard = null;
        return true;
    };
    api.confirmDiscard = function (what) { return window.confirm(discardMessage(what)); };
    api.toastSaved = function (extra) {
        if (window.cpsToast) window.cpsToast('success', 'Saved', savedMessage(extra));
    };

    root.editUi = api;
})(typeof window !== 'undefined' ? window : this);
