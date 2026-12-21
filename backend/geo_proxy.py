"""Small proxy for the channel wizard: geocoding and airport lookups.

The browser only talks to this server (the page's CSP allows no other origin). Data sources:
  Nominatim (OpenStreetMap) for city lookups: max 1 request a second, send a User-Agent, results are
    ODbL licensed. https://operations.osmfoundation.org/policies/nominatim/
  OurAirports for airports and frequencies: public domain. https://ourairports.com/data/
  RepeaterBook export API for repeaters, under the user's own app token (rbuapp_...). The token comes
    in the X-RB-App-Token header of each request, is forwarded once and never stored or logged, and
    repeater data is never cached or written to disk. The User-Agent needs a contact address that
    the operator sets in REPEATERBOOK_CONTACT. https://www.repeaterbook.com/wiki/doku.php?id=api
"""
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from flask import Blueprint, jsonify, request

import geo_logic

logger = logging.getLogger(__name__)
geo = Blueprint("geo", __name__)

USER_AGENT = "OpenCodeplug-channel-wizard"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE = "https://nominatim.openstreetmap.org/reverse"
REPEATERBOOK = "https://www.repeaterbook.com/api/export.php"
AIRPORTS_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
FREQUENCIES_URL = "https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv"
CACHE_DIR = os.environ.get("GEO_CACHE_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "codeplugs", ".geo-cache"))
CACHE_SECONDS = 24 * 3600
TIMEOUT = 20

_lock = threading.Lock()
_last_nominatim = 0.0
_geocode_cache = {}


def _fetch(url, accept):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:  # nosec: fixed https URLs above
        return resp.read().decode("utf-8")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _repeaterbook_get(params, token):
    contact = os.environ.get("REPEATERBOOK_CONTACT", "").strip()
    if not contact:
        raise _Unavailable("Repeater search is not set up on this server (REPEATERBOOK_CONTACT is empty).")
    url = REPEATERBOOK + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={
        "User-Agent": "OpenCodeplug/1.0 (%s)" % contact, "Accept": "application/json", "X-RB-App-Token": token})
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=TIMEOUT) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise _Unavailable("RepeaterBook asked us to slow down. Try again in %s seconds." % (e.headers.get("Retry-After") or "a few"), 429)
        if e.code in (401, 403):
            raise _Unavailable("RepeaterBook rejected the token. Check it, its scope and that it has not been revoked.", 401)
        raise _Unavailable("RepeaterBook returned an error (%d)." % e.code, 502)
    except (urllib.error.URLError, OSError, TimeoutError, ValueError):
        raise _Unavailable("RepeaterBook could not be reached.", 502)
    return body.get("results", []) if isinstance(body, dict) else body


class _Unavailable(Exception):
    def __init__(self, message, status=503):
        super().__init__(message)
        self.status = status


def _cached_file(name, url):
    """Download a data file at most once a day. Falls back to a stale copy if the download fails."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    path = os.path.join(CACHE_DIR, name)
    fresh = os.path.exists(path) and time.time() - os.path.getmtime(path) < CACHE_SECONDS
    if not fresh:
        try:
            data = _fetch(url, "text/csv")
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                fh.write(data)
            os.replace(tmp, path)
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            logger.warning("Download of %s failed: %s", name, e)
            if not os.path.exists(path):
                raise
    with open(path, encoding="utf-8") as fh:
        return fh.read()


@geo.route("/api/geo/geocode", methods=["GET"])
def geocode():
    global _last_nominatim
    try:
        q = geo_logic.clean_query(request.args.get("q"))
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    key = q.lower()
    with _lock:
        hit = _geocode_cache.get(key)
        if hit and time.time() - hit[0] < CACHE_SECONDS:
            return jsonify({"results": hit[1]})
        wait = 1.1 - (time.time() - _last_nominatim)
        if wait > 0:
            time.sleep(wait)
        _last_nominatim = time.time()
    url = NOMINATIM + "?" + urllib.parse.urlencode({"q": q, "format": "jsonv2", "limit": 5})
    try:
        results = geo_logic.parse_geocode(json.loads(_fetch(url, "application/json")))
    except (urllib.error.URLError, OSError, TimeoutError, ValueError) as e:
        logger.warning("Geocode failed: %s", e)
        return jsonify({"error": "The location lookup failed. Try again, or enter coordinates."}), 502
    _geocode_cache[key] = (time.time(), results)
    return jsonify({"results": results})


@geo.route("/api/geo/airports", methods=["GET"])
def airports():
    try:
        lat = float(request.args.get("lat"))
        lon = float(request.args.get("lon"))
        radius = geo_logic.radius_km(request.args.get("radius"), request.args.get("unit", "km"))
        geo_logic.check_coordinates(lat, lon)
    except (TypeError, ValueError) as e:
        msg = str(e)
        if "float()" in msg:
            msg = "lat, lon and radius are required numbers"
        return jsonify({"error": msg}), 400
    try:
        data = geo_logic.find_airports(_cached_file("airports.csv", AIRPORTS_URL),
                                       _cached_file("airport-frequencies.csv", FREQUENCIES_URL), lat, lon, radius)
    except (urllib.error.URLError, OSError, TimeoutError) as e:
        logger.warning("Airport lookup failed: %s", e)
        return jsonify({"error": "The airport data could not be loaded. Try again later."}), 502
    return jsonify(data)


def _throttle():
    global _last_nominatim
    with _lock:
        wait = 1.1 - (time.time() - _last_nominatim)
        if wait > 0:
            time.sleep(wait)
        _last_nominatim = time.time()


@geo.route("/api/geo/repeaters", methods=["GET"])
def repeaters():
    token = request.headers.get("X-RB-App-Token", "").strip()
    if not token.startswith("rbuapp_") or len(token) > 200:
        return jsonify({"error": "Paste your RepeaterBook app token (it starts with rbuapp_)."}), 400
    try:
        lat = float(request.args.get("lat"))
        lon = float(request.args.get("lon"))
        radius = geo_logic.radius_km(request.args.get("radius"), request.args.get("unit", "km"))
        mode = request.args.get("mode", "analog")
        geo_logic.check_coordinates(lat, lon)
        if mode not in geo_logic.REPEATER_MODES:
            raise ValueError("mode must be analog or DMR")
    except (TypeError, ValueError) as e:
        msg = str(e)
        if "float()" in msg:
            msg = "lat, lon and radius are required numbers"
        return jsonify({"error": msg}), 400
    try:
        _throttle()
        rev = json.loads(_fetch(NOMINATIM_REVERSE + "?" + urllib.parse.urlencode(
            {"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 5, "addressdetails": 1}), "application/json"))
        addr = rev.get("address", {}) if isinstance(rev, dict) else {}
        query = geo_logic.repeater_query(addr.get("country_code"), addr.get("ISO3166-2-lvl4"), addr.get("country"))
    except ValueError as e:
        return jsonify({"error": str(e) + ". Repeater search covers the US by state and other countries by country."}), 400
    except (urllib.error.URLError, OSError, TimeoutError):
        return jsonify({"error": "The location lookup failed. Try again."}), 502
    query["mode"] = mode
    try:
        rows = _repeaterbook_get(query, token)
    except _Unavailable as e:
        return jsonify({"error": str(e)}), e.status
    data = geo_logic.find_repeaters(rows, lat, lon, radius, mode)
    data["attribution"] = "Data courtesy of RepeaterBook.com"
    data["searched"] = query
    return jsonify(data)
