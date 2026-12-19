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

  // Page areas behind the drawer: made inert while it is open so Tab cannot reach them.
  function setBehindInert(inert) {
    ['content'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.inert = inert;
    });
    var footer = document.querySelector('.app-footer');
    if (footer) footer.inert = inert;
  }

  function setOpen(open, returnFocus, byKeyboard) {
    var e = els();
    document.body.classList.toggle('cps-nav-open', open);
    setBehindInert(open);
    if (e.toggle) {
      e.toggle.setAttribute('aria-expanded', String(open));
      e.toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    }
    if (open) {
      // Move focus into the drawer once it is visible. The filter box takes focus only for
      // keyboard users, so a tap on a phone does not pop up the on-screen keyboard.
      setTimeout(function () {
        var target = (byKeyboard && e.filter) || document.querySelector('#cps-nav a[data-view]');
        if (target) target.focus();
      }, 0);
    }
    if (!open && returnFocus && e.toggle) e.toggle.focus();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var e = els();
    if (!e.toggle) return;

    // detail is 0 when the click came from the keyboard (Enter or Space).
    e.toggle.addEventListener('click', function (ev) { setOpen(!isOpen(), false, ev.detail === 0); });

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
