"""Pure helpers for the channel wizard location search. No network, no Flask, so they are unit-testable.

Airport data is OurAirports (public domain). Geocoding results are OpenStreetMap Nominatim.
"""
import csv
import io
import math

EARTH_RADIUS_KM = 6371.0088
KM_PER_MILE = 1.609344
MAX_RADIUS_KM = 2000
# What the AT-D878UV can receive: VHF 136-174 MHz and UHF 400-480 MHz.
RADIO_RANGES = ((136.0, 174.0), (400.0, 480.0))


def distance_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def radius_km(value, unit):
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise ValueError("radius must be a number")
    if unit not in ("km", "mi"):
        raise ValueError("unit must be km or mi")
    km = v * (KM_PER_MILE if unit == "mi" else 1)
    if not (0 < km <= MAX_RADIUS_KM):
        raise ValueError("radius must be above 0 and at most %d km" % MAX_RADIUS_KM)
    return km


def in_radio_range(mhz):
    return any(lo <= mhz <= hi for lo, hi in RADIO_RANGES)


def check_coordinates(lat, lon):
    if not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
        raise ValueError("latitude must be -90 to 90 and longitude -180 to 180")


def find_airports(airports_csv, frequencies_csv, lat, lon, radius):
    """Airports within `radius` km, nearest first, with the frequencies the radio can receive.

    Frequencies outside the radio's range (most aircraft voice is 118-136 MHz) are counted in
    `omitted_out_of_range` and not listed. Closed airports are skipped.
    """
    check_coordinates(lat, lon)
    freqs = {}
    omitted_by_airport = {}
    omitted = 0
    for row in csv.DictReader(io.StringIO(frequencies_csv)):
        try:
            mhz = float(row["frequency_mhz"])
        except (TypeError, ValueError, KeyError):
            continue
        ident = row.get("airport_ident", "")
        if in_radio_range(mhz):
            freqs.setdefault(ident, []).append(
                {"type": row.get("type", ""), "description": row.get("description", ""), "frequency_mhz": mhz})
        else:
            omitted_by_airport[ident] = omitted_by_airport.get(ident, 0) + 1

    found = []
    for row in csv.DictReader(io.StringIO(airports_csv)):
        if row.get("type") == "closed":
            continue
        try:
            alat, alon = float(row["latitude_deg"]), float(row["longitude_deg"])
        except (TypeError, ValueError, KeyError):
            continue
        d = distance_km(lat, lon, alat, alon)
        if d > radius:
            continue
        ident = row["ident"]
        omitted += omitted_by_airport.get(ident, 0)
        found.append({
            "ident": ident, "name": row.get("name", ""), "type": row.get("type", ""),
            "municipality": row.get("municipality", ""), "country": row.get("iso_country", ""),
            "lat": alat, "lon": alon, "distance_km": round(d, 1),
            "frequencies": freqs.get(ident, []),
        })
    found.sort(key=lambda a: a["distance_km"])
    return {"airports": found, "omitted_out_of_range": omitted}


def clean_query(q):
    q = " ".join((q or "").split())
    if not q or len(q) > 200:
        raise ValueError("search text must be 1 to 200 characters")
    return q


def parse_geocode(raw):
    out = []
    for item in raw if isinstance(raw, list) else []:
        try:
            out.append({"name": str(item["display_name"]), "lat": float(item["lat"]), "lon": float(item["lon"])})
        except (KeyError, TypeError, ValueError):
            continue
    return out


US_FIPS = {
    "AL": "01", "AK": "02", "AZ": "04", "AR": "05", "CA": "06", "CO": "08", "CT": "09", "DE": "10", "DC": "11",
    "FL": "12", "GA": "13", "HI": "15", "ID": "16", "IL": "17", "IN": "18", "IA": "19", "KS": "20", "KY": "21",
    "LA": "22", "ME": "23", "MD": "24", "MA": "25", "MI": "26", "MN": "27", "MS": "28", "MO": "29", "MT": "30",
    "NE": "31", "NV": "32", "NH": "33", "NJ": "34", "NM": "35", "NY": "36", "NC": "37", "ND": "38", "OH": "39",
    "OK": "40", "OR": "41", "PA": "42", "RI": "44", "SC": "45", "SD": "46", "TN": "47", "TX": "48", "UT": "49",
    "VT": "50", "VA": "51", "WA": "53", "WV": "54", "WI": "55", "WY": "56",
}
REPEATER_MODES = ("analog", "DMR")


def repeater_query(country_code, iso_region, country_name):
    """RepeaterBook query parameters for a place: a state_id (FIPS) in the US, the country elsewhere."""
    if (country_code or "").lower() == "us":
        fips = US_FIPS.get((iso_region or "").split("-")[-1].upper())
        if not fips:
            raise ValueError("The US state could not be worked out for this location")
        return {"state_id": fips}
    if not country_name:
        raise ValueError("The country could not be worked out for this location")
    return {"country": country_name}


def _num(row, *names):
    for n in names:
        v = row.get(n)
        try:
            if v not in (None, ""):
                return float(v)
        except (TypeError, ValueError):
            pass
    return None


def _yes(row, *names):
    return any(str(row.get(n, "")).strip().lower() in ("yes", "true", "1") for n in names)


def find_repeaters(rows, lat, lon, radius, mode):
    """Repeaters within `radius` km, nearest first, from RepeaterBook export rows.

    mode is 'analog' or 'DMR'. Off-air repeaters are skipped. Rows with no coordinates and repeaters
    whose frequencies the radio cannot use are counted, not listed. Key names follow RepeaterBook's
    field labels and are looked up leniently.
    """
    check_coordinates(lat, lon)
    if mode not in REPEATER_MODES:
        raise ValueError("mode must be analog or DMR")
    out, no_loc, out_of_range = [], 0, 0
    for row in rows if isinstance(rows, list) else []:
        if "off" in str(row.get("Operational Status", "")).lower():
            continue
        is_dmr = _yes(row, "DMR", "DMR Capable")
        if mode == "DMR" and not is_dmr:
            continue
        if mode == "analog" and not _yes(row, "FM Analog", "Analog Capable"):
            continue
        out_f, in_f = _num(row, "Frequency"), _num(row, "Input Freq", "Input Frequency")
        if out_f is None:
            continue
        if in_f is None:
            in_f = out_f
        rlat, rlon = _num(row, "Lat", "Latitude"), _num(row, "Long", "Lng", "Longitude")
        if rlat is None or rlon is None:
            no_loc += 1
            continue
        d = distance_km(lat, lon, rlat, rlon)
        if d > radius:
            continue
        if not (in_radio_range(out_f) and in_radio_range(in_f)):
            out_of_range += 1
            continue
        cc = _num(row, "DMR Color Code")
        out.append({
            "callsign": str(row.get("Callsign", "")), "city": str(row.get("Nearest City", "")),
            "frequency_mhz": out_f, "input_mhz": in_f, "tone": str(row.get("PL", "") or ""),
            "color_code": int(cc) if cc is not None and 0 <= cc <= 15 else None,
            "distance_km": round(d, 1), "lat": rlat, "lon": rlon,
        })
    out.sort(key=lambda r: r["distance_km"])
    return {"repeaters": out, "omitted_no_location": no_loc, "omitted_out_of_range": out_of_range}
