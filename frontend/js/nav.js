/**
 * Sidebar navigation.
 *
 * Markup lives in index.html (#cps-nav). Each link carries data-view, the same name
 * that loadView() takes. This file keeps the sidebar in step with the current view:
 *   - expandNavSection(view) opens the group that holds a view
 *   - setNavActive(view) marks the current link with aria-current="page"
 *   - item counts show how many records the loaded codeplug has
 *   - which groups are open is remembered between visits
 */
(function () {
  'use strict';

  var STORE_KEY = 'cps.nav.open';

  // Counts shown next to a link. Field names match the codeplug schema the dashboard reads.
  var COUNTS = {
    'channel':         function (cp) { return (cp.common_settings || {}).channels; },
    'zone':            function (cp) { return (cp.common_settings || {}).zones; },
    'scanlist':        function (cp) { return (cp.common_settings || {}).scan_lists; },
    'roaming-channel': function (cp) { return (cp.common_settings || {}).roaming_channels; },
    'roaming-zone':    function (cp) { return (cp.common_settings || {}).roaming_zones; },
    'fm':              function (cp) { return ((cp.common_settings || {}).fm || {}).channels; },
    'radio-id-list':   function (cp) { return (cp.digital || {}).radio_id_list; },
    'contacts':        function (cp) { return (cp.digital || {}).contacts; },
    'rx-group-list':   function (cp) { return (cp.digital || {}).rx_group_list; },
    'prefab-sms':      function (cp) { return (cp.digital || {}).prefabricated_sms; }
  };

  function nav() { return document.getElementById('cps-nav'); }

  function linkFor(view) {
    var root = nav();
    if (!root) return null;
    var links = root.querySelectorAll('[data-view]');
    for (var i = 0; i < links.length; i++) {
      if (links[i].getAttribute('data-view') === view) return links[i];
    }
    return null;
  }

  function readOpen() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function saveOpen() {
    var root = nav();
    if (!root) return;
    var open = [];
    root.querySelectorAll('details.cps-nav-group').forEach(function (d) {
      if (d.open) open.push(d.getAttribute('data-group'));
    });
    try { localStorage.setItem(STORE_KEY, JSON.stringify(open)); } catch (e) { /* storage unavailable */ }
  }

  function restoreOpen() {
    var root = nav();
    var stored = readOpen();
    if (!root || !stored) return;
    root.querySelectorAll('details.cps-nav-group').forEach(function (d) {
      d.open = stored.indexOf(d.getAttribute('data-group')) !== -1;
    });
  }

  // Open the group that holds this view (used on page load and on every navigation).
  window.expandNavSection = function (view) {
    var link = linkFor(view);
    var group = link && link.closest('details.cps-nav-group');
    if (group && !group.open) {
      // Opened for the current page, not by the user, so do not remember it.
      group.setAttribute('data-auto', '');
      group.open = true;
    }
  };

  // Mark the link for this view as the current page.
  window.setNavActive = function (view) {
    var root = nav();
    if (!root) return;
    root.querySelectorAll('[aria-current]').forEach(function (a) { a.removeAttribute('aria-current'); });
    var link = linkFor(view);
    if (!link) return;
    link.setAttribute('aria-current', 'page');
    if (link.scrollIntoView) link.scrollIntoView({ block: 'nearest' });
  };

  function updateCounts(cp) {
    var root = nav();
    if (!root) return;
    root.querySelectorAll('.cps-nav-count').forEach(function (el) {
      var view = el.getAttribute('data-count');
      var list = cp && COUNTS[view] ? COUNTS[view](cp) : null;
      el.textContent = Array.isArray(list) ? String(list.length) : '';
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var root = nav();
    if (!root) return;
    restoreOpen();
    root.addEventListener('toggle', function (e) {
      var group = e.target;
      if (group.hasAttribute && group.hasAttribute('data-auto')) {
        group.removeAttribute('data-auto');
        return;
      }
      saveOpen();
    }, true);
    document.addEventListener('stateManager:activeCodeplugChanged', function (e) {
      updateCounts(e.detail && e.detail.data && e.detail.data.codeplug);
    });
    if (window.stateManager && window.stateManager.getActiveCodeplug) {
      updateCounts(window.stateManager.getActiveCodeplug());
    }
  });
})();
