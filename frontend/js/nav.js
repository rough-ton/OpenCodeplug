/**
 * Sidebar navigation.
 *
 * Markup lives in index.html (#cps-nav). Each link carries data-view, the same name
 * that loadView() takes. This file keeps the sidebar in step with the current view:
 *   - expandNavSection(view) opens the group that holds a view
 *   - setNavActive(view) marks the current link with aria-current="page"
 *   - item counts show how many records the loaded codeplug has
 *   - which groups are open is remembered between visits
 *   - the filter box narrows the list by label; "/" focuses it, Enter opens the first match
 */
(function () {
  'use strict';

  var STORE_KEY = 'opencodeplug.nav.open';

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

  function writeOpen(list) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(list)); } catch (e) { /* storage unavailable */ }
  }

  function saveOpen() {
    var root = nav();
    if (!root) return;
    var open = [];
    root.querySelectorAll('details.cps-nav-group').forEach(function (d) {
      if (d.open) open.push(d.getAttribute('data-group'));
    });
    writeOpen(open);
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
      // Opened for the current page, not by the user, so it is not saved.
      group.open = true;
    }
  };

  // Mark the link for this view as the current page.
  window.setNavActive = function (view) {
    var root = nav();
    if (!root) return;
    root.querySelectorAll('[aria-current]').forEach(function (a) { a.removeAttribute('aria-current'); });
    var link = linkFor(view);
    if (!link) {
      document.dispatchEvent(new CustomEvent('cps:navigated', { detail: { view: view } }));
      return;
    }
    link.setAttribute('aria-current', 'page');
    // A filter that hides the current page would leave no highlighted link, so clear it.
    var filter = document.getElementById('cps-nav-filter');
    if (filter && filter.value) {
      filter.value = '';
      applyFilter('');
    }
    if (link.scrollIntoView) link.scrollIntoView({ block: 'nearest' });
    document.dispatchEvent(new CustomEvent('cps:navigated', { detail: { view: view } }));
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

  // ── Filter box ───────────────────────────────────────────────
  var savedOpen = null;  // open groups before filtering started

  function openGroups() {
    return Array.prototype.map.call(
      nav().querySelectorAll('details.cps-nav-group[open]'),
      function (d) { return d.getAttribute('data-group'); });
  }

  function applyFilter(raw) {
    var root = nav();
    var q = raw.trim().toLowerCase();
    var anyVisible = false;
    if (q && savedOpen === null) savedOpen = openGroups();

    var top = root.querySelector('.cps-nav-top');
    var topMatch = !q || 'dashboard'.indexOf(q) !== -1;
    top.hidden = !topMatch;
    if (topMatch) anyVisible = true;

    root.querySelectorAll('details.cps-nav-group').forEach(function (group) {
      var titleEl = group.querySelector('summary > span');
      var title = (titleEl ? titleEl.textContent : '').toLowerCase();
      var groupMatch = !!q && title.indexOf(q) !== -1;
      var shown = 0;
      group.querySelectorAll('.cps-nav-list li').forEach(function (li) {
        var labelEl = li.querySelector('.cps-nav-label');
        var label = (labelEl ? labelEl.textContent : '').toLowerCase();
        var match = !q || groupMatch || label.indexOf(q) !== -1;
        li.hidden = !match;
        if (match) shown++;
      });
      group.hidden = shown === 0;
      if (q && shown) group.open = true;
      if (shown) anyVisible = true;
    });

    document.getElementById('cps-nav-empty').hidden = anyVisible;

    if (!q && savedOpen !== null) {
      root.querySelectorAll('details.cps-nav-group').forEach(function (group) {
        group.open = savedOpen.indexOf(group.getAttribute('data-group')) !== -1;
      });
      savedOpen = null;
      var current = root.querySelector('[aria-current]');
      var currentGroup = current && current.closest('details.cps-nav-group');
      if (currentGroup) currentGroup.open = true;
    }
  }

  function firstVisibleLink() {
    var links = nav().querySelectorAll('[data-view]');
    for (var i = 0; i < links.length; i++) {
      if (!links[i].closest('[hidden]')) return links[i];
    }
    return null;
  }

  function initFilter() {
    var input = document.getElementById('cps-nav-filter');
    if (!input) return;

    input.addEventListener('input', function () { applyFilter(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (input.value) {
          input.value = '';
          applyFilter('');
        } else {
          input.blur();
        }
      } else if (e.key === 'Enter') {
        var link = firstVisibleLink();
        if (link && input.value.trim()) {
          var view = link.getAttribute('data-view');
          input.value = '';
          applyFilter('');
          if (typeof window.loadView === 'function') window.loadView(view);
        }
      } else if (e.key === 'ArrowDown') {
        var next = firstVisibleLink();
        if (next) {
          e.preventDefault();
          next.focus();
        }
      }
    });

    // "/" focuses the filter from anywhere that is not a text field.
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"], .modal.in')) return;
      if (getComputedStyle(input).visibility === 'hidden' || !input.offsetParent) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var root = nav();
    if (!root) return;
    restoreOpen();
    // Save open groups only when the user toggles one (click or Enter/Space on a summary).
    root.addEventListener('click', function (e) {
      var summary = e.target.closest && e.target.closest('summary');
      if (!summary) return;
      setTimeout(function () {
        if (savedOpen === null) {
          saveOpen();
          return;
        }
        // Filtering force-opens groups, so record only what the user chose, in the saved list.
        var group = summary.parentElement;
        var id = group.getAttribute('data-group');
        var at = savedOpen.indexOf(id);
        if (group.open && at === -1) savedOpen.push(id);
        if (!group.open && at !== -1) savedOpen.splice(at, 1);
        writeOpen(savedOpen);
      }, 0);
    });
    initFilter();
    document.addEventListener('stateManager:activeCodeplugChanged', function (e) {
      updateCounts(e.detail && e.detail.data && e.detail.data.codeplug);
    });
    if (window.stateManager && window.stateManager.getActiveCodeplug) {
      updateCounts(window.stateManager.getActiveCodeplug());
    }
  });
})();
