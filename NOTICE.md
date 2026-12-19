# Notices

OpenCodeplug is licensed under GPL-3.0-or-later (see `LICENSE`).

## Sources the protocol and memory layout come from

| Project | Licence | Use in OpenCodeplug |
|---|---|---|
| [anytone-flash-tools](https://github.com/reald/anytone-flash-tools) | GPL-2.0 (a `LICENSE` file with GPL version 2 text; the source files carry no "or later" notice) | Protocol facts (handshake sequence, memory map addresses) as documented by the project. No code is copied: a line comparison found no identical source lines, and the CTCSS table is the standard tone list. Credited in the headers of `frontend/js/anytone-client-pure.js`, `backend/radio-protocol.js` and `backend/anytone_server.py`. |
| [qdmr](https://github.com/hmatuschek/qdmr) | GPL-3.0 | Record layouts and offsets that the parsers follow. `tools/compare_memory_map.py` downloads qdmr headers at run time and does not bundle them. |
| [dmrconfig](https://github.com/OpenRTX/dmrconfig) | BSD-3-Clause, Copyright (C) 2018-2019, Serge Vakulenko KK6ABQ | Cross-check of field meanings only. |

## Bundled third-party assets

Fonts and icon licences are listed in `frontend/fonts/LICENSES.md`. Bootstrap and animate.css keep their own licences.

## Open question

anytone-flash-tools states GPL version 2 in its `LICENSE` file but does not say "or later" in its sources. OpenCodeplug contains no code copied from it, so GPL-3.0 should not conflict. The licence terms apply to code, not to facts about the radio. This was checked by a line comparison and is not legal advice. If the author confirms "or later", the question is closed. See issue 37.
