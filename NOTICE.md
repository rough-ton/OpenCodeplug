# Notices

AT CPS is licensed under GPL-3.0-or-later (see `LICENSE`).

## Sources the protocol and memory layout come from

| Project | Licence | Use in AT CPS |
|---|---|---|
| [anytone-flash-tools](https://github.com/reald/anytone-flash-tools) | GPL-2.0 (a `LICENSE` file with GPL version 2 text; the source files carry no "or later" notice) | Serial protocol sequences, memory map and CTCSS table. Credited in the headers of `frontend/js/anytone-client-pure.js`, `backend/radio-protocol.js` and `backend/anytone_server.py`. |
| [qdmr](https://github.com/hmatuschek/qdmr) | GPL-3.0 | Record layouts and offsets that the parsers follow. `tools/compare_memory_map.py` downloads qdmr headers at run time and does not bundle them. |
| [dmrconfig](https://github.com/OpenRTX/dmrconfig) | BSD-3-Clause, Copyright (C) 2018-2019, Serge Vakulenko KK6ABQ | Cross-check of field meanings only. |

## Bundled third-party assets

Fonts and icon licences are listed in `frontend/fonts/LICENSES.md`. Bootstrap and animate.css keep their own licences.

## Open question

anytone-flash-tools states GPL version 2 in its `LICENSE` file but does not say "or later" in its sources. Combining its derived code under GPL-3.0 is only clearly valid if "or later" applies. Until the author confirms, treat this as unresolved. See issue 37.
