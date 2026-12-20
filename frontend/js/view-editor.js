/**
 * Generic editor for the views listed in view-schemas.js.
 * attach(viewName, container) adds an Edit button to a loaded view. Editing works on a
 * copy of each section; Save writes the copy into the codeplug, Cancel drops it.
 * Rows can be added, deleted and moved up or down in lists that are not fixed, and slot numbers are renumbered 1..n.
 * Record numbers cannot be typed over.
 */
(function (root) {
    'use strict';

    var PAGE = 200;

    function fieldText(def, value) {
        if (value == null) return '';
        if (def.kind === 'intlist' || def.kind === 'csv') return Array.isArray(value) ? value.join(', ') : String(value);
        return String(value);
    }

    function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

    /** Records of a section: the array itself, or the single settings object as one record. */
    function recordsOf(section, draft) {
        return section.shape === 'array' ? draft : [draft];
    }

    /** Applies a parsed field value to a record, plus any derived fields the schema names. */
    function applyValue(def, record, value) {
        record[def.path] = value;
        if (def.sets && def.options) {
            Object.keys(def.sets).forEach(function (k) { record[k] = def.options.indexOf(value); });
        }
    }

    /** A blank record for an array section, numbered as the next slot. */
    function newRecord(section, rows) {
        var rec = {};
        section.fields.forEach(function (def) {
            if (def.readOnly) { rec[def.path] = ''; return; }
            switch (def.kind) {
                case 'text': rec[def.path] = def.nullable ? null : ''; break;
                case 'int': rec[def.path] = Math.min(Math.max(0, def.min), def.max); break;
                case 'intnull': rec[def.path] = null; break;
                case 'intor': rec[def.path] = def.word; break;
                case 'intlist': case 'csv': rec[def.path] = []; break;
                case 'select': rec[def.path] = def.nullable ? null : def.options[0]; break;
                case 'bool': rec[def.path] = false; break;
                default: rec[def.path] = null;
            }
        });
        if (!section.noNumber) rec.number = rows.length + 1;
        return rec;
    }

    /** Keeps slot numbers 1..n in order after a row is added or removed. */
    function renumber(section, rows) {
        if (section.noNumber) return;
        rows.forEach(function (r, i) { r.number = i + 1; });
    }

    var api = { newRecord: newRecord, renumber: renumber, fieldText: fieldText, applyValue: applyValue, recordsOf: recordsOf, PAGE: PAGE };

    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined' && module.exports) module.exports = api;
        return;
    }

    var state = null; /* { viewName, container, sections:[{section, original, draft}], errors:{} } */

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    }

    function isChanged() {
        if (!state) return false;
        return state.sections.some(function (s) {
            return JSON.stringify(s.draft) !== JSON.stringify(s.original);
        });
    }

    function updateButtons() {
        if (!state) return;
        var errs = Object.keys(state.errors).length;
        var changed = isChanged();
        state.saveBtn.disabled = errs > 0 || !changed;
        state.status.textContent = errs > 0 ? errs + ' field' + (errs === 1 ? ' has' : 's have') + ' errors'
            : (changed ? 'Unsaved changes' : '');
        state.status.className = 'm-l-sm ' + (errs > 0 ? 'text-danger' : 'text-muted');
    }

    function makeInput(def, record, errKey) {
        var cur = record[def.path];
        var input;

        if (def.readOnly) return el('span', 'text-muted', fieldText(def, cur));

        if (def.kind === 'bool') {
            input = el('input');
            input.type = 'checkbox';
            input.checked = !!cur;
            input.addEventListener('change', function () { applyValue(def, record, input.checked); updateButtons(); });
            return input;
        }

        if (def.kind === 'select') {
            input = el('select', 'form-control input-sm');
            var opts = def.options.slice();
            var hasCur = cur != null && cur !== '';
            if (hasCur && opts.map(String).indexOf(String(cur)) === -1) opts.unshift(cur);
            if (!hasCur) {
                var blank = el('option', null, '');
                blank.value = '';
                input.appendChild(blank);
            }
            opts.forEach(function (o) {
                var op = el('option', null, String(o));
                op.value = String(o);
                input.appendChild(op);
            });
            input.value = hasCur ? String(cur) : '';
            input.addEventListener('change', function () {
                var r = root.codeplugFile.parseField(def, input.value);
                if (r.ok) { applyValue(def, record, r.value); }
                else if (input.value === '') { return; }
                updateButtons();
            });
            return input;
        }

        input = el('input', 'form-control input-sm');
        input.type = 'text';
        input.value = fieldText(def, cur);
        input.addEventListener('input', function () {
            var r = root.codeplugFile.parseField(def, input.value);
            if (r.ok) {
                delete state.errors[errKey];
                input.style.borderColor = '';
                input.title = '';
                applyValue(def, record, r.value);
            } else {
                state.errors[errKey] = r.error;
                input.style.borderColor = '#d9534f';
                input.title = r.error;
            }
            updateButtons();
        });
        return input;
    }

    function renderObject(sec, idx, host) {
        var rec = sec.draft;
        var grid = el('div', 'row');
        sec.section.fields.forEach(function (def) {
            var col = el('div', 'col-sm-6 col-md-4 m-b-sm');
            col.appendChild(el('label', 'control-label', def.label));
            col.appendChild(makeInput(def, rec, idx + ':' + def.path));
            grid.appendChild(col);
        });
        host.appendChild(grid);
    }

    function renderArray(sec, idx, host) {
        var fields = sec.section.fields;
        var rows = sec.draft;
        var shown = 0;
        var query = '';
        var ids = new WeakMap(), nextId = 0;
        function rid(rec) { if (!ids.has(rec)) ids.set(rec, nextId++); return ids.get(rec); }
        var canEditRows = !sec.section.fixed;

        var search = el('input', 'form-control input-sm m-b-sm');
        search.type = 'text';
        search.placeholder = 'Filter rows';
        search.style.maxWidth = '260px';
        if (rows.length > 20) host.appendChild(search);

        var wrap = el('div', 'table-responsive');
        var table = el('table', 'table table-striped table-condensed');
        var head = el('tr');
        head.appendChild(el('th', null, '#'));
        fields.forEach(function (f) { head.appendChild(el('th', null, f.label)); });
        if (canEditRows) head.appendChild(el('th'));
        var thead = el('thead');
        thead.appendChild(head);
        table.appendChild(thead);
        var tbody = el('tbody');
        table.appendChild(tbody);
        wrap.appendChild(table);
        host.appendChild(wrap);
        var more = el('button', 'btn btn-default btn-sm');
        more.type = 'button';
        host.appendChild(more);
        var empty = el('p', 'text-muted', 'No rows in this list.');
        host.insertBefore(empty, wrap);
        var add = null;
        if (canEditRows) {
            add = el('button', 'btn btn-default btn-sm m-l-sm', 'Add row');
            add.type = 'button';
            host.appendChild(add);
        }

        function matches(rec) {
            if (!query) return true;
            return JSON.stringify(rec).toLowerCase().indexOf(query) !== -1;
        }

        function draw(reset, keep) {
            if (reset) { tbody.textContent = ''; shown = 0; }
            var added = 0, i = shown, limit = reset && keep ? Math.max(PAGE, keep) : PAGE;
            for (; i < rows.length && added < limit; i++) {
                const rec = rows[i];
                if (!matches(rec)) continue;
                var tr = el('tr');
                tr.appendChild(el('td', 'text-muted', rec.number != null ? rec.number : i + 1));
                fields.forEach(function (def) {
                    var td = el('td');
                    td.appendChild(makeInput(def, rec, idx + ':r' + rid(rec) + ':' + def.path));
                    tr.appendChild(td);
                });
                if (canEditRows) {
                    var tdDel = el('td');
                    tdDel.style.whiteSpace = 'nowrap';
                    [['\u2191', -1, 'Move up'], ['\u2193', 1, 'Move down']].forEach(function (m) {
                        var mv = el('button', 'btn btn-default btn-xs m-r-xs', m[0]);
                        mv.type = 'button';
                        mv.title = m[2];
                        mv.setAttribute('aria-label', m[2]);
                        mv.addEventListener('click', function () { moveRow(rec, m[1]); });
                        tdDel.appendChild(mv);
                    });
                    var del = el('button', 'btn btn-default btn-xs', 'Delete');
                    del.type = 'button';
                    del.addEventListener('click', function () { removeRow(rec); });
                    tdDel.appendChild(del);
                    tr.appendChild(tdDel);
                }
                tbody.appendChild(tr);
                added++;
            }
            shown = i;
            var left = rows.slice(shown).filter(matches).length;
            more.style.display = left > 0 ? '' : 'none';
            more.textContent = 'Show more (' + left + ' left)';
            empty.style.display = rows.length ? 'none' : '';
            if (add) {
                var max = sec.section.maxRows;
                add.disabled = !!max && rows.length >= max;
                add.title = add.disabled ? 'This list holds at most ' + max + ' rows' : '';
            }
        }

        function moveRow(rec, dir) {
            var from = rows.indexOf(rec), to = from + dir;
            /* with a filter on, swap with the next matching row */
            while (to >= 0 && to < rows.length && !matches(rows[to])) to += dir;
            if (from === -1 || to < 0 || to >= rows.length) return;
            rows.splice(from, 1);
            rows.splice(to, 0, rec);
            renumber(sec.section, rows);
            draw(true, Math.max(shown, to + 1));
            updateButtons();
        }

        function removeRow(rec) {
            var at = rows.indexOf(rec);
            if (at === -1) return;
            var prefix = idx + ':r' + rid(rec) + ':';
            Object.keys(state.errors).forEach(function (k) { if (k.indexOf(prefix) === 0) delete state.errors[k]; });
            rows.splice(at, 1);
            renumber(sec.section, rows);
            draw(true, shown);
            updateButtons();
        }

        if (add) add.addEventListener('click', function () {
            var max = sec.section.maxRows;
            if (max && rows.length >= max) return;
            rows.push(newRecord(sec.section, rows));
            query = '';
            search.value = '';
            draw(true, rows.length);
            updateButtons();
            var last = tbody.lastElementChild;
            if (last && last.scrollIntoView) last.scrollIntoView({ block: 'nearest' });
        });

        more.addEventListener('click', function () { draw(false); });
        search.addEventListener('input', function () { query = search.value.trim().toLowerCase(); draw(true); });
        draw(true);
    }

    function startEdit(viewName, container, readonlyHost, bar) {
        var cp = root.stateManager && root.stateManager.getActiveCodeplug();
        if (!cp) return;
        var schema = root.viewSchemas.VIEW_SCHEMAS[viewName];

        var panel = el('div', 'wrapper-md');
        state = { viewName: viewName, container: container, sections: [], errors: {}, panel: panel,
            readonlyHost: readonlyHost, bar: bar };

        schema.sections.forEach(function (section, idx) {
            var data = root.codeplugFile.getPath(cp, section.path);
            var box = el('div', 'm-b-md');
            box.appendChild(el('h4', 'font-thin', section.label));
            var ok = section.shape === 'array' ? Array.isArray(data) : (data && typeof data === 'object' && !Array.isArray(data));
            if (!ok) {
                box.appendChild(el('p', 'text-muted', 'Nothing to edit here. This section is not in the loaded codeplug.'));
                panel.appendChild(box);
                return;
            }
            var sec = { section: section, original: clone(data), draft: clone(data), oldNumbers: new WeakMap() };
            if (section.shape === 'array' && !section.noNumber) {
                sec.draft.forEach(function (rec, i) { sec.oldNumbers.set(rec, sec.original[i].number != null ? sec.original[i].number : i + 1); });
            }
            state.sections.push(sec);
            if (section.shape === 'array') renderArray(sec, idx, box); else renderObject(sec, idx, box);
            panel.appendChild(box);
        });

        var footer = el('div', 'm-t-md');
        state.saveBtn = el('button', 'btn btn-primary btn-sm', 'Save');
        state.saveBtn.type = 'button';
        var cancel = el('button', 'btn btn-default btn-sm m-l-sm', 'Cancel');
        cancel.type = 'button';
        state.status = el('span', 'm-l-sm text-muted');
        footer.appendChild(state.saveBtn);
        footer.appendChild(cancel);
        footer.appendChild(state.status);
        panel.appendChild(footer);

        state.saveBtn.addEventListener('click', save);
        cancel.addEventListener('click', function () { cancelEdit(); });

        readonlyHost.style.display = 'none';
        bar.style.display = 'none';
        container.insertBefore(panel, readonlyHost);
        updateButtons();
    }

    function endEdit() {
        if (!state) return;
        var s = state;
        state = null;
        if (s.panel.parentNode) s.panel.parentNode.removeChild(s.panel);
        s.readonlyHost.style.display = '';
        s.bar.style.display = '';
    }

    function cancelEdit() {
        if (!state) return;
        if (isChanged() && !window.confirm('Discard your changes to this view?')) return;
        endEdit();
    }

    /** { oldNumber: newNumber } for the rows that survive in a numbered list, or null. */
    function renumberMap(sec) {
        if (sec.section.shape !== 'array' || sec.section.noNumber) return null;
        var map = {};
        sec.draft.forEach(function (rec) {
            var old = sec.oldNumbers.get(rec);
            if (old != null) map[old] = rec.number;
        });
        return map;
    }

    function save() {
        if (!state || Object.keys(state.errors).length) return;
        var cp = root.stateManager.getActiveCodeplug();
        var viewName = state.viewName;
        var fixed = { remapped: 0, cleared: 0 };
        state.sections.forEach(function (s) {
            root.codeplugFile.setPath(cp, s.section.path, s.draft);
            var map = renumberMap(s);
            if (map && root.referenceFixer && root.referenceFixer.changes(map, s.original.length)) {
                var r = root.referenceFixer.fix(cp, s.section.path, map, s.original.length);
                fixed.remapped += r.remapped;
                fixed.cleared += r.cleared;
            }
        });
        endEdit();
        document.dispatchEvent(new CustomEvent('cps:codeplug-edited'));
        var note = fixed.remapped || fixed.cleared
            ? ' Updated ' + fixed.remapped + ' reference' + (fixed.remapped === 1 ? '' : 's') + (fixed.cleared ? ' and cleared ' + fixed.cleared + ' that pointed at deleted rows' : '') + '.'
            : '';
        if (root.cpsToast) root.cpsToast('success', 'Saved', 'Changes applied.' + note + ' Use File > Save to File to keep them.');
        if (typeof root.loadView === 'function') root.loadView(viewName);
    }

    function attach(viewName, container) {
        state = null;
        if (!root.viewSchemas || !root.codeplugFile) return;
        if (!root.viewSchemas.VIEW_SCHEMAS[viewName]) return;
        if (!root.stateManager || !root.stateManager.getActiveCodeplug()) return;

        var host = el('div', 'view-editor-readonly');
        while (container.firstChild) host.appendChild(container.firstChild);

        var bar = el('div', 'wrapper-md text-right');
        var btn = el('button', 'btn btn-primary btn-sm', 'Edit');
        btn.type = 'button';
        bar.appendChild(btn);
        container.appendChild(bar);
        container.appendChild(host);
        btn.addEventListener('click', function () { startEdit(viewName, container, host, bar); });
    }

    api.attach = attach;
    api.isEditing = function () { return !!state; };
    api.confirmLeave = function () {
        if (!state) return true;
        if (isChanged() && !window.confirm('You have unsaved edits in this view. Leave and discard them?')) return false;
        endEdit();
        return true;
    };
    root.viewEditor = api;
})(typeof window !== 'undefined' ? window : this);
