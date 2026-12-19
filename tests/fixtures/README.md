# Fixtures

`sample-codeplug.json` is a made-up codeplug (fictional names and DMR ID) for checking the UI without a radio.
It is not served by the app. To load it, open the app, open the browser console, paste the file's JSON as `cp`,
then run:

    stateManager.setActiveCodeplug(cp, 'radio')

`pre-fix/` holds two old copies of `frontend/js/anytone-client-pure.js`, from before the record layout fixes:
`pre-33.js` is the parent of 093722a (channel records) and `pre-34.js` the parent of 189656e (address book, FM,
2-Tone, general settings, APRS, hot keys). `tests/test_record_layouts.py` checks that
`tools/compare_record_layouts.py` reports the shifted reads in both. Do not edit them or load them in the app.
