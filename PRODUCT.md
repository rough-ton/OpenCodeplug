# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual licensed ham radio operators who program their own AnyTone handheld at home. They sit at a desktop or laptop with the radio on a USB cable and edit channels, zones, scan lists and contacts. Confirmed in the init interview (2026-12-19). No secondary audience is confirmed. Club or emergency-comms volunteers and dealers were offered and not chosen.

## Product Purpose

OpenCodeplug is a web customer programming software (CPS) for AnyTone radios. It reads a radio's memory over a serial connection in the browser, shows the codeplug in a web UI, and lets the user browse its settings. Reading from a radio works today. Writing back to the radio is planned and not finished.

## Positioning

It runs in the browser with no install. It talks to the radio over Web Serial, so it works on macOS, Linux and Windows without the official AnyTone CPS, which is Windows software. Confirmed as the main difference.

## Operating Context

- Chromium browsers on desktop only, because Web Serial is required: Chrome 89+, Edge 89+, Opera 75+ (as listed in the app's own help dialog). Firefox and Safari are not supported.
- The radio connects over USB. The page must be a secure context (HTTPS or localhost).
- The codeplug is kept in the browser: IndexedDB storage with a 30 second autosave.
- A Flask backend (`backend/`) can serve the UI and expose a serial API. The UI does not call that API today. It reads the radio directly over Web Serial.
- Shipped as a Docker image (`Dockerfile`). Host port 5002 maps to container port 5001.

## Capabilities and Constraints

- Supported radio: AT-D878UV. Other AnyTone models are planned after write support. No model list is committed.
- Views cover common settings (channels, zones, scan lists, roaming, FM, device info, alarms, APRS, GPS roaming and others), digital (contacts, radio IDs, RX groups, encryption codes, talk aliases) and analog (contacts, five-tone, two-tone, DTMF).
- Write to radio is not complete. Undecided: write scope and timing.
- Constraints: plain HTML, CSS and JS with Bootstrap 3 and no build step. Desktop-first, tablet usable, phones out of scope.
- Terminology to keep: codeplug, channel, zone, scan list, talk group, DMR ID, repeater offset.

## Brand Commitments

- Name: "OpenCodeplug". Brand assets: `assets/opencodeplug-brand-assets/` (served copies in `frontend/img/`).
- Binding constraint volunteered by the user: keep the current brand blue (`#3a7bd5`) and sidebar slate (`#2e3344`) as the starting palette, with a light default and the existing dark mode.

## Evidence on Hand

- Code and repository only. There are no screenshots, testimonials, user research or analytics. Do not invent any.
- The app's own browser-support table and README_V2_PROFESSIONAL.md describe intent. The README is marketing-style and overstates some features, so verify against the code.

## Product Principles

Proposed from the confirmed answers. Not yet confirmed by the user.

1. Nothing to install: opening the page and connecting a radio is the whole setup.
2. The user's codeplug stays on their machine until they choose to write it to a radio.
3. Say plainly what the app can and cannot do right now (supported browser, supported radio, read versus write).

## Accessibility & Inclusion

No formal standard is declared. The existing tokens in `frontend/css/improvements.css` target WCAG AA contrast, and the viewport no longer blocks zoom. Treat AA as the working bar until the user says otherwise.
