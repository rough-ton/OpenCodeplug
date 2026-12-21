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
