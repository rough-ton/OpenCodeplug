#!/usr/bin/env python3
"""Compare the byte offsets OpenCodeplug reads inside each record with qdmr's element layouts.

compare_memory_map.py checks where each region starts. This script checks the layout inside the
records: for each record type it takes the bytes the app reads in its parser (`d[20]`,
`str(b, 15, 16)`, `this._bcdToMHz(d, 4)` and so on) and requires every read to start at a field
start in qdmr's effective AT-D878UV `Offset` struct (child structs override their bases).

A read that starts where no qdmr field starts is a MISMATCH and fails the check, unless it is
listed in ELSEWHERE with the reason the app knowingly reads it there. Multi-byte reads such as
`d[20] | d[21] << 8` count once, at their lowest byte. This compares byte offsets only, not bit
positions or which field a read means.

Standard library only. Reads the same four qdmr headers as compare_memory_map.py.

Exit status: 0 all reads match, 1 a mismatch, 2 the comparison could not run (qdmr could not be
loaded, or a parser the script expects is gone from the app).

    python3 tools/compare_record_layouts.py --qdmr-dir ./qdmr-headers
    python3 tools/compare_record_layouts.py --json
"""
import argparse
import ast
import json
import operator
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compare_memory_map import (CompareError, DEFAULT_APP, DEFAULT_REF, HEADERS, load_header,  # noqa: E402
                                ref_arg, strip_js_comments)

SCOPE = re.compile(r"\b(?:class|struct)\s+(\w+)\s*(?::\s*([^{;]*?))?\s*\{|\{|\}")


def strip_comments(text):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"//[^\n]*", "", text)


def offset_structs(text):
    """Yield (full class name, base Offset name or None, {field: (byte, bit or None)}) for each
    `struct Offset` in one header, tied to its enclosing class by brace depth."""
    text = strip_comments(text)
    stack, found = [], []
    for m in SCOPE.finditer(text):
        token = m.group(0)
        if token == "}":
            stack.pop()
            continue
        if token == "{":
            stack.append(None)
            continue
        name, base = m.group(1), (m.group(2) or "").strip()
        stack.append(name)
        if name != "Offset":
            continue
        depth, i = 1, m.end()
        while depth and i < len(text):
            depth += (text[i] == "{") - (text[i] == "}")
            i += 1
        owner = "::".join(n for n in stack[:-1] if n)
        base = re.sub(r"^public\s+", "", base) or None
        found.append((owner, base, text[m.end():i - 1]))
    return found


KNOWN_EMPTY_BASES = {"AnytoneCodeplug::ExtendedSettingsElement"}
ELEMENT_BASE = "Element::Offset"


def parse_fields(body):
    """{name: (byte, bit or None)}. A `{0, 0}` Bit override is how qdmr marks a field as removed."""
    fields = {}
    for m in re.finditer(r"static\s+(?:constexpr\s+)?(?:unsigned(?:\s+int)?|uint\d+_t|size_t|Bit)\s+(\w+)\s*\(\)"
                         r"\s*\{\s*return\s*(\{\s*)?(0[xX][0-9A-Fa-f]+|\d+)\s*(?:,\s*(\d+)\s*)?[};]", body):
        name, brace, byte, bit = m.groups()
        byte = int(byte, 0)
        if brace and byte == 0 and int(bit or 0) == 0:
            fields[name] = None
        else:
            fields[name] = (byte, int(bit) if bit is not None else None)
    return fields


def element_layouts(ref, local_dir):
    """Effective {byte: [names]} style maps per element class: {owner: {name: (byte, bit)}}."""
    raw = {}
    for header in HEADERS:
        for owner, base, body in offset_structs(load_header(header, ref, local_dir)):
            raw[owner] = (base, parse_fields(body))
    cache = {}

    def resolve(owner):
        if owner in cache:
            return cache[owner]
        base, own = raw[owner]
        merged = {}
        if base and base != ELEMENT_BASE:
            parent = re.sub(r"::Offset$", "", base)
            if parent in raw:
                merged.update(resolve(parent))
            elif parent not in KNOWN_EMPTY_BASES:
                raise CompareError("%s::Offset derives from %s, which has no Offset struct in the "
                                   "loaded headers" % (owner, base))
        merged.update(own)
        cache[owner] = {n: v for n, v in merged.items() if v is not None}
        return cache[owner]

    return {owner: resolve(owner) for owner in raw if "::" in owner and not owner.endswith("Codeplug")}


# ── app side ──────────────────────────────────────────────────────────────────

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.RShift: operator.rshift}
INDEX_CHARS = re.compile(r"^[\w\s+\-*()>]+$")
BINDING = re.compile(r"\b(?:const|let|var)\s+(\w+)\s*=\s*([\w\s+\-*()]+?)\s*(?=[;,\n]|$)")


def eval_offset(expr, scope):
    """Evaluate `32 + s * 2` style arithmetic. A name takes its value from scope, else 0 (the
    start of whatever loop or record it walks). None if the expression is anything else."""
    if not INDEX_CHARS.match(expr):
        return None

    def walk(node):
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, int):
            return node.value
        if isinstance(node, ast.Name):
            return scope.get(node.id, 0)
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](walk(node.left), walk(node.right))
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return -walk(node.operand)
        raise ValueError(expr)
    try:
        return walk(ast.parse(expr.strip(), mode="eval"))
    except (ValueError, SyntaxError):
        return None


def function_body(js, name):
    """Source of the method or arrow function `name`, found by brace matching. None if absent."""
    m = re.search(r"(?:^|\n)\s*(?:async\s+)?%s\s*\([^)]*\)\s*\{" % re.escape(name), js)
    if not m:
        return None
    depth, i = 1, m.end()
    while depth and i < len(js):
        depth += (js[i] == "{") - (js[i] == "}")
        i += 1
    return js[m.end():i - 1]


def app_reads(body, names, helpers):
    """Byte offsets read from the buffers `names` in one function body.

    Reads are `n[expr]`, `n.slice(expr` / `n.subarray(expr`, `fn(n, expr`, `n.getUint32(expr` and, for closures that
    already hold the buffer, `helper(expr` with `helpers` = {closure name: argument index}.
    Returns ({start offset: [source line numbers]}, [unreadable index expressions]).
    """
    bindings = []   # (position, name, value): the latest one before a read is the one in force
    for m in BINDING.finditer(body):
        value = eval_offset(m.group(2), {})
        if value is not None:
            bindings.append((m.start(), m.group(1), value))
    # `for (let j = off + 64;` binds j to 64 for the loop body; `off = i * 128` binds off to 0.
    for m in re.finditer(r"for\s*\(\s*(?:let|var)\s+(\w+)\s*=\s*([^;]+);", body):
        scope = {n: v for pos, n, v in bindings if pos < m.start()}
        value = eval_offset(m.group(2), scope)
        if value is not None:
            bindings.append((m.start(), m.group(1), value))
    bindings.sort()

    def scope_at(pos):
        scope = {}
        for bpos, n, v in bindings:
            if bpos < pos:
                scope[n] = v
        return scope

    alt = "|".join(re.escape(n) for n in names)
    patterns = [
        (re.compile(r"\b(?:%s)\[([^\]\n]+)\]" % alt), False),
        (re.compile(r"\b(?:%s)\.(?:slice|subarray)\(\s*([^,)\n]+)" % alt), False),
        (re.compile(r"\b\w+\(\s*(?:%s)\s*,\s*([^,)\n]+)" % alt), False),
        (re.compile(r"\b(?:%s)\.get(?:Ui|I)nt\d+\(\s*([^,)\n]+)" % alt), False),
    ]
    for helper, arg in helpers.items():
        lead = r"[^,)\n]+,\s*" * arg
        patterns.append((re.compile(r"\b%s\(\s*%s([^,)\n]+)" % (re.escape(helper), lead)), False))

    found, unreadable = [], []
    for pattern, _ in patterns:
        for m in pattern.finditer(body):
            expr = m.group(1)
            value = eval_offset(expr, scope_at(m.start()))
            line = body.count("\n", 0, m.start()) + 1
            if value is None:
                unreadable.append((line, expr.strip()))
                continue
            after = body[m.end():m.end() + 6]
            shifted = bool(re.match(r"\)?\s*<<", after))
            logical = (body.rfind("\n", 0, m.start()), body.rfind(";", 0, m.start()))
            found.append((value, line, shifted, max(logical)))
    # Fold a shifted byte into the byte before it in the same statement: `d[20] | d[21] << 8`.
    by_statement = {}
    for value, line, shifted, stmt in found:
        by_statement.setdefault(stmt, {}).setdefault(value, [line, shifted])
        by_statement[stmt][value][1] = by_statement[stmt][value][1] and shifted
    reads = {}
    for values in by_statement.values():
        for value, (line, shifted) in values.items():
            if shifted and value - 1 in values:
                continue
            reads.setdefault(value, set()).add(line)
    return {k: sorted(v) for k, v in reads.items()}, unreadable

# ── what is compared ──────────────────────────────────────────────────────────

D878 = "D878UVCodeplug::"
ANY = "AnytoneCodeplug::"
# One entry per record type. `parts` are the qdmr elements the reads are compared against, as
# (qdmr class, byte offset of that element inside the buffer). `reads` are (app function, buffer
# variable names, closure helpers {name: index of the offset argument}).
RECORDS = [
    {"record": "channel", "parts": [(D878 + "ChannelElement", 0)],
     "reads": [("_parseChannelRecord", ["d"], {})]},
    {"record": "contact", "parts": [(ANY + "ContactElement", 0)],
     "reads": [("_parseTalkGroups", ["buf"], {"str": 0})]},
    {"record": "scan list", "parts": [(ANY + "ScanListElement", 0)],
     "reads": [("_parseScanLists", ["b"], {})]},
    {"record": "roaming channel", "parts": [(D878 + "RoamingChannelElement", 0)],
     "reads": [("_parseRoamingChannels", ["buf"], {})]},
    {"record": "roaming zone", "parts": [(D878 + "RoamingZoneElement", 0)],
     "reads": [("_parseRoamingZones", ["buf"], {})]},
    {"record": "APRS settings", "parts": [(D878 + "APRSSettingsElement", 0)],
     "reads": [("_parseAPRS", ["buf"], {})]},
    {"record": "APRS message", "parts": [(ANY + "DMRAPRSMessageElement", 0)],
     "reads": [("_parseAPRS", ["textBuf"], {})]},
    {"record": "general settings", "parts": [(D878 + "GeneralSettingsElement", 0)],
     "reads": [("_parseSettings", ["m"], {}), ("_parseGPSRoaming", ["m"], {})]},
    {"record": "extended settings", "parts": [(D878 + "ExtendedSettingsElement", 0)],
     "reads": [("_parseSettings", ["x"], {}), ("_parseTalkAliasSettings", ["x"], {})]},
    {"record": "alarm", "parts": [(ANY + "AlarmSettingElement::AnalogAlarm", 0),
                                  (ANY + "AlarmSettingElement::DigitalAlarm", 0x0A),
                                  (ANY + "DigitalAlarmExtensionElement", 0x40)],  # alarmSettingsExtension
     "reads": [("_parseAlarmSettings", ["b"], {})]},
    {"record": "address book", "parts": [(ANY + "DTMFContactElement", 0)],
     "reads": [("_parseAnalogAddressBook", ["buf"], {})]},
    {"record": "DTMF settings", "parts": [(ANY + "DTMFSettingsElement", 0)],
     "reads": [("_parseDTMF", ["g", "genBuf"], {})]},
    {"record": "DTMF begin of transmission ID", "parts": [(ANY + "DTMFSettingsElement", -0x10)],
     "reads": [("_parseDTMF", ["botBuf"], {})]},
    {"record": "DTMF end of transmission ID", "parts": [(ANY + "DTMFSettingsElement", -0x20)],
     "reads": [("_parseDTMF", ["eotBuf"], {})]},
    {"record": "2-Tone ID", "parts": [(ANY + "TwoToneIDElement", 0)],
     "reads": [("_parseTwoTone", ["encBuf"], {})]},
    {"record": "2-Tone function", "parts": [(ANY + "TwoToneFunctionElement", 0)],
     "reads": [("_parseTwoTone", ["decBuf"], {})]},
    {"record": "2-Tone settings", "parts": [(ANY + "TwoToneSettingsElement", 0)],
     "reads": [("_parseTwoTone", ["genBuf"], {})]},
    {"record": "5-Tone ID", "parts": [(ANY + "FiveToneIDElement", 0)],
     "reads": [("_parseFiveTone", ["encBuf"], {})]},
    {"record": "5-Tone function", "parts": [(ANY + "FiveToneFunctionElement", 0)],
     "reads": [("_parseFiveTone", ["infoBuf"], {})]},
    {"record": "5-Tone settings", "parts": [(ANY + "FiveToneSettingsElement", -0x20)],  # app reads genBuf.subarray(0x20)
     "reads": [("_parseFiveTone", ["g"], {})]},
    {"record": "hot key", "parts": [(ANY + "HotKeyElement", 0)],
     "reads": [("_parseHotKey", ["comboBuf"], {})]},
    {"record": "analog quick call", "parts": [(ANY + "AnalogQuickCallElement", 0)],
     "reads": [("_parseHotKey", ["quickBuf"], {})]},
    {"record": "radio ID", "parts": [(ANY + "RadioIDElement", 0)],
     "reads": [("_parseRadioIdList", ["buf"], {})]},
    {"record": "primary radio ID", "parts": [(ANY + "PrimaryRadioIdElement", 0)],
     "reads": [("_parsePrimaryRadioId", ["buf"], {})]},
    {"record": "RX group list", "parts": [(ANY + "GroupListElement", 0)],
     "reads": [("_parseRxGroupList", ["buf"], {})]},
    {"record": "contact ID table", "parts": [(ANY + "ContactMapElement", 0)],
     "reads": [("_parseContactIdTable", ["view"], {})]},
    {"record": "boot settings", "parts": [(ANY + "BootSettingsElement", 0)],
     "reads": [("_parsePowerOnSettings", ["buf"], {"str": 0})]},
]
# Records with no field layout in qdmr's Offset structs, so there is nothing to compare. Listed in
# the report so that they do not pass unnoticed.
NOT_COMPARED = {
    "FM channel": "qdmr's WFMChannelListElement::Offset has only the 4 byte stride (betweenChannels)",
    "zone channel lists": "the app reads channelsA and channelsB as two separate buffers, with no record offsets",
}
# Reads the app makes where qdmr's Offset struct has no field start: (record, byte offset) -> reason.
# A reason that starts with UNRESOLVED means the app and qdmr disagree and nobody has checked which
# one is right on a radio. Those pass by default and fail with --strict. Any other reason is a read
# that is known to be outside the struct on purpose.
UNRESOLVED = "UNRESOLVED: "
ELSEWHERE = {
    ("channel", 0x3E): UNRESOLVED + "R5Tone BOT index. qdmr keeps it at 0x00 of the channel extension "
                       "element (bot5ToneIDIndex), 0x2000 after the channel, which the app does not read.",
    ("channel", 0x3F): UNRESOLVED + "R5Tone EOT index. qdmr keeps it at 0x01 of the channel extension "
                       "element (eot5ToneIDIndex), 0x2000 after the channel, which the app does not read.",
    ("scan list", 0x00): UNRESOLVED + "priority channel select. qdmr has priorityChannel at 0x01.",
    ("alarm", 0x50): UNRESOLVED + "digital alarm destination ID. qdmr's DigitalAlarmExtensionElement "
                     "has destination at 0x23, which is 0x63 from the start of the alarm block.",
    ("5-Tone ID", 0x00): UNRESOLVED + "the app reads standard, ID length, tone time and ID from 0x00 to "
                         "0x03. qdmr has them at 0x01 to 0x04, one byte later (name at 0x18 agrees). The "
                         "reads at 0x01 to 0x03 land on other qdmr fields, so only this one is flagged.",
    ("radio ID", 0x01): "emptiness check on the 4 byte number that starts at 0x00",
    ("radio ID", 0x02): "emptiness check on the 4 byte number that starts at 0x00",
    ("radio ID", 0x03): "emptiness check on the 4 byte number that starts at 0x00",
    ("5-Tone function", 0x14): UNRESOLVED + "the app reads the name at 0x14. qdmr has name at 0x0F.",
}


def field_starts(layouts, parts):
    starts = {}
    for owner, base in parts:
        if owner not in layouts:
            raise CompareError("qdmr has no Offset struct for %s at this ref" % owner)
        for name, (byte, _bit) in layouts[owner].items():
            if not name.startswith("between"):
                starts.setdefault(base + byte, []).append(name)
    return starts


def compare(layouts, js):
    js = strip_js_comments(js)
    rows = []
    for spec in RECORDS:
        starts = field_starts(layouts, spec["parts"])
        reads, unreadable = {}, []
        for fn, names, helpers in spec["reads"]:
            body = function_body(js, fn)
            if body is None:
                raise CompareError("the app has no %s(), which the %s record check reads." % (fn, spec["record"]))
            found, bad = app_reads(body, names, helpers)
            for off, lines in found.items():
                reads.setdefault(off, []).extend("%s:%d" % (fn, n) for n in lines)
            unreadable += ["%s: %s" % (fn, e) for _, e in bad]
        if not reads:
            raise CompareError("found no reads of %s in %s, so the %s record cannot be checked." % (
                "/".join(spec["reads"][0][1]), spec["reads"][0][0], spec["record"]))
        mismatches, excused = [], []
        for off in sorted(reads):
            if off in starts:
                continue
            reason = ELSEWHERE.get((spec["record"], off))
            near = [("0x%02X" % o, "/".join(n)) for o, n in sorted(starts.items()) if o <= off][-1:]
            item = {"offset": off, "where": reads[off], "qdmr_field_before": near}
            if reason:
                excused.append(dict(item, reason=reason))
            else:
                mismatches.append(item)
        stale = sorted(off for (rec, off) in ELSEWHERE
                       if rec == spec["record"] and (off not in reads or off in starts))
        rows.append({"record": spec["record"], "reads": len(reads), "mismatches": mismatches,
                     "excused": excused, "unreadable": unreadable, "stale_elsewhere": stale,
                     "unread_qdmr_fields": sorted("0x%02X %s" % (o, "/".join(n)) for o, n in starts.items()
                                                   if o not in reads)})
    return rows


def render(rows, ref):
    lines = ["# OpenCodeplug record layouts vs qdmr %s (D878UV)\n" % ref,
             "| Record | Reads | Status |", "|---|---|---|"]
    for r in rows:
        state = "MISMATCH" if r["mismatches"] or r["unreadable"] else "MATCH"
        extra = " (%d allowed elsewhere)" % len(r["excused"]) if r["excused"] else ""
        lines.append("| %s | %d | %s%s |" % (r["record"], r["reads"], state, extra))
    for r in rows:
        for m in r["mismatches"]:
            lines.append("- %s: app reads 0x%02X (%s), qdmr has no field starting there; nearest before it: %s" % (
                r["record"], m["offset"], ", ".join(m["where"][:3]),
                ", ".join("%s %s" % n for n in m["qdmr_field_before"]) or "none"))
        for e in r["unreadable"]:
            lines.append("- %s: cannot evaluate the read index `%s`" % (r["record"], e))
        for o in r["stale_elsewhere"]:
            lines.append("- %s: ELSEWHERE lists 0x%02X but the app no longer reads it" % (r["record"], o))
    lines += ["", "## Reads allowed elsewhere"]
    for r in rows:
        for e in r["excused"]:
            lines.append("- %s 0x%02X: %s" % (r["record"], e["offset"], e["reason"]))
    lines += ["", "## Not compared"] + ["- %s: %s" % (k, v) for k, v in NOT_COMPARED.items()]
    open_count = sum(1 for r in rows for e in r["excused"] if e["reason"].startswith(UNRESOLVED))
    lines += ["", "Summary: %d of %d records match, %d unresolved difference(s)" % (
        sum(1 for r in rows if not (r["mismatches"] or r["unreadable"])), len(rows), open_count)]
    return "\n".join(lines)


def main():
    p = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    p.add_argument("--ref", type=ref_arg, default=DEFAULT_REF, help="qdmr git tag or commit (default %s)" % DEFAULT_REF)
    p.add_argument("--qdmr-dir", help="read the four qdmr headers from this directory instead of GitHub")
    p.add_argument("--app", default=str(DEFAULT_APP), help="path to anytone-client-pure.js")
    p.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    p.add_argument("--strict", action="store_true",
                   help="also fail on the UNRESOLVED entries in ELSEWHERE")
    args = p.parse_args()
    try:
        layouts = element_layouts(args.ref, args.qdmr_dir)
        try:
            js = Path(args.app).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as err:
            raise CompareError("could not read the app file %s: %s" % (args.app, err))
        rows = compare(layouts, js)
    except CompareError as err:
        sys.stderr.write("error: %s\n" % err)
        sys.exit(2)
    print(json.dumps({"ref": args.ref, "records": rows}, indent=2) if args.json else render(rows, args.ref))
    failed = any(r["mismatches"] or r["unreadable"] or r["stale_elsewhere"] for r in rows)
    unresolved = any(e["reason"].startswith(UNRESOLVED) for r in rows for e in r["excused"])
    sys.exit(1 if failed or (args.strict and unresolved) else 0)


if __name__ == "__main__":
    main()
