<p align="center">
  <img src="assets/ham-radio-horizons.png" alt="OpenCodeplug: Ham Radio Horizons" width="100%">
</p>

# OpenCodeplug

[![Build Image](https://github.com/rough-ton/OpenCodeplug/actions/workflows/image.yml/badge.svg)](https://github.com/rough-ton/OpenCodeplug/actions/workflows/image.yml)
[![License: GPL v3+](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/rough-ton/OpenCodeplug)](https://github.com/rough-ton/OpenCodeplug/releases)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-support%20this%20project-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/mikeroughton)

OpenCodeplug is free, open source software for reading the codeplug (the full configuration) from an AnyTone AT-D878UV DMR radio over USB. A Python backend implements the radio's serial protocol, decodes the memory dump into structured JSON, and serves a web interface for browsing channels, contacts, zones and settings. Writing a codeplug back to the radio is planned but not built yet.

<p>
  <script type='text/javascript' src='https://storage.ko-fi.com/cdn/widget/Widget_2.js'></script><script type='text/javascript'>kofiwidget2.init('Support me on Ko-fi', '#72a4f2', 'Z5V52C7LZU');kofiwidget2.draw();</script> 
</p>

## Features

- Complete codeplug read: channels, digital contacts (up to 10,000), zones, scan lists and general settings
- Structured JSON output, saved automatically with a timestamp
- Web interface with live progress, automatic serial port detection and session logging
- Load and save codeplug JSON files
- Record layouts checked against [qdmr](https://github.com/hmatuschek/qdmr) offsets and a D878UVII (see [issue #40](https://github.com/rough-ton/OpenCodeplug/issues/40) for what is not covered yet)
- Docker image published to GHCR

Not built yet: writing to the radio (the Write button is disabled, see [issue #39](https://github.com/rough-ton/OpenCodeplug/issues/39)), codeplug editing, and other radio models.

## Prerequisites

- Python 3.11 or newer (the Docker image uses 3.11) with `pip`
- An AnyTone AT-D878UV and a USB programming cable
- On Linux, membership of the `dialout` group for serial access
- Optional: Docker, and Node.js for the JavaScript tests

## Installation

```bash
git clone https://github.com/rough-ton/OpenCodeplug.git
cd OpenCodeplug
pip3 install -r requirements.txt
```

## Usage

Start the backend and web interface:

```bash
./start_opencodeplug.sh
# or manually
cd backend && python3 anytone_server.py
```

Open http://localhost:5001, then:

1. Power on the radio and connect the USB cable.
2. Choose "Professional Radio Read" in the Program menu.
3. Watch the progress modal, then browse the codeplug.
4. Click "Disconnect Radio" when done.

A read leaves the radio in PC Mode. It restarts after a write or after Disconnect Radio.

Run with Docker:

```bash
docker compose up -d --build
```

The compose file maps host port 5002 to the container's 5001. Pass the serial device through to the container if you want to read a radio from it.

## Configuration

| Setting | Default | Purpose |
|---|---|---|
| `FLASK_HOST` | `127.0.0.1` | Interface the server binds to. The Docker image sets `0.0.0.0`. |

Saved codeplugs are written to `backend/codeplugs/` (the `codeplugs` volume in Docker).

`backend/anytone_server.py` and `backend/radio_server.py` both use port 5001. Run only one at a time. `anytone_server.py` is the one that serves the web interface.

## Project structure

```
backend/     Flask server, radio protocol and parsers
frontend/    Web interface (HTML, JS, CSS, fonts)
tests/       Python and JavaScript tests
tools/       Scripts that compare record layouts with qdmr
Dockerfile, docker-compose.yml, .github/workflows/
```

## Development

There is no build step for the frontend, and no linter is configured yet.

```bash
# Python tests
python3 -m unittest tests/test_record_layouts.py

# JavaScript parser tests (no dependencies)
node tests/protocol-parsers.test.js
node tests/storage-migration.test.js

# Build the container image
docker build -t opencodeplug .
```

The application version lives in `frontend/js/version.js`. CI bumps the patch number on each build of `main`.

## Contributing

Issues and pull requests are welcome. Please:

1. Open an issue first for anything larger than a small fix.
2. Branch from `main` (one branch per change) and keep pull requests small.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
4. Add or update tests, and run the test commands above before opening the pull request.
5. Test changes that touch radio I/O on real hardware where you can, and say what you tested.

## Support the project

OpenCodeplug is built and maintained in spare time. If it is useful to you, you can support it on Ko-fi:

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-mikeroughton-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/mikeroughton)

## Licence and credits

OpenCodeplug is licensed under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE). Third-party sources, their licences and how this project uses them are listed in [NOTICE.md](NOTICE.md).

Protocol and memory layout facts come from [anytone-flash-tools](https://github.com/reald/anytone-flash-tools) and [qdmr](https://github.com/hmatuschek/qdmr).
