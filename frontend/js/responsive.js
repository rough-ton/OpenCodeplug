/**
 * Sidebar drawer for screens narrower than 992px.
 * The toggle, backdrop and open state live in index.html and responsive.css.
 */
(function () {
  'use strict';

  var MQ = window.matchMedia('(max-width: 991px)');

  function els() {
    return {
      toggle: document.getElementById('cps-nav-toggle'),
      filter: document.getElementById('cps-nav-filter')
    };
  }

  function isOpen() { return document.body.classList.contains('cps-nav-open'); }

  function setOpen(open, returnFocus) {
    var e = els();
    document.body.classList.toggle('cps-nav-open', open);
    if (e.toggle) {
      e.toggle.setAttribute('aria-expanded', String(open));
      e.toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    }
    if (open) {
      // Move focus into the drawer once it is visible: the filter box, or the first link.
      setTimeout(function () {
        var target = e.filter || document.querySelector('#cps-nav a[data-view]');
        if (target) target.focus();
      }, 0);
    }
    if (!open && returnFocus && e.toggle) e.toggle.focus();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var e = els();
    if (!e.toggle) return;

    e.toggle.addEventListener('click', function () { setOpen(!isOpen(), false); });

    var backdrop = document.getElementById('cps-nav-backdrop');
    if (backdrop) backdrop.addEventListener('click', function () { setOpen(false, true); });

    // Picking a page closes the drawer.
    var nav = document.getElementById('cps-nav');
    if (nav) {
      nav.addEventListener('click', function (ev) {
        if (MQ.matches && ev.target.closest && ev.target.closest('a[data-view]')) setOpen(false, false);
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && MQ.matches && isOpen()) setOpen(false, true);
    });

    // Back on a wide screen: reset the drawer state.
    var onChange = function () { if (!MQ.matches) setOpen(false, false); };
    if (MQ.addEventListener) MQ.addEventListener('change', onChange);
    else if (MQ.addListener) MQ.addListener(onChange);
  });
})();
