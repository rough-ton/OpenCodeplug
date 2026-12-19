#!/usr/bin/env python3
"""Compare the memory addresses OpenCodeplug reads with qdmr's AnyTone definitions.

qdmr (github.com/hmatuschek/qdmr) describes the AT-D878UV and AT-D878UVII codeplugs as chains of
C++ `Offset` structs: AnytoneCodeplug -> D868UVCodeplug -> D878UVCodeplug -> D878UV2Codeplug, each
overriding some addresses. This script rebuilds that effective address map, parses every
`_readRegion(0x..., size)` call in frontend/js/anytone-client-pure.js, and reports:

  * whether each region the app reads sits at the address qdmr gives for the same thing,
  * regions where the app's address is a *different* thing in qdmr,
  * qdmr regions the app never reads,
  * the only differences between qdmr's D878UV and D878UVII maps.

This script checks where each region starts. The layout inside each record is checked by
tools/compare_record_layouts.py.

Standard library only. It needs the four qdmr headers, which it downloads from GitHub at a pinned
tag (default v0.15.1) or reads from --qdmr-dir. Regions are compared against one model's map
(--model, default D878UV).

Exit status: 0 everything matches, 1 a region or table differs, 2 the comparison could not run
(qdmr could not be loaded, or the app's code no longer parses as this script expects).

    python3 tools/compare_memory_map.py                      # fetch qdmr v0.15.1
    python3 tools/compare_memory_map.py --ref v0.15.1 --json
    python3 tools/compare_memory_map.py --model D878UVII
    python3 tools/compare_memory_map.py --qdmr-dir ./qdmr-headers
"""
import argparse
import ast
import json
import operator
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

QDMR_RAW = "https://raw.githubusercontent.com/hmatuschek/qdmr/{ref}/lib/{name}"
# Inheritance order: each header's Offset overrides the ones before it.
HEADERS = ["anytone_codeplug.hh", "d868uv_codeplug.hh", "d878uv_codeplug.hh", "d878uv2_codeplug.hh"]
DEFAULT_REF = "v0.15.1"
REF_PATTERN = re.compile(r"^[\w.\-/]+$")
DEFAULT_APP = Path(__file__).resolve().parent.parent / "frontend" / "js" / "anytone-client-pure.js"
MODELS = ("D878UV", "D878UVII")

# A class-level Offset struct holds memory addresses; element-level ones hold small field offsets.
# This is the smallest address that tells them apart.
CLASS_OFFSET_MIN_ADDRESS = 0x01000000
# Values below this are strides and sizes (betweenChannelBanks and the like), not region starts.
REGION_MIN_ADDRESS = 0x00040000
# The app makes about 50 literal _readRegion calls. Far fewer means its code changed shape and
# the regex no longer sees it, which must not be reported as "all match".
MIN_APP_REGIONS = 30
# Scan lists are 250 entries, 16 to a bank, in the app's address formula.
SCAN_LISTS, SCAN_LISTS_PER_BANK = 250, 16
# Names the checks below rely on. A qdmr ref without them cannot be compared.
REQUIRED_NAMES = ("channelBanks", "betweenChannelBanks", "messageBanks", "betweenMessageBanks",
                  "scanListBanks", "betweenScanListBanks", "betweenScanLists")

# What each app variable is, in qdmr's terms: label -> (qdmr Offset name, byte delta from it).
# The names come from reading the app's parsers beside qdmr's headers, so this table is the
# one place a human decision lives. Labels missing from it are reported as UNMAPPED.
EXPECTED = {
    "zonesUsed": ("zoneBitmap", 0), "zoneNames": ("zoneNames", 0), "zoneStructs": ("zoneChannels", 0),
    "scanlistsUsed": ("scanListBitmap", 0),
    "channelBitmap": ("channelBitmap", 0),
    "basicEncBuf": ("dmrEncryptionKeys", 0),
    "roamChUsed": ("roamingChannelBitmap", 0), "roamChBufs": ("roamingChannels", 0),
    "roamZnUsed": ("roamingZoneBitmap", 0), "roamZnBufs": ("roamingZones", 0),
    "fmBuf": ("wfmChannels", 0), "fmUsed": ("wfmChannelBitmap", 0),
    "autoRepBuf": ("offsetFrequencies", 0),
    "aprsBuf": ("aprsSettings", 0), "aprsTextBuf": ("analogAPRSMessage", 0),
    "analogAprsBuf": ("analogAPRSRXEntries", 0),
    "settingsMain": ("settings", 0), "settingsMore": ("settingsExtension", 0),
    "powerOnBuf": ("bootSettings", 0),
    "zoneAChBuf": ("zoneChannelList", 0), "zoneBChBuf": ("zoneChannelList", 0x200),
    "alarmBuf": ("alarmSettings", 0),
    "radioIdBuf": ("radioIDs", 0), "primaryIdBuf": ("primaryId", 0),
    "tgUsedBuf": ("contactBitmap", 0), "tgBuf": ("contactBanks", 0),
    "smsUsedBuf": ("messageIndex", 0),
    "rxgUsedBuf": ("groupListBitmap", 0), "rxgBuf": ("groupLists", 0),
    "encBuf": ("enhancedEncryptionKeys", 0), "arc4Buf": ("arc4Keys", 0),
    "arc4UsedBuf": ("arc4KeyBitmap", 0), "aesBuf": ("aesKeys", 0),
    "addrBookBuf": ("dtmfContacts", 0),
    "ftEncBuf": ("fiveToneIdList", 0), "ftUsedBuf": ("fiveToneIdBitmap", 0),
    "ftInfoBuf": ("fiveToneFunctions", 0), "ftGenBuf": ("fiveToneSettings", 0),
    "ttEncBuf": ("twoToneIdList", 0), "ttEncUsedBuf": ("twoToneIdBitmap", 0),
    "ttDecBuf": ("twoToneFunctionList", 0), "ttDecUsedBuf": ("twoToneFunctionBitmap", 0),
    "ttGenBuf": ("twoToneSettings", 0),
    "dtmfGenBuf": ("dtmfSettings", 0), "dtmfBotBuf": ("dtmfSettings", 0x10),
    "dtmfEotBuf": ("dtmfSettings", 0x20), "dtmfEncBuf": ("dtmfIDList", 0),
    "hotKeyQuickCallBuf": ("analogQuickCall", 0), "hotKeyStateInfoBuf": ("statusMessages", 0),
    "hotKeyStateUsedBuf": ("statusMessageBitmap", 0), "hotKeyComboBuf": ("hotKeySettings", 0),
}
# Regions that qdmr has no entry for. Listed so they show as "not in qdmr", not as errors.
NOT_IN_QDMR = {
    "localInfoBuf": "device and local information at 0x02FA0000",
    "fmScan": "FM scan flags next to the FM used bitmap",
    "gpsTplBuf": "GPS message template after the analog APRS message",
}


class CompareError(Exception):
    """The comparison could not run. Reported with exit status 2."""


# ── qdmr side ─────────────────────────────────────────────────────────────────

OFFSET_BLOCK = re.compile(r"struct\s+Offset\s*(?::\s*(?:public\s+)?[\w:]+)?\s*\{(.*?)\n\s*\};", re.S)
CONSTANT = re.compile(r"static\s+constexpr\s+(?:unsigned(?:\s+int)?|uint32_t|uint64_t|size_t)\s+"
                      r"(\w+)\s*\(\)\s*\{\s*return\s+(0[xX][0-9A-Fa-f]+|\d+)[uUlL]*\s*;\s*\}")


def load_header(name, ref, local_dir):
    try:
        if local_dir:
            return (Path(local_dir) / name).read_text(encoding="utf-8")
        with urllib.request.urlopen(QDMR_RAW.format(ref=ref, name=name), timeout=30) as resp:
            return resp.read().decode("utf-8")
    except (urllib.error.URLError, OSError, UnicodeDecodeError) as err:
        where = local_dir or "ref %r" % ref
        raise CompareError("could not load %s from %s: %s" % (name, where, err))


def class_offsets(text):
    """Address constants from the class-level Offset structs in one header."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)  # block comments
    text = re.sub(r"//[^\n]*", "", text)                # a commented-out constant is not an address
    found = {}
    for block in OFFSET_BLOCK.findall(text):
        consts = {n: int(v.rstrip("uUlL"), 0) for n, v in CONSTANT.findall(block)}
        if consts and max(consts.values()) >= CLASS_OFFSET_MIN_ADDRESS:
            found.update(consts)
    return found


def build_maps(ref, local_dir):
    """Effective address maps: {'D878UV': {...}, 'D878UVII': {...}}."""
    merged, per_header = {}, {}
    for name in HEADERS:
        constants = class_offsets(load_header(name, ref, local_dir))
        # anytone_codeplug.hh holds no class-level addresses itself; every other header must.
        if not constants and name != HEADERS[0]:
            raise CompareError("found no address constants in %s. The header may be laid out "
                               "differently at this ref." % name)
        merged = dict(merged)
        merged.update(constants)
        per_header[name] = dict(merged)
    maps = {"D878UV": per_header["d878uv_codeplug.hh"], "D878UVII": per_header["d878uv2_codeplug.hh"]}
    for model, table in maps.items():
        missing = [n for n in REQUIRED_NAMES if n not in table]
        if missing:
            raise CompareError("the qdmr %s map has no %s. The headers at this ref may be laid out "
                               "differently from what this script parses." % (model, ", ".join(missing)))
    return maps

# ── app side ──────────────────────────────────────────────────────────────────

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
        ast.FloorDiv: operator.floordiv, ast.Div: lambda a, b: a // b}


def safe_eval(expr):
    """Evaluate a size expression such as '4 * 250 + 8'. Only numbers and + - * / are allowed."""
    def walk(node):
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, int):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](walk(node.left), walk(node.right))
        raise ValueError("unsupported size expression")
    try:
        return walk(ast.parse(expr.strip(), mode="eval"))
    except (ValueError, SyntaxError, ZeroDivisionError):
        raise CompareError("cannot read the size %r in a _readRegion call. The script only "
                           "understands plain integer arithmetic there." % expr.strip())


# `const x = await this._readRegion(0x..., size);` and the fail-soft `_readOptionalRegion(0x...,
# size, message, warnings)`, optionally guarded as `x = other && await ...`. Only the address and
# size are captured; the optional call's extra arguments are skipped.
READ_CALL = re.compile(r"(?:const|let|var)\s+(\w+)\s*=\s*(?:\w+\s*&&\s*)?await\s+this\._read(?:Optional)?Region\(\s*"
                       r"(0[xX][0-9A-Fa-f]+)\s*,\s*((?:[^,;()]|\([^()]*\))+?)\s*(?:,[^;]*)?\)\s*;")  # size may hold one level of ( )
LITERAL_READ = re.compile(r"_read(?:Optional)?Region\(\s*0[xX]")


def strip_js_comments(js):
    """Remove // and /* */ comments so commented-out code is neither parsed nor counted."""
    js = re.sub(r"/\*.*?\*/", "", js, flags=re.S)
    return re.sub(r"(?<!:)//[^\n]*", "", js)   # (?<!:) keeps the // in URLs


def app_regions(js):
    return [{"label": label, "address": int(addr, 16), "size": safe_eval(size)}
            for label, addr, size in READ_CALL.findall(js)]


def hex_list(js, name):
    """Hex literals in the array assigned to `name`, or None if the assignment is not found."""
    m = re.search(r"\b" + re.escape(name) + r"\s*=\s*\[([^\]]*)\]", js)
    return [int(h, 16) for h in re.findall(r"0[xX][0-9A-Fa-f]+", m.group(1))] if m else None

# ── comparison ────────────────────────────────────────────────────────────────


def hx(n):
    return "0x%08X" % n


def table_check(name, found, ok, detail):
    """A computed-table check. state is MATCH, DIFF, or NOT_FOUND when the app code did not parse."""
    state = "NOT_FOUND" if not found else ("MATCH" if ok else "DIFF")
    return {"name": name, "state": state, "detail": detail}


def compare(maps, js, model):
    js = strip_js_comments(js)
    uv = maps[model]
    other = maps["D878UVII" if model == "D878UV" else "D878UV"]
    regions = app_regions(js)
    if len(regions) < MIN_APP_REGIONS:
        raise CompareError("found only %d literal _readRegion calls in the app (expected at least "
                           "%d). The app's code may have changed shape, so this script cannot "
                           "check it." % (len(regions), MIN_APP_REGIONS))

    # Every read call with a literal address must have been recognised. Otherwise a region could
    # drop out of the comparison unnoticed (as happens when a new read helper is introduced).
    literal_reads = len(LITERAL_READ.findall(js))
    if literal_reads != len(regions):
        raise CompareError("the app has %d region reads with a literal address but this script "
                           "recognised %d. Update READ_CALL for the new call style."
                           % (literal_reads, len(regions)))

    by_addr = {}
    for name, value in uv.items():
        by_addr.setdefault(value, []).append(name)
    rows = []
    for r in regions:
        label, addr = r["label"], r["address"]
        row = {"label": label, "address": hx(addr), "size": r["size"], "notes": []}
        if label in NOT_IN_QDMR:
            row.update(status="NOT_IN_QDMR", qdmr="-", detail=NOT_IN_QDMR[label])
        elif label not in EXPECTED:
            row.update(status="UNMAPPED", qdmr="-", detail="add this label to EXPECTED")
        else:
            name, delta = EXPECTED[label]
            if name not in uv:
                row.update(status="NAME_MISSING", qdmr=name, detail="qdmr map has no such name")
            else:
                want = uv[name] + delta
                suffix = "+0x%X" % delta if delta else ""
                row.update(qdmr="%s%s = %s" % (name, suffix, hx(want)))
                row["status"] = "MATCH" if want == addr else "DIFF"
                if want != addr:
                    row["detail"] = "app reads %s, qdmr has %s" % (hx(addr), hx(want))
                if other.get(name) != uv.get(name):
                    row["notes"].append("differs on %s: %s" % (
                        "D878UVII" if model == "D878UV" else "D878UV", hx(other.get(name, 0) + delta)))
        others = [n for n in by_addr.get(addr, []) if label not in EXPECTED or n != EXPECTED[label][0]]
        if others and row["status"] in ("DIFF", "UNMAPPED", "NAME_MISSING"):
            row["notes"].append("this address is %s in qdmr" % ", ".join(sorted(others)))
        rows.append(row)

    seen = {r["label"] for r in regions}
    stale = sorted((set(EXPECTED) | set(NOT_IN_QDMR)) - seen)

    chan = hex_list(js, "CHANNEL_SECTIONS")
    sms = hex_list(js, "smsBanks")
    checks = []
    want = [uv["channelBanks"] + i * uv["betweenChannelBanks"] for i in range(len(chan or []))]
    checks.append(table_check("Channel banks", chan, chan == want and len(chan or []) == 32,
                              "%d banks, first %s, stride %s" % (len(chan or []), hx(chan[0]) if chan else "-",
                                                                 hx(uv["betweenChannelBanks"]))))
    want = [uv["messageBanks"] + i * uv["betweenMessageBanks"] for i in range(len(sms or []))]
    checks.append(table_check("Prefab SMS banks", sms, sms == want,
                              "%d banks, first %s, stride %s" % (len(sms or []), hx(sms[0]) if sms else "-",
                                                                 hx(uv["betweenMessageBanks"]))))
    m = re.search(r"0x([0-9A-Fa-f]+)\s*\+\s*Math\.floor\(\s*i\s*/\s*%d\s*\)\s*\*\s*0x([0-9A-Fa-f]+)"
                  r"\s*\+\s*\(\s*i\s*%%\s*%d\s*\)\s*\*\s*0x([0-9A-Fa-f]+)" % (SCAN_LISTS_PER_BANK,
                                                                               SCAN_LISTS_PER_BANK), js)
    scan_ok = bool(m) and (int(m.group(1), 16), int(m.group(2), 16), int(m.group(3), 16)) == (
        uv["scanListBanks"], uv["betweenScanListBanks"], uv["betweenScanLists"])
    checks.append(table_check("Scan list addresses", m, scan_ok,
                              "base %s, bank stride %s, list stride %s" % (
                                  hx(uv["scanListBanks"]), hx(uv["betweenScanListBanks"]), hx(uv["betweenScanLists"]))))

    # The contact ID table is read at a per-model address chosen by the app. Check both against qdmr.
    m = re.search(r"CONTACT_ID_TABLE\s*=\s*\{\s*ID878UV\s*:\s*0[xX]([0-9A-Fa-f]+)\s*,\s*ID878UV2\s*:\s*0[xX]([0-9A-Fa-f]+)", js)
    app_ids = (int(m.group(1), 16), int(m.group(2), 16)) if m else None
    want_ids = (maps["D878UV"]["contactIdTable"], maps["D878UVII"]["contactIdTable"])
    checks.append(table_check("Contact ID table (D878UV, D878UVII)", m, app_ids == want_ids,
                              "app %s, qdmr %s" % (", ".join(hx(v) for v in app_ids or ()) or "-",
                                                   ", ".join(hx(v) for v in want_ids))))

    # Coverage looks at region start addresses only: qdmr does not give sizes in these structs.
    read_ranges = [(r["address"], r["address"] + r["size"]) for r in regions]
    for start in (chan or []) + (sms or []):
        read_ranges.append((start, start + 8192))
    if app_ids:
        read_ranges.append((app_ids[0 if model == "D878UV" else 1], app_ids[0 if model == "D878UV" else 1] + 1))
    banks = -(-SCAN_LISTS // SCAN_LISTS_PER_BANK)
    read_ranges.append((uv["scanListBanks"], uv["scanListBanks"] + banks * uv["betweenScanListBanks"]))
    stride_or_size = re.compile(r"^(between|size)")
    unread = sorted((v, n) for n, v in uv.items()
                    if not stride_or_size.search(n) and v >= REGION_MIN_ADDRESS
                    and not any(lo <= v < hi for lo, hi in read_ranges))
    diff_models = {n: (uv.get(n), other.get(n)) for n in set(uv) | set(other) if uv.get(n) != other.get(n)}
    return rows, checks, unread, diff_models, stale


def render(rows, checks, unread, diff_models, stale, ref, model):
    other = "D878UVII" if model == "D878UV" else "D878UV"
    lines = ["# OpenCodeplug memory map vs qdmr %s (%s)\n" % (ref, model),
             "| App variable | App address | Size | qdmr | Status |", "|---|---|---|---|---|"]
    for r in rows:
        status = r["status"] + (" (" + r["detail"] + ")" if r.get("detail") and r["status"] != "MATCH" else "")
        lines.append("| %s | %s | %d | %s | %s |" % (r["label"], r["address"], r["size"], r["qdmr"], status))
    lines += ["", "## Notes"]
    for r in rows:
        for n in r["notes"]:
            lines.append("- `%s`: %s" % (r["label"], n))
    for label in stale:
        lines.append("- `%s` is in this script's mapping but the app no longer reads it" % label)
    lines += ["", "## Computed address tables"]
    for c in checks:
        lines.append("- %s: %s (%s)" % (c["name"], c["state"], c["detail"]))
    lines += ["", "## qdmr regions the app does not read (by start address)"]
    for value, name in unread:
        lines.append("- %s %s" % (hx(value), name))
    lines += ["", "## %s vs %s in qdmr" % (model, other)]
    if diff_models:
        for n, (a, b) in sorted(diff_models.items()):
            lines.append("- %s: %s %s, %s %s" % (n, model, hx(a) if a is not None else "-",
                                                 other, hx(b) if b is not None else "-"))
    else:
        lines.append("- no differences")
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    lines += ["", "Summary: " + ", ".join("%d %s" % (v, k) for k, v in sorted(counts.items()))]
    return "\n".join(lines)


def ref_arg(value):
    if not REF_PATTERN.match(value):
        raise argparse.ArgumentTypeError("a git tag or commit, letters, digits and . _ - / only")
    return value


def main():
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    p.add_argument("--ref", type=ref_arg, default=DEFAULT_REF,
                   help="qdmr git tag or commit (default %s)" % DEFAULT_REF)
    p.add_argument("--model", choices=MODELS, default="D878UV", help="which qdmr map to compare against")
    p.add_argument("--qdmr-dir", help="read the four qdmr headers from this directory instead of GitHub")
    p.add_argument("--app", default=str(DEFAULT_APP), help="path to anytone-client-pure.js")
    p.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    args = p.parse_args()

    try:
        maps = build_maps(args.ref, args.qdmr_dir)
        try:
            js = Path(args.app).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as err:
            raise CompareError("could not read the app file %s: %s" % (args.app, err))
        rows, checks, unread, diff_models, stale = compare(maps, js, args.model)
    except CompareError as err:
        sys.stderr.write("error: %s\n" % err)
        sys.exit(2)

    failed = (any(r["status"] in ("DIFF", "NAME_MISSING") for r in rows)
              or any(c["state"] == "DIFF" for c in checks))
    unparsed = any(c["state"] == "NOT_FOUND" for c in checks)
    if args.json:
        print(json.dumps({"ref": args.ref, "model": args.model, "regions": rows, "checks": checks,
                          "stale_mapping_entries": stale,
                          "qdmr_unread": [{"address": hx(v), "name": n} for v, n in unread],
                          "model_differences": {n: [a, b] for n, (a, b) in diff_models.items()}}, indent=2))
    else:
        print(render(rows, checks, unread, diff_models, stale, args.ref, args.model))
    if unparsed:
        sys.stderr.write("error: could not find a computed address table in the app code, so it was "
                         "not checked (see NOT_FOUND above).\n")
        sys.exit(2)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
