/**
 * Tooltip behavior. One shared role="tooltip" element is shown for a help badge on hover
 * or keyboard focus and hidden on blur, mouse leave or Escape.
 * badge(text) makes a focusable "?" badge. watch(viewName, container) adds badges to the
 * labels of read-only views, matching header and label text to the view's schema labels.
 * Text lives in tooltips.js.
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined') return;

    var tip = null, owner = null, observer = null;

    function ensureTip() {
        if (tip) return tip;
        tip = document.createElement('div');
        tip.id = 'cps-tooltip';
        tip.className = 'cps-tooltip';
        tip.setAttribute('role', 'tooltip');
        tip.hidden = true;
        document.body.appendChild(tip);
        return tip;
    }

    function place(target) {
        var r = target.getBoundingClientRect();
        var w = Math.min(280, document.documentElement.clientWidth - 16);
        tip.style.maxWidth = w + 'px';
        tip.style.left = '0px';
        tip.style.top = '0px';
        var h = tip.offsetHeight, tw = tip.offsetWidth;
        var left = Math.max(8, Math.min(r.left + r.width / 2 - tw / 2, document.documentElement.clientWidth - tw - 8));
        var top = r.top - h - 8;
        if (top < 8) top = r.bottom + 8;
        tip.style.left = Math.round(left + window.pageXOffset) + 'px';
        tip.style.top = Math.round(top + window.pageYOffset) + 'px';
    }

    function show(target) {
        var text = target.getAttribute('data-tip');
        if (!text) return;
        ensureTip();
        owner = target;
        tip.textContent = text;
        tip.hidden = false;
        target.setAttribute('aria-describedby', tip.id);
        place(target);
    }

    function hide() {
        if (!tip || !owner) return;
        owner.removeAttribute('aria-describedby');
        owner = null;
        tip.hidden = true;
    }

    function badge(text, label) {
        var b = document.createElement('span');
        b.className = 'cps-help';
        b.tabIndex = 0;
        b.setAttribute('role', 'note');
        b.setAttribute('data-tip', text);
        b.setAttribute('aria-label', label ? 'Help for ' + label : 'Help');
        b.textContent = '?';
        return b;
    }

    document.addEventListener('mouseover', function (e) {
        var t = e.target.closest && e.target.closest('.cps-help');
        if (t) show(t);
    });
    document.addEventListener('mouseout', function (e) {
        var t = e.target.closest && e.target.closest('.cps-help');
        if (t && t !== document.activeElement) hide();
    });
    document.addEventListener('focusin', function (e) {
        var t = e.target.closest && e.target.closest('.cps-help');
        if (t) show(t);
    });
    document.addEventListener('focusout', function (e) {
        var t = e.target.closest && e.target.closest('.cps-help');
        if (t) hide();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    window.addEventListener('scroll', hide, true);

    function norm(s) {
        return String(s || '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/[:\s]+$/, '').replace(/\s+/g, ' ').trim();
    }

    function labelMap(viewName) {
        var schema = root.viewSchemas && root.viewSchemas.VIEW_SCHEMAS[viewName];
        var map = {};
        if (!schema) return map;
        schema.sections.forEach(function (s) {
            s.fields.forEach(function (f) {
                var key = norm(f.label);
                var text = root.tooltips.describe(viewName, f);
                if (!text) return;
                if (!(key in map)) { map[key] = { text: text, label: f.label, plain: root.tooltips.describe(viewName, f, true) }; }
                else if (map[key].text !== text) map[key].text = map[key].plain; /* same label, different limits: drop units and ranges */
            });
        });
        return map;
    }

    function decorate(container, map) {
        container.querySelectorAll('th, label, .control-label').forEach(function (n) {
            if (n.querySelector('.cps-help') || (n.nextSibling && n.nextSibling.classList && n.nextSibling.classList.contains('cps-help')) || n.children.length > 1) return;
            var hit = map[norm(n.textContent)];
            if (!hit) return;
            var b = badge(hit.text, hit.label);
            /* after a label, not inside it, so the badge is not part of the input's name */
            if (n.tagName === 'LABEL' || n.classList.contains('control-label')) n.parentNode.insertBefore(b, n.nextSibling);
            else n.appendChild(b);
        });
    }

    /** Adds badges to labels now and as the view fills in its data. */
    function watch(viewName, container) {
        if (observer) { observer.disconnect(); observer = null; }
        var map = labelMap(viewName);
        if (!Object.keys(map).length) return;
        var busy = false;
        function run() { busy = false; observer && observer.disconnect(); decorate(container, map); start(); }
        function start() { if (observer) observer.observe(container, { childList: true, subtree: true }); }
        observer = new MutationObserver(function () {
            if (busy) return;
            busy = true;
            setTimeout(run, 50);
        });
        decorate(container, map);
        start();
    }

    root.tooltipUi = { badge: badge, watch: watch, hide: hide };
})(window);
