#!/usr/bin/env python3
"""
AT-D878UVII PLUS Codeplug Reader

Reads the radio codeplug via serial and saves to codeplug.json.

BEFORE RUNNING:
  1. Power off the radio
  2. Hold the PF1 button (upper side button) while turning it on
  3. Display should show "PC Programming"
  4. Connect the USB programming cable

Usage:
    python3 read_radio.py                              # auto-detect port
    python3 read_radio.py --port /dev/tty.usbserial-0001
    python3 read_radio.py --output my_radio.json
    python3 read_radio.py --raw                        # save raw hex only, skip parsing
    python3 read_radio.py --discover                   # probe radio and log everything it sends
"""

import argparse
import json
import logging
import struct
import sys
import time
from datetime import datetime

import serial
import serial.tools.list_ports

# ── Protocol constants ────────────────────────────────────────────────────────

BAUD_RATE = 921600      # D878UV series uses 921600, NOT 9600
TIMEOUT   = 5.0         # seconds per serial read
READ_CHUNK = 0x10       # 16 bytes per read request (max the radio accepts)

# Known USB vendor IDs for AnyTone programming cables
ANYTONE_VIDS = {
    0x10C4: "Silicon Labs CP2102",
    0x1A86: "QinHeng CH340",
    0x0403: "FTDI",
    0x28E9: "GigaDevice",
}

# ── Memory map ────────────────────────────────────────────────────────────────
# These are based on known D878UV layout. The UVII PLUS may differ slightly.
# If parsed data looks wrong, the start addresses are the first thing to adjust.

MEMORY_REGIONS = {
    "channels": {"start": 0x000000, "length": 0x03E800},  # 4000 channels × 64 B
    "zones":    {"start": 0x0F6000, "length": 0x003D00},
    "contacts": {"start": 0x140000, "length": 0x060000},  # 10000 contacts × 36 B
    "settings": {"start": 0x022000, "length": 0x001000},
}

CHANNEL_SIZE  = 64
MAX_CHANNELS  = 4000
CONTACT_SIZE  = 36
MAX_CONTACTS  = 10000

# ── Logging ───────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger(__name__)


def hex_dump(data: bytes, prefix: str = "") -> str:
    lines = []
    for i in range(0, len(data), 16):
        chunk = data[i:i+16]
        hex_part = " ".join(f"{b:02X}" for b in chunk)
        asc_part = "".join(chr(b) if 32 <= b < 127 else "." for b in chunk)
        lines.append(f"{prefix}{i:04X}  {hex_part:<47}  {asc_part}")
    return "\n".join(lines)


# ── Serial port detection ─────────────────────────────────────────────────────

def find_radio_port() -> str | None:
    candidates = []
    for port in serial.tools.list_ports.comports():
        if port.vid in ANYTONE_VIDS:
            candidates.append((port.device, ANYTONE_VIDS[port.vid]))
        elif port.vid is not None:
            log.debug(f"Skipping {port.device} (VID 0x{port.vid:04X})")

    if not candidates:
        # Fall back: list all ports so user can choose
        all_ports = list(serial.tools.list_ports.comports())
        if all_ports:
            log.warning("No known AnyTone cable found. Available ports:")
            for p in all_ports:
                log.warning(f"  {p.device}  VID={p.vid}  {p.description}")
        return None

    if len(candidates) > 1:
        log.warning("Multiple candidates found, using first:")
        for dev, chip in candidates:
            log.warning(f"  {dev}  ({chip})")

    device, chip = candidates[0]
    log.info(f"Found {chip} at {device}")
    return device


# ── Protocol ──────────────────────────────────────────────────────────────────

def open_port(port: str) -> serial.Serial:
    log.info(f"Opening {port} at {BAUD_RATE} baud")
    ser = serial.Serial(
        port=port,
        baudrate=BAUD_RATE,
        bytesize=8,
        parity=serial.PARITY_NONE,
        stopbits=1,
        timeout=TIMEOUT,
    )
    ser.reset_input_buffer()
    ser.reset_output_buffer()
    return ser


def handshake(ser: serial.Serial) -> str:
    """
    Send the AnyTone programming handshake.
    Returns the radio ID string received from the radio.
    Raises RuntimeError if the radio does not respond as expected.
    """
    log.info("Sending PROGRAM handshake")
    ser.write(b"PROGRAM")
    ser.flush()

    ack = ser.read(1)
    log.debug(f"After PROGRAM: got {ack!r}")

    if not ack:
        raise RuntimeError(
            "Radio did not respond to PROGRAM.\n"
            "Is the radio in PC Programming mode? (Hold PF1 while powering on)"
        )
    if ack[0] != 0x06:
        raise RuntimeError(
            f"Expected ACK (0x06) after PROGRAM, got 0x{ack[0]:02X}.\n"
            "Check that the radio is in PC Programming mode."
        )

    log.info("Got ACK — requesting radio ID")
    ser.write(b"\x02")
    ser.flush()

    # Read until we get a 0x06 ACK terminator or timeout
    radio_id_bytes = b""
    while True:
        b = ser.read(1)
        if not b:
            break
        if b[0] == 0x06:
            break
        radio_id_bytes += b
        if len(radio_id_bytes) > 256:
            raise RuntimeError("Radio ID reply is too long, check the cable and port")

    radio_id = radio_id_bytes.decode("ascii", errors="replace").strip("\x00")
    log.info(f"Radio identified as: {radio_id!r}")
    return radio_id


def read_block(ser: serial.Serial, address: int, length: int = READ_CHUNK) -> bytes:
    """
    Request `length` bytes from the radio starting at `address`.

    Command format:  R  addr[2] addr[1] addr[0]  length
    Response format: W  addr[2] addr[1] addr[0]  length  data...  checksum
    """
    cmd = bytes([
        ord("R"),
        (address >> 16) & 0xFF,
        (address >>  8) & 0xFF,
         address        & 0xFF,
        length,
    ])
    log.debug(f"  read_block 0x{address:06X} len={length}: cmd={cmd.hex()}")
    ser.write(cmd)
    ser.flush()

    # Read response header (5 bytes)
    header = ser.read(5)
    if len(header) < 5:
        raise RuntimeError(
            f"Short header at 0x{address:06X}: got {len(header)} bytes ({header.hex()})"
        )

    if header[0] != ord("W"):
        raise RuntimeError(
            f"Expected 'W' (0x57) response header at 0x{address:06X}, "
            f"got 0x{header[0]:02X} — full header: {header.hex()}"
        )

    resp_len = header[4]
    data = ser.read(resp_len)
    checksum_byte = ser.read(1)

    if len(data) < resp_len:
        raise RuntimeError(
            f"Short data at 0x{address:06X}: expected {resp_len}, got {len(data)}"
        )

    # Verify checksum (sum of data bytes mod 256)
    if not checksum_byte:
        raise RuntimeError(f"Missing checksum byte at 0x{address:06X}")
    expected_cs = sum(data) & 0xFF
    if checksum_byte[0] != expected_cs:
        raise RuntimeError(
            f"Checksum mismatch at 0x{address:06X}: "
            f"expected 0x{expected_cs:02X}, got 0x{checksum_byte[0]:02X}"
        )

    return bytes(data)


def read_region(ser: serial.Serial, name: str, start: int, length: int) -> bytes:
    """Read an entire memory region in READ_CHUNK-sized blocks."""
    log.info(f"Reading {name}: 0x{start:06X} – 0x{start+length:06X} ({length//1024} KB)")
    data = bytearray()
    addr = start
    end  = start + length
    last_pct = -1

    while addr < end:
        chunk_len = min(READ_CHUNK, end - addr)
        data += read_block(ser, addr, chunk_len)
        addr += chunk_len

        pct = (addr - start) * 100 // length
        if pct // 10 != last_pct // 10:
            log.info(f"  {name}: {pct}%")
            last_pct = pct

    return bytes(data)


def exit_programming(ser: serial.Serial) -> None:
    try:
        log.info("Sending END command")
        ser.write(b"END")
        ser.flush()
        time.sleep(0.2)
    except Exception as e:
        log.warning(f"Error during END: {e}")


# ── Parsers ───────────────────────────────────────────────────────────────────
# These are best-effort based on known D878UV layout.
# Raw hex is always stored too — if parsing looks wrong, fix the parser,
# not the data.

POWER_LEVELS = {0: "Low", 1: "Medium", 2: "High", 3: "Turbo"}
BANDWIDTH    = {0: "12.5 kHz", 1: "25 kHz"}
CHANNEL_MODE = {0: "Analog", 1: "Digital"}

TONE_CODES = {0xFF: "None"}  # expand as needed


def _freq_from_bytes(data: bytes) -> float:
    """4-byte little-endian integer in units of 10 Hz → MHz float."""
    raw = struct.unpack("<I", data)[0]
    return raw / 100_000.0


def parse_channel(data: bytes, index: int) -> dict | None:
    """Parse a 64-byte channel block. Returns None if the slot is empty."""
    if len(data) < CHANNEL_SIZE:
        return None

    # Channel name: 16 bytes, ASCII, null-padded
    name = data[0:16].decode("ascii", errors="replace").rstrip("\x00").strip()
    if not name or data[0] == 0xFF:
        return None  # empty slot

    rx_freq = _freq_from_bytes(data[16:20])
    tx_freq = _freq_from_bytes(data[20:24])

    # Sanity-check frequency range (ham bands + common frequencies)
    if not (100.0 <= rx_freq <= 600.0):
        return None

    mode      = CHANNEL_MODE.get(data[24] & 0x01, "Unknown")
    power     = POWER_LEVELS.get((data[24] >> 4) & 0x03, "Unknown")
    bandwidth = BANDWIDTH.get(data[25] & 0x01, "Unknown")

    return {
        "index":        index,
        "name":         name,
        "rx_freq_mhz":  round(rx_freq, 5),
        "tx_freq_mhz":  round(tx_freq, 5),
        "mode":         mode,
        "power":        power,
        "bandwidth":    bandwidth,
        "_raw_hex":     data[:CHANNEL_SIZE].hex(),
    }


def parse_channels(raw: bytes) -> list[dict]:
    channels = []
    for i in range(MAX_CHANNELS):
        offset = i * CHANNEL_SIZE
        if offset + CHANNEL_SIZE > len(raw):
            break
        ch = parse_channel(raw[offset:offset + CHANNEL_SIZE], i)
        if ch:
            channels.append(ch)
    log.info(f"Parsed {len(channels)} channels")
    return channels


def parse_contact(data: bytes, index: int) -> dict | None:
    """Parse a 36-byte contact block."""
    if len(data) < CONTACT_SIZE:
        return None
    if data[0] == 0xFF:
        return None

    name = data[0:16].decode("ascii", errors="replace").rstrip("\x00").strip()
    if not name:
        return None

    dmr_id   = struct.unpack("<I", data[16:20])[0] & 0x00FFFFFF
    call_type_map = {0: "Group", 1: "Private", 2: "All Call"}
    call_type = call_type_map.get(data[20] & 0x03, "Unknown")

    return {
        "index":     index,
        "name":      name,
        "dmr_id":    dmr_id,
        "call_type": call_type,
        "_raw_hex":  data[:CONTACT_SIZE].hex(),
    }


def parse_contacts(raw: bytes) -> list[dict]:
    contacts = []
    for i in range(MAX_CONTACTS):
        offset = i * CONTACT_SIZE
        if offset + CONTACT_SIZE > len(raw):
            break
        ct = parse_contact(raw[offset:offset + CONTACT_SIZE], i)
        if ct:
            contacts.append(ct)
    log.info(f"Parsed {len(contacts)} contacts")
    return contacts


def parse_zones(raw: bytes) -> list[dict]:
    # Zone structure varies — store raw for now and return unparsed placeholder
    log.info("Zone parsing: stored raw hex (format TBD)")
    return [{"_raw_hex": raw.hex()}]


def parse_settings(raw: bytes) -> dict:
    log.info("Settings parsing: stored raw hex (format TBD)")
    return {"_raw_hex": raw.hex()}


# ── Discovery mode ────────────────────────────────────────────────────────────

def discover(ser: serial.Serial) -> None:
    """
    Probe the radio and log everything it sends.
    Tries several known handshake sequences and reports raw responses.
    Use this when you're not sure if the protocol is correct.
    """
    probes = [
        ("PROGRAM (7 bytes)", b"PROGRAM"),
        ("PROG (4 bytes)",    b"PROG"),
        ("0x02",              b"\x02"),
        ("0x50 0x52 0x4F 0x47 0x52 0x41 0x4D + 0x02",
                              b"PROGRAM\x02"),
    ]

    for label, payload in probes:
        log.info(f"\n── Probe: {label} ──")
        ser.reset_input_buffer()
        ser.write(payload)
        ser.flush()
        time.sleep(1.0)

        response = ser.read(64)
        if response:
            log.info(f"Response ({len(response)} bytes):")
            log.info("\n" + hex_dump(response, prefix="  "))
        else:
            log.info("No response (timeout)")

        time.sleep(0.5)


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> None:
    ap = argparse.ArgumentParser(description="Read AT-D878UVII PLUS codeplug to JSON")
    ap.add_argument("--port",     help="Serial port (auto-detected if omitted)")
    ap.add_argument("--output",   default="codeplug.json",
                                  help="Output JSON file (default: codeplug.json)")
    ap.add_argument("--raw",      action="store_true",
                                  help="Save raw hex memory dumps only, skip parsing")
    ap.add_argument("--discover", action="store_true",
                                  help="Probe radio and log raw responses (for debugging)")
    ap.add_argument("--verbose",  action="store_true")
    args = ap.parse_args()

    if args.verbose:
        logging.getLogger().setLevel(logging.DEBUG)

    # ── Find port ──
    port = args.port or find_radio_port()
    if not port:
        log.error(
            "Could not find radio port.\n"
            "  - Is the USB cable plugged in?\n"
            "  - Is the radio in PC Programming mode?\n"
            "  - Try --port /dev/tty.usbserial-XXXX"
        )
        sys.exit(1)

    # ── Open serial ──
    try:
        ser = open_port(port)
    except serial.SerialException as e:
        log.error(f"Could not open {port}: {e}")
        sys.exit(1)

    try:
        # ── Discovery mode ──
        if args.discover:
            log.info("=== DISCOVERY MODE — probing radio ===")
            discover(ser)
            return

        # ── Handshake ──
        radio_id = handshake(ser)

        # ── Read all memory regions ──
        raw_regions: dict[str, bytes] = {}
        for name, region in MEMORY_REGIONS.items():
            raw_regions[name] = read_region(
                ser, name, region["start"], region["length"]
            )

        # ── Build output ──
        output: dict = {
            "metadata": {
                "radio_id":       radio_id,
                "radio_model":    "AT-D878UVII PLUS",
                "port":           port,
                "read_timestamp": datetime.now().isoformat(),
                "memory_regions": {
                    k: {"start": f"0x{v['start']:06X}", "length": v["length"]}
                    for k, v in MEMORY_REGIONS.items()
                },
            }
        }

        if args.raw:
            # Raw only — store everything as hex strings
            output["raw"] = {name: data.hex() for name, data in raw_regions.items()}
        else:
            # Parsed + raw
            output["channels"] = parse_channels(raw_regions["channels"])
            output["contacts"] = parse_contacts(raw_regions["contacts"])
            output["zones"]    = parse_zones(raw_regions["zones"])
            output["settings"] = parse_settings(raw_regions["settings"])
            output["raw"] = {name: data.hex() for name, data in raw_regions.items()}

        # ── Save JSON ──
        with open(args.output, "w") as f:
            json.dump(output, f, indent=2)

        n_ch = len(output.get("channels", []))
        n_ct = len(output.get("contacts", []))
        log.info(
            f"\nSaved to {args.output}\n"
            f"  Channels: {n_ch}\n"
            f"  Contacts: {n_ct}"
        )

    except RuntimeError as e:
        log.error(str(e))
        sys.exit(1)
    except KeyboardInterrupt:
        log.info("Interrupted")
    finally:
        try:
            exit_programming(ser)
        except Exception:
            pass
        ser.close()


if __name__ == "__main__":
    main()
