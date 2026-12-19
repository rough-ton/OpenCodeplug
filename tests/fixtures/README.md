# Fixtures

`sample-codeplug.json` is a made-up codeplug (fictional names and DMR ID) for checking the UI without a radio.
It is not served by the app. To load it, open the app, open the browser console, paste the file's JSON as `cp`,
then run:

    stateManager.setActiveCodeplug(cp, 'radio')
