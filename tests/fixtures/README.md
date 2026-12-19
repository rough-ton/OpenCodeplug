# Fixtures

`sample-codeplug.json` is a made-up codeplug (fictional names and DMR ID) for checking the UI without a radio.
Load it in the browser console on a running app with:

    fetch('/path/to/sample-codeplug.json').then(r => r.json()).then(cp => stateManager.setActiveCodeplug(cp, 'radio'))

Or paste the JSON inline, as the Playwright checks do.
