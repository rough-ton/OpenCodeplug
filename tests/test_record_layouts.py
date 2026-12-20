"""Tests for tools/compare_record_layouts.py. Run: python3 -m unittest tests/test_record_layouts.py

The qdmr tests read the headers from $QDMR_DIR, or download them at the pinned tag, and are
skipped when neither works.
"""
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import compare_record_layouts as crl  # noqa: E402
from compare_memory_map import DEFAULT_APP, DEFAULT_REF, CompareError  # noqa: E402

PRE_FIX = ROOT / "tests" / "fixtures" / "pre-fix"
HEADER = """
class Codeplug { public:
  class ThingElement { public:
    struct Offset: public Element::Offset {
      static constexpr unsigned int a() { return 0x0000; }
      static Bit b() { return {0x0008, 2}; }
      static constexpr unsigned int gone() { return 0x0010; }
      static constexpr unsigned int betweenThings() { return 0x0040; }
    };
  };
};
class Child { public:
  class ThingElement { public:
    struct Offset: public Codeplug::ThingElement::Offset {
      static constexpr unsigned int a() { return 0x0004; }  // moved
      static Bit gone() { return {0, 0}; }                  // removed
      // static constexpr unsigned int hidden() { return 0x0099; }
    };
  };
};
"""


class QdmrSideTests(unittest.TestCase):
    def layouts(self):
        raw = {}
        for owner, base, body in crl.offset_structs(HEADER):
            raw[owner] = (base, crl.parse_fields(body))
        return raw

    def test_offset_struct_is_tied_to_its_class(self):
        raw = self.layouts()
        self.assertEqual(sorted(raw), ["Child::ThingElement", "Codeplug::ThingElement"])
        self.assertEqual(raw["Child::ThingElement"][0], "Codeplug::ThingElement::Offset")

    def test_bit_fields_keep_their_byte_and_removed_fields_are_none(self):
        raw = self.layouts()
        self.assertEqual(raw["Codeplug::ThingElement"][1]["b"], (8, 2))
        self.assertIsNone(raw["Child::ThingElement"][1]["gone"])
        self.assertNotIn("hidden", raw["Child::ThingElement"][1])


class AppSideTests(unittest.TestCase):
    def reads(self, body, names=("d",), helpers=None):
        found, bad = crl.app_reads(body, list(names), helpers or {})
        return sorted(found), bad

    def test_multi_byte_read_counts_once_at_its_lowest_byte(self):
        self.assertEqual(self.reads("const x = d[20] | (d[21] << 8) | (d[22] << 16);")[0], [20])

    def test_adjacent_statements_stay_separate(self):
        self.assertEqual(self.reads("const a = d[12] | (d[13] << 8);\nconst b = d[14] | (d[15] << 8);")[0], [12, 14])

    def test_helper_calls_slices_and_loop_starts(self):
        body = "str(d, 15, 16); this._bcdToMHz(d, 4); d.subarray(0x20);\nfor (let i = 35; i < 51; i++) d[i];"
        self.assertEqual(self.reads(body)[0], [4, 15, 32, 35])

    def test_record_offset_variable_counts_as_zero(self):
        self.assertEqual(self.reads("const off = i * 32;\nd[off + 8]; d[off];")[0], [0, 8])

    def test_unreadable_index_is_reported(self):
        self.assertEqual(self.reads("d[Math.floor(i / 8)];")[1], [(1, "Math.floor(i / 8)")])


class AppVersusQdmrTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.layouts = crl.element_layouts(DEFAULT_REF, os.environ.get("QDMR_DIR"))
        except CompareError as err:
            if os.environ.get("REQUIRE_QDMR"):
                raise
            raise unittest.SkipTest("qdmr headers not available: %s" % err)

    def mismatches(self, path):
        rows = crl.compare(self.layouts, Path(path).read_text(encoding="utf-8"))
        return {r["record"]: sorted(m["offset"] for m in r["mismatches"]) for r in rows if r["mismatches"]}

    def test_current_app_has_no_unexplained_mismatch(self):
        self.assertEqual(self.mismatches(DEFAULT_APP), {})

    def test_every_allowed_read_is_still_needed(self):
        rows = crl.compare(self.layouts, DEFAULT_APP.read_text(encoding="utf-8"))
        self.assertEqual([r["stale_elsewhere"] for r in rows if r["stale_elsewhere"]], [])

    def test_before_the_channel_fix_the_channel_record_fails(self):
        # #33: bytes 0x16 to 0x17 (contact index) and 0x33 were read at the wrong place.
        found = self.mismatches(PRE_FIX / "pre-33.js")
        self.assertTrue({0x16, 0x17, 0x33} <= set(found.get("channel", [])), found)

    def test_before_the_record_audit_fix_the_other_records_fail(self):
        # #34: address book, 2-Tone, general settings and APRS were read at the wrong place.
        found = self.mismatches(PRE_FIX / "pre-34.js")
        for record in ("address book", "2-Tone settings", "general settings", "APRS settings"):
            self.assertIn(record, found)

    def test_a_missing_parser_stops_the_check(self):
        with self.assertRaises(CompareError):
            crl.compare(self.layouts, "class Empty {}")


if __name__ == "__main__":
    unittest.main()
