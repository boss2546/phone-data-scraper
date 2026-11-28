"""Multi-format tactical telemetry parser (CoT XML, NMEA-0183, JSON, Raw fallback)."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

COT_SENTINEL = 9_999_990.0
COT_EVENT_RE = re.compile(r"<event\b[^>]*>.*?</event>", re.DOTALL | re.IGNORECASE)
NMEA_SENTENCE_RE = re.compile(r"\$[A-Z]{2}(?:GGA|RMC)[^\r\n]*")


@dataclass
class ParsedTrack:
    """Normalized track extracted from an inbound Blackbox / MIMS packet."""

    serial_number: str
    callsign: str
    display_name: str
    latitude: float
    longitude: float
    altitude_m: Optional[float] = None
    speed_kph: Optional[float] = None
    heading_deg: Optional[float] = None
    accuracy_m: Optional[float] = None
    asset_domain: str = "GROUND"
    equipment_type: str = "GROUND_VEHICLE"
    service_branch: str = "RTA"
    recorded_at: str = ""
    raw_type: str = ""
    remarks: str = ""
    extra: Dict[str, Any] = field(default_factory=dict)


@dataclass
class ParseResult:
    """Container for parsed tracks and detected payload format."""

    fmt: str
    tracks: List[ParsedTrack]
    text_preview: str
    error: Optional[str] = None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    return num if num == num else None  # reject NaN


def _valid_coords(lat: Optional[float], lon: Optional[float]) -> bool:
    return (
        lat is not None
        and lon is not None
        and -90.0 <= lat <= 90.0
        and -180.0 <= lon <= 180.0
    )


def _cot_domain_from_type(cot_type: str) -> tuple[str, str, str]:
    """Map CoT 2525 type (e.g. a-f-G-U-C) to COPv2 (assetDomain, equipmentType, serviceBranch)."""
    parts = (cot_type or "").split("-")
    dim = parts[2].upper() if len(parts) >= 3 else "G"
    if dim == "A":
        return "AIR", "AIRCRAFT", "RTAF"
    if dim == "S":
        return "SEA", "SEA_SURFACE", "RTN"
    return "GROUND", "GROUND_VEHICLE", "RTA"


def _clean_cot_metric(val: Any) -> Optional[float]:
    num = _safe_float(val)
    if num is None or abs(num) >= COT_SENTINEL:
        return None
    return round(num, 2)


def _parse_cot_xml(text: str, default_serial: str) -> List[ParsedTrack]:
    tracks: List[ParsedTrack] = []
    for block in COT_EVENT_RE.findall(text):
        try:
            root = ET.fromstring(block)
        except ET.ParseError:
            continue

        point = root.find("point")
        if point is None:
            continue
        lat = _safe_float(point.attrib.get("lat"))
        lon = _safe_float(point.attrib.get("lon"))
        if not _valid_coords(lat, lon):
            continue

        uid = (root.attrib.get("uid") or default_serial).strip()
        cot_type = (root.attrib.get("type") or "a-f-G").strip()
        recorded_at = (root.attrib.get("time") or root.attrib.get("start") or _utc_now_iso()).strip()

        detail = root.find("detail")
        contact_el = detail.find("contact") if detail is not None else None
        track_el = detail.find("track") if detail is not None else None
        remarks_el = detail.find("remarks") if detail is not None else None

        callsign = (
            (contact_el.attrib.get("callsign") if contact_el is not None else None)
            or uid
        ).strip()
        speed_mps = _safe_float(track_el.attrib.get("speed")) if track_el is not None else None
        course = _safe_float(track_el.attrib.get("course")) if track_el is not None else None
        remarks = (remarks_el.text or "").strip() if remarks_el is not None else ""

        domain, eq_type, branch = _cot_domain_from_type(cot_type)
        tracks.append(
            ParsedTrack(
                serial_number=uid,
                callsign=callsign,
                display_name=f"{callsign} ({uid})" if callsign != uid else uid,
                latitude=round(lat, 6),
                longitude=round(lon, 6),
                altitude_m=_clean_cot_metric(point.attrib.get("hae")),
                speed_kph=round(speed_mps * 3.6, 2) if speed_mps is not None else None,
                heading_deg=round(course % 360.0, 2) if course is not None else None,
                accuracy_m=_clean_cot_metric(point.attrib.get("ce")),
                asset_domain=domain,
                equipment_type=eq_type,
                service_branch=branch,
                recorded_at=recorded_at,
                raw_type=cot_type,
                remarks=remarks,
            )
        )
    return tracks


def _nmea_deg(coord: str, hemi: str) -> Optional[float]:
    if not coord or "." not in coord or hemi not in ("N", "S", "E", "W"):
        return None
    dot_idx = coord.index(".")
    deg_len = dot_idx - 2
    if deg_len <= 0:
        return None
    try:
        deg = int(coord[:deg_len])
        minutes = float(coord[deg_len:])
    except ValueError:
        return None
    val = deg + minutes / 60.0
    return -val if hemi in ("S", "W") else val


def _verify_nmea_checksum(sentence: str) -> bool:
    if "*" not in sentence:
        return True
    body, _, cksum = sentence.partition("*")
    body = body.lstrip("$")
    if len(cksum) < 2:
        return False
    calc = 0
    for ch in body:
        calc ^= ord(ch)
    try:
        return calc == int(cksum[:2], 16)
    except ValueError:
        return False


def _parse_nmea(text: str, default_serial: str) -> List[ParsedTrack]:
    tracks: List[ParsedTrack] = []
    for raw_line in NMEA_SENTENCE_RE.findall(text):
        line = raw_line.strip()
        if not _verify_nmea_checksum(line):
            continue
        fields = line.split("*")[0].split(",")
        talker_type = fields[0][3:] if len(fields[0]) >= 6 else ""

        lat = lon = alt = spd_kph = hdg = None
        if talker_type == "GGA" and len(fields) >= 10:
            lat = _nmea_deg(fields[2], fields[3])
            lon = _nmea_deg(fields[4], fields[5])
            alt = _safe_float(fields[9])
        elif talker_type == "RMC" and len(fields) >= 9:
            if fields[2] not in ("A", ""):
                continue
            lat = _nmea_deg(fields[3], fields[4])
            lon = _nmea_deg(fields[5], fields[6])
            spd_kts = _safe_float(fields[7])
            spd_kph = round(spd_kts * 1.852, 2) if spd_kts is not None else None
            hdg = _safe_float(fields[8])

        if not _valid_coords(lat, lon):
            continue

        tracks.append(
            ParsedTrack(
                serial_number=default_serial,
                callsign=default_serial,
                display_name=f"NMEA {default_serial}",
                latitude=round(lat, 6),
                longitude=round(lon, 6),
                altitude_m=round(alt, 2) if alt is not None else None,
                speed_kph=spd_kph,
                heading_deg=round(hdg % 360.0, 2) if hdg is not None else None,
                recorded_at=_utc_now_iso(),
                raw_type=f"NMEA:{talker_type}",
            )
        )
    return tracks


def _first_present(obj: Dict[str, Any], keys: tuple[str, ...], default: Any = None) -> Any:
    for key in keys:
        if key in obj and obj[key] is not None and obj[key] != "":
            return obj[key]
    return default


def _sidc_domain(sidc: str, battle_dim: Any = None) -> tuple[str, str, str]:
    """Derive COPv2 domain/type/branch from MIL-STD-2525 SIDC or MIMS battleDimension."""
    code = (sidc or "").strip().upper()
    dim = code[2] if len(code) >= 3 else ""
    if dim == "A" or battle_dim == 1:
        return "AIR", "AIRCRAFT", "RTAF"
    if dim == "S" or battle_dim == 4:
        return "SEA", "SEA_SURFACE", "RTN"
    return "GROUND", "GROUND_VEHICLE", "RTA"


def _format_recorded_at(raw_ts: Any) -> str:
    if isinstance(raw_ts, (int, float)) and raw_ts > 0:
        secs = raw_ts / 1000.0 if raw_ts > 1e11 else float(raw_ts)
        return datetime.fromtimestamp(secs, timezone.utc).isoformat().replace("+00:00", "Z")
    if isinstance(raw_ts, str) and raw_ts.strip():
        return raw_ts.strip()
    return _utc_now_iso()


def _parse_json_obj(obj: Dict[str, Any], default_serial: str) -> Optional[ParsedTrack]:
    lat = _safe_float(_first_present(obj, ("latitude", "lat", "trackLatitude")))
    lon = _safe_float(_first_present(obj, ("longitude", "lng", "lon", "trackLongitude")))
    if not _valid_coords(lat, lon):
        return None

    action = str(_first_present(obj, ("action",), "")).strip().upper()
    originator = str(_first_present(obj, ("trackOriginator",), "")).strip()
    track_name = str(_first_present(obj, ("trackName", "trackAlias"), "")).strip()

    serial = str(
        _first_present(
            obj,
            ("serialNumber", "serial_number", "deviceId", "device_id", "uid", "hub_serial", "trackName", "trackGuid", "id"),
            default_serial,
        )
    ).strip()
    callsign = str(
        _first_present(obj, ("callsign", "name", "trackAlias", "trackName", "displayName", "label"), serial)
    ).strip()
    display_name = str(_first_present(obj, ("displayName", "name"), callsign)).strip()
    if action == "TRK_DATA" and originator and originator != callsign and track_name:
        display_name = f"{callsign} (by {originator})"

    sidc = str(_first_present(obj, ("trackSIDC",), "")).strip()
    explicit_domain = _first_present(obj, ("assetDomain", "asset_domain"))
    if explicit_domain:
        domain = str(explicit_domain).upper()
        if domain not in ("AIR", "GROUND", "SEA"):
            domain = "GROUND"
        eq_default = "AIRCRAFT" if domain == "AIR" else ("SEA_SURFACE" if domain == "SEA" else "GROUND_VEHICLE")
        branch_default = "RTAF" if domain == "AIR" else ("RTN" if domain == "SEA" else "RTA")
    else:
        domain, eq_default, branch_default = _sidc_domain(sidc, obj.get("trackBattleDimension"))

    raw_type = f"MIMS:{action}:{sidc}" if (action and sidc) else (f"MIMS:{action}" if action else "JSON")
    remarks = str(_first_present(obj, ("remark", "remarks", "trackDescription"), "")).strip()
    if not remarks and action:
        guid = str(_first_present(obj, ("trackGuid",), "")).strip()
        remarks = f"MIMS {action}" + (f" by {originator}" if originator else "") + (f" [{guid[:8]}]" if guid else "")

    alt = _safe_float(_first_present(obj, ("altitudeM", "altitude_m", "altitude", "alt", "hae", "trackAltitude")))
    spd = _safe_float(_first_present(obj, ("speedKph", "speed_kph", "speed", "spd", "trackSpeed")))
    hdg = _safe_float(_first_present(obj, ("headingDeg", "heading_deg", "heading", "course", "hdg", "trackBearing")))
    acc = _safe_float(_first_present(obj, ("accuracyM", "accuracy_m", "accuracy", "ce")))

    return ParsedTrack(
        serial_number=serial,
        callsign=callsign,
        display_name=display_name,
        latitude=round(lat, 6),
        longitude=round(lon, 6),
        altitude_m=round(alt, 2) if alt is not None else None,
        speed_kph=round(spd, 2) if spd is not None else None,
        heading_deg=round(hdg % 360.0, 2) if hdg is not None else None,
        accuracy_m=round(acc, 2) if acc is not None else None,
        asset_domain=domain,
        equipment_type=str(_first_present(obj, ("equipmentType", "equipment_type"), eq_default)).upper(),
        service_branch=str(_first_present(obj, ("serviceBranch", "service_branch"), branch_default)).upper(),
        recorded_at=_format_recorded_at(_first_present(obj, ("recordedAt", "timestamp", "time", "trackUpdatedAt"))),
        raw_type=raw_type,
        remarks=remarks,
    )


def _parse_json(text: str, default_serial: str) -> tuple[List[ParsedTrack], Optional[str]]:
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        return [], str(exc)

    items: List[Any]
    if isinstance(parsed, list):
        items = parsed
    elif isinstance(parsed, dict):
        items = parsed.get("positions") if isinstance(parsed.get("positions"), list) else [parsed]
    else:
        return [], "Unsupported JSON root type"

    tracks = [t for item in items if isinstance(item, dict) and (t := _parse_json_obj(item, default_serial))]
    return tracks, None


def parse_payload(raw_bytes: bytes, source_hint: str = "BLACKBOX-UNKNOWN") -> ParseResult:
    """Decode raw bytes from Blackbox/Wayren/MIMS into normalized tracks."""
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    preview = text[:300]

    if "<event" in text.lower() and "<point" in text.lower():
        tracks = _parse_cot_xml(text, source_hint)
        return ParseResult(fmt="cot_xml", tracks=tracks, text_preview=preview)

    if NMEA_SENTENCE_RE.search(text):
        tracks = _parse_nmea(text, source_hint)
        return ParseResult(fmt="nmea", tracks=tracks, text_preview=preview)

    if text.startswith("{") or text.startswith("["):
        tracks, err = _parse_json(text, source_hint)
        return ParseResult(fmt="json", tracks=tracks, text_preview=preview, error=err)

    return ParseResult(fmt="raw_unknown", tracks=[], text_preview=preview)
