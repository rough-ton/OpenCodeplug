#!/usr/bin/env python3
"""Compare the memory addresses AT CPS reads with qdmr's AnyTone definitions.

qdmr (github.com/hmatuschek/qdmr) describes the AT-D878UV and AT-D878UVII codeplugs as chains of
C++ `Offset` structs: AnytoneCodeplug -> D868UVCodeplug -> D878UVCodeplug -> D878UV2Codeplug, each
overriding some addresses. This script rebuilds that effective address map, parses every
`_readRegion(0x..., size)` call in frontend/js/anytone-client-pure.js, and reports:

  * whether each region the app reads sits at the address qdmr gives for the same thing,
  * regions where the app's address is a *different* thing in qdmr,
  * qdmr regions the app never reads,
  * the only differences between qdmr's D878UV and D878UVII maps.

Standard library only. It needs the four qdmr headers, which it downloads from GitHub at a pinned
tag (default v0.15.1) or reads from --qdmr-dir. Exit status: 0 all match, 1 a region differs,
2 the headers could not be loaded.

    python3 tools/compare_memory_map.py                      # fetch qdmr v0.15.1
    python3 tools/compare_memory_map.py --ref v0.15.1 --json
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
DEFAULT_APP = Path(__file__).resolve().parent.parent / "frontend" / "js" / "anytone-client-pure.js"

# What each app variable is, in qdmr's terms: label -> (qdmr Offset name, byte delta from it).
# The names come from reading the app's parsers beside qdmr's headers, so this table is the
# one place a human decision lives. Labels missing from it are reported as UNMAPPED.
EXPECTED = {
    "zonesUsed": ("zoneBitmap", 0), "zoneNames": ("zoneNames", 0), "zoneStructs": ("zoneChannels", 0),
    "scanlistsUsed": ("scanListBitmap", 0),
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
    "radioIdBuf": ("radioIDs", 0),
    "tgUsedBuf": ("contactBitmap", 0), "tgBuf": ("contactBanks", 0),
    "smsUsedBuf": ("messageIndex", 0),
    "rxgUsedBuf": ("groupListBitmap", 0), "rxgBuf": ("groupLists", 0),
    "encBuf": ("enhancedEncryptionKeys", 0), "arc4Buf": ("arc4Keys", 0), "aesBuf": ("aesKeys", 0),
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

# ── qdmr side ─────────────────────────────────────────────────────────────────

OFFSET_BLOCK = re.compile(r"struct\s+Offset\s*(?::\s*(?:public\s+)?[\w:]+)?\s*\{(.*?)\n\s*\};", re.S)
CONSTANT = re.compile(r"static\s+constexpr\s+unsigned\s+int\s+(\w+)\s*\(\)\s*\{\s*return\s+"
                      r"(0[xX][0-9A-Fa-f]+|\d+)\s*;\s*\}")


def load_header(name, ref, local_dir):
    if local_dir:
        return (Path(local_dir) / name).read_text()
    url = QDMR_RAW.format(ref=ref, name=name)
    with urllib.request.urlopen(url, timeout=30) as resp:
        return resp.read().decode("utf-8")


def class_offsets(text):
    """Address constants from the class-level Offset structs in one header.

    Element-level Offset structs hold small field offsets. A class-level one holds memory
    addresses, so it is the one containing a value of 0x01000000 or more.
    """
    found = {}
    text = re.sub(r"//[^\n]*", "", text)  # a commented-out constant is not a real address
    for block in OFFSET_BLOCK.findall(text):
        consts = {n: int(v, 0) for n, v in CONSTANT.findall(block)}
        if consts and max(consts.values()) >= 0x01000000:
            found.update(consts)
    return found


def build_maps(ref, local_dir):
    """Effective address maps: {'D878UV': {...}, 'D878UVII': {...}}."""
    merged, per_header = {}, {}
    for name in HEADERS:
        merged = dict(merged)
        merged.update(class_offsets(load_header(name, ref, local_dir)))
        per_header[name] = dict(merged)
    return {"D878UV": per_header["d878uv_codeplug.hh"], "D878UVII": per_header["d878uv2_codeplug.hh"]}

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
        raise ValueError("unsupported size expression: " + expr)
    return walk(ast.parse(expr.strip(), mode="eval"))


READ_CALL = re.compile(r"(?:const|let|var)\s+(\w+)\s*=\s*await\s+this\._readRegion\(\s*"
                       r"(0[xX][0-9A-Fa-f]+)\s*,\s*([^;]*?)\)\s*;")


def app_regions(js):
    out = []
    for label, addr, size in READ_CALL.findall(js):
        out.append({"label": label, "address": int(addr, 16), "size": safe_eval(size)})
    return out


def hex_list(js, anchor):
    """Hex literals in the array that follows `anchor` (e.g. 'CHANNEL_SECTIONS = [')."""
    m = re.search(re.escape(anchor) + r"(.*?)\]", js, re.S)
    return [int(h, 16) for h in re.findall(r"0[xX][0-9A-Fa-f]+", m.group(1))] if m else []

# ── comparison ────────────────────────────────────────────────────────────────


def hx(n):
    return "0x%08X" % n


def compare(maps, js):
    uv, uv2 = maps["D878UV"], maps["D878UVII"]
    by_addr = {}
    for name, value in uv.items():
        by_addr.setdefault(value, []).append(name)
    rows = []
    for r in app_regions(js):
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
                if uv2.get(name) != uv.get(name):
                    row["notes"].append("differs on D878UVII: %s" % hx(uv2.get(name, 0) + delta))
        others = [n for n in by_addr.get(addr, []) if label not in EXPECTED or n != EXPECTED[label][0]]
        if others and row["status"] in ("DIFF", "UNMAPPED", "NAME_MISSING"):
            row["notes"].append("this address is %s in qdmr" % ", ".join(sorted(others)))
        rows.append(row)

    checks = []
    banks = uv["channelBanks"], uv["betweenChannelBanks"]
    chan = hex_list(js, "CHANNEL_SECTIONS = [")
    want = [banks[0] + i * banks[1] for i in range(len(chan))]
    checks.append(("Channel banks", chan == want and len(chan) == 32,
                   "%d banks, first %s, stride %s" % (len(chan), hx(chan[0]) if chan else "-", hx(banks[1]))))
    sms = hex_list(js, "const smsBanks    = [") or hex_list(js, "const smsBanks = [")
    want = [uv["messageBanks"] + i * uv["betweenMessageBanks"] for i in range(len(sms))]
    checks.append(("Prefab SMS banks", bool(sms) and sms == want,
                   "%d banks, first %s, stride %s" % (len(sms), hx(sms[0]) if sms else "-",
                                                      hx(uv["betweenMessageBanks"]))))
    m = re.search(r"0x([0-9A-Fa-f]+)\s*\+\s*Math\.floor\(i\s*/\s*16\)\s*\*\s*0x([0-9A-Fa-f]+)"
                  r"\s*\+\s*\(i\s*%\s*16\)\s*\*\s*0x([0-9A-Fa-f]+)", js)
    scan_ok = bool(m) and (int(m.group(1), 16), int(m.group(2), 16), int(m.group(3), 16)) == (
        uv["scanListBanks"], uv["betweenScanListBanks"], uv["betweenScanLists"])
    checks.append(("Scan list addresses", scan_ok,
                   "base %s, bank stride %s, list stride %s" % (hx(uv["scanListBanks"]),
                                                                  hx(uv["betweenScanListBanks"]),
                                                                  hx(uv["betweenScanLists"]))))

    read_ranges = [(r["address"], r["address"] + r["size"]) for r in app_regions(js)]
    for start in chan + sms:
        read_ranges.append((start, start + 8192))
    read_ranges.append((uv["scanListBanks"], uv["scanListBanks"] + 0x40000 * 16))
    skip = re.compile(r"^(between|size)|Limit$")
    unread = sorted((v, n) for n, v in uv.items()
                    if not skip.search(n) and v >= 0x00040000
                    and not any(lo <= v < hi for lo, hi in read_ranges))
    diff_uv2 = {n: (uv.get(n), uv2[n]) for n in uv2 if uv.get(n) != uv2[n]}
    return rows, checks, unread, diff_uv2


def render(rows, checks, unread, diff_uv2, ref):
    lines = ["# AT CPS memory map vs qdmr %s\n" % ref,
             "| App variable | App address | Size | qdmr | Status |", "|---|---|---|---|---|"]
    for r in rows:
        status = r["status"] + (" (" + r["detail"] + ")" if r.get("detail") and r["status"] != "MATCH" else "")
        lines.append("| %s | %s | %d | %s | %s |" % (r["label"], r["address"], r["size"], r["qdmr"], status))
    lines += ["", "## Notes"]
    for r in rows:
        for n in r["notes"]:
            lines.append("- `%s`: %s" % (r["label"], n))
    lines += ["", "## Computed address tables"]
    for name, ok, detail in checks:
        lines.append("- %s: %s (%s)" % (name, "MATCH" if ok else "DIFF", detail))
    lines += ["", "## qdmr regions the app does not read"]
    for value, name in unread:
        lines.append("- %s %s" % (hx(value), name))
    lines += ["", "## D878UV vs D878UVII in qdmr"]
    if diff_uv2:
        for n, (a, b) in sorted(diff_uv2.items()):
            lines.append("- %s: D878UV %s, D878UVII %s" % (n, hx(a) if a is not None else "-", hx(b)))
    else:
        lines.append("- no differences")
    counts = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    lines += ["", "Summary: " + ", ".join("%d %s" % (v, k) for k, v in sorted(counts.items()))]
    return "\n".join(lines)


def fail(message):
    """Exit 2: the comparison could not run (distinct from 1, a region differs)."""
    sys.stderr.write(message + "\n")
    sys.exit(2)


def main():
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    p.add_argument("--ref", default=DEFAULT_REF, help="qdmr git tag or commit (default %s)" % DEFAULT_REF)
    p.add_argument("--qdmr-dir", help="read the four qdmr headers from this directory instead of GitHub")
    p.add_argument("--app", default=str(DEFAULT_APP), help="path to anytone-client-pure.js")
    p.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    args = p.parse_args()

    try:
        maps = build_maps(args.ref, args.qdmr_dir)
    except urllib.error.URLError as err:  # HTTPError is a subclass
        fail("Could not download the qdmr headers for ref %r: %s" % (args.ref, err))
    except OSError as err:
        fail("Could not read the qdmr headers: %s" % err)
    js = Path(args.app).read_text()
    rows, checks, unread, diff_uv2 = compare(maps, js)
    if args.json:
        print(json.dumps({"ref": args.ref, "regions": rows,
                          "checks": [{"name": n, "ok": ok, "detail": d} for n, ok, d in checks],
                          "qdmr_unread": [{"address": hx(v), "name": n} for v, n in unread],
                          "d878uv_vs_d878uvii": {n: [a, b] for n, (a, b) in diff_uv2.items()}}, indent=2))
    else:
        print(render(rows, checks, unread, diff_uv2, args.ref))
    failed = any(r["status"] in ("DIFF", "NAME_MISSING") for r in rows) or any(not ok for _, ok, _ in checks)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
