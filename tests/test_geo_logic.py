"""Tests for backend/geo_logic.py. Run: python3 -m unittest tests/test_geo_logic.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
import geo_logic as g  # noqa: E402

AIRPORTS = (
    '"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","continent","iso_country",'
    '"iso_region","municipality","scheduled_service","icao_code","iata_code","gps_code","local_code",'
    '"home_link","wikipedia_link","keywords"\n'
    '1,"CYYJ","medium_airport","Victoria Intl",48.6469,-123.426,63,"NA","CA","CA-BC","Victoria","yes","CYYJ","YYJ","CYYJ",,,,\n'
    '2,"CYVR","large_airport","Vancouver Intl",49.1939,-123.184,14,"NA","CA","CA-BC","Vancouver","yes","CYVR","YVR","CYVR",,,,\n'
    '3,"KJFK","large_airport","John F Kennedy",40.6398,-73.7789,13,"NA","US","US-NY","New York","yes","KJFK","JFK","KJFK",,,,\n'
    '4,"XX1","closed","Gone Field",48.65,-123.4,0,"NA","CA","CA-BC","Victoria","no",,,,,,,\n'
)
FREQS = (
    '"id","airport_ref","airport_ident","type","description","frequency_mhz"\n'
    '10,1,"CYYJ","ATIS","Victoria ATIS",127.15\n'
    '11,1,"CYYJ","GND","Victoria Ground",121.9\n'
    '12,1,"CYYJ","MISC","Odd ramp",136.5\n'
    '13,2,"CYVR","TWR","Vancouver Tower",118.7\n'
    '14,2,"CYVR","OPS","Company ops",151.625\n'
    '15,2,"CYVR","BAD","No freq",\n'
)


class Haversine(unittest.TestCase):
    def test_zero(self):
        self.assertEqual(g.distance_km(48.0, -123.0, 48.0, -123.0), 0)

    def test_victoria_to_vancouver(self):
        d = g.distance_km(48.6469, -123.426, 49.1939, -123.184)
        self.assertAlmostEqual(d, 64.0, delta=3)


class Radius(unittest.TestCase):
    def test_units(self):
        self.assertAlmostEqual(g.radius_km(10, "km"), 10)
        self.assertAlmostEqual(g.radius_km(10, "mi"), 16.09344)

    def test_rejects_bad_input(self):
        for bad in [(0, "km"), (-1, "km"), (10, "furlong"), ("x", "km"), (2001, "km")]:
            with self.assertRaises(ValueError):
                g.radius_km(*bad)


class RadioRange(unittest.TestCase):
    def test_edges(self):
        self.assertTrue(g.in_radio_range(136.0))
        self.assertTrue(g.in_radio_range(174.0))
        self.assertTrue(g.in_radio_range(446.0))
        self.assertFalse(g.in_radio_range(135.975))
        self.assertFalse(g.in_radio_range(121.5))
        self.assertFalse(g.in_radio_range(300.0))
        self.assertFalse(g.in_radio_range(480.1))


class Airports(unittest.TestCase):
    def search(self, lat, lon, r):
        return g.find_airports(AIRPORTS, FREQS, lat, lon, r)

    def test_nearest_first_and_within_radius(self):
        res = self.search(48.6469, -123.426, 100)
        self.assertEqual([a["ident"] for a in res["airports"]], ["CYYJ", "CYVR"])
        self.assertEqual(res["airports"][0]["distance_km"], 0)

    def test_small_radius_and_closed_skipped(self):
        res = self.search(48.6469, -123.426, 5)
        self.assertEqual([a["ident"] for a in res["airports"]], ["CYYJ"])

    def test_out_of_range_frequencies_counted_not_listed(self):
        res = self.search(48.6469, -123.426, 5)
        freqs = [f["frequency_mhz"] for f in res["airports"][0]["frequencies"]]
        self.assertEqual(freqs, [136.5])
        self.assertEqual(res["omitted_out_of_range"], 2)

    def test_airport_with_no_usable_frequency_has_empty_list(self):
        res = self.search(49.1939, -123.184, 5)
        self.assertEqual([f["frequency_mhz"] for f in res["airports"][0]["frequencies"]], [151.625])
        self.assertEqual(res["omitted_out_of_range"], 1)

    def test_bad_coordinates(self):
        with self.assertRaises(ValueError):
            g.find_airports(AIRPORTS, FREQS, 91, 0, 10)
        with self.assertRaises(ValueError):
            g.find_airports(AIRPORTS, FREQS, 0, 181, 10)


class Geocode(unittest.TestCase):
    def test_parse_nominatim(self):
        raw = [{"display_name": "Victoria, BC, Canada", "lat": "48.4284207", "lon": "-123.3656444", "extra": 1}]
        self.assertEqual(g.parse_geocode(raw), [{"name": "Victoria, BC, Canada", "lat": 48.4284207, "lon": -123.3656444}])

    def test_skips_malformed(self):
        self.assertEqual(g.parse_geocode([{"display_name": "x"}, {"lat": "a", "lon": "b", "display_name": "y"}]), [])

    def test_query_validation(self):
        self.assertEqual(g.clean_query("  Victoria,  BC "), "Victoria, BC")
        for bad in ["", "   ", "x" * 201]:
            with self.assertRaises(ValueError):
                g.clean_query(bad)


if __name__ == "__main__":
    unittest.main()


RB = [
    {"Callsign": "W7AAA", "Frequency": "146.960000", "Input Freq": "146.360000", "PL": "100.0", "Nearest City": "Seattle",
     "Lat": "47.6", "Long": "-122.3", "Operational Status": "On-air", "FM Analog": "Yes", "DMR": "No"},
    {"Callsign": "W7BBB", "Frequency": "444.100", "Input Freq": "449.100", "PL": "", "Nearest City": "Tacoma",
     "Lat": "47.25", "Long": "-122.44", "Operational Status": "On-air", "FM Analog": "No", "DMR": "Yes",
     "DMR Color Code": "1"},
    {"Callsign": "W7OFF", "Frequency": "147.000", "Input Freq": "147.600", "Lat": "47.6", "Long": "-122.3", "Operational Status": "Off-air"},
    {"Callsign": "W7FAR", "Frequency": "147.000", "Input Freq": "147.600", "Lat": "40.0", "Long": "-100.0", "Operational Status": "On-air", "FM Analog": "Yes"},
    {"Callsign": "W7NOLOC", "Frequency": "147.000", "Input Freq": "147.600", "Operational Status": "On-air", "FM Analog": "Yes"},
    {"Callsign": "W7HF", "Frequency": "29.6", "Input Freq": "29.5", "Lat": "47.6", "Long": "-122.3", "Operational Status": "On-air", "FM Analog": "Yes"},
]


class Repeaters(unittest.TestCase):
    def test_analog_within_radius_sorted(self):
        res = g.find_repeaters(RB, 47.6, -122.3, 100, "analog")
        self.assertEqual([r["callsign"] for r in res["repeaters"]], ["W7AAA"])
        r = res["repeaters"][0]
        self.assertEqual((r["frequency_mhz"], r["input_mhz"], r["tone"]), (146.96, 146.36, "100.0"))

    def test_dmr(self):
        res = g.find_repeaters(RB, 47.6, -122.3, 100, "DMR")
        self.assertEqual([r["callsign"] for r in res["repeaters"]], ["W7BBB"])
        self.assertEqual(res["repeaters"][0]["color_code"], 1)

    def test_skips_off_air_no_location_and_out_of_range(self):
        res = g.find_repeaters(RB, 47.6, -122.3, 5000, "analog")
        calls = [r["callsign"] for r in res["repeaters"]]
        self.assertNotIn("W7OFF", calls)
        self.assertNotIn("W7NOLOC", calls)
        self.assertNotIn("W7HF", calls)
        self.assertEqual(res["omitted_out_of_range"], 1)
        self.assertEqual(res["omitted_no_location"], 1)

    def test_unknown_mode(self):
        with self.assertRaises(ValueError):
            g.find_repeaters(RB, 47.6, -122.3, 10, "p25")

    def test_query_us_state_uses_fips(self):
        self.assertEqual(g.repeater_query("us", "US-WA", "United States"), {"state_id": "53"})
        self.assertEqual(g.repeater_query("us", "US-DC", "United States"), {"state_id": "11"})

    def test_query_other_country_uses_country_name(self):
        self.assertEqual(g.repeater_query("ca", "CA-BC", "Canada"), {"country": "Canada"})

    def test_query_us_unknown_region_fails(self):
        with self.assertRaises(ValueError):
            g.repeater_query("us", "US-ZZ", "United States")
