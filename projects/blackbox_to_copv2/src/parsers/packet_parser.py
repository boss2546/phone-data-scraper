"""Multi-format tactical telemetry parser (CoT XML, NMEA-0183, JSON, Raw fallback)."""

from __future__ import annotations

import json
import math
import re
import struct
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

COT_SENTINEL = 9_999_990.0
FEET_TO_METERS = 0.3048
BROADCAST_CHAT_GUID = "30703FF4-F1F5-4697-B9D6-97807D97DC8E"
VIRTUAL_PTT_PAYLOAD_TYPE = 112
VIRTUAL_PTT_SSRC = 0x6D696D73  # ASCII "mims"
VEHICLE_TYPE_MAP = {0: "UNSPECIFIED", 1: "VEHICLE", 2: "WALK"}
JUMP_TYPE_MAP = {0: "HALO", 1: "HAHO"}
RADIO_LINK_QUALITY_MAP = {0: "GOOD", 1: "FAIR", 2: "POOR", 3: "NO_SIGNAL", 4: "UNKNOWN"}
RADIO_STATUS_MAP = {0: "ACTIVE", 1: "LOST", 2: "DISCONNECTED", 3: "STATUS_UNKNOWN"}
RADIO_SOURCE_MAP = {0: "MPU5", 1: "CREO", 2: "UNKNOWN_RADIO"}
COT_EVENT_RE = re.compile(r"<event\b[^>]*>.*?</event>", re.DOTALL | re.IGNORECASE)
NMEA_SENTENCE_RE = re.compile(r"\$[A-Z]{2}(?:GGA|RMC)[^\r\n]*")
WAYREN_DOMAIN_RE = re.compile(rb"\x0a(.)([A-Za-z][A-Za-z0-9]{2,30}Domain)")
UUID_STR_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)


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
    extra: Dict[str, Any] = field(default_factory=dict)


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

    # MIMS JSON `trackAltitude` is specified in feet per official ICD schema; meter keys take precedence.
    alt_m = _safe_float(_first_present(obj, ("altitudeM", "altitude_m", "altitude", "alt", "hae")))
    alt_ft = _safe_float(obj.get("trackAltitude"))
    if alt_m is not None:
        alt: Optional[float] = alt_m
    elif alt_ft is not None:
        alt = alt_ft * FEET_TO_METERS
    else:
        alt = None

    spd = _safe_float(_first_present(obj, ("speedKph", "speed_kph", "speed", "spd", "trackSpeed")))
    hdg = _safe_float(_first_present(obj, ("headingDeg", "heading_deg", "heading", "course", "hdg", "trackBearing")))
    acc = _safe_float(_first_present(obj, ("accuracyM", "accuracy_m", "accuracy", "ce")))

    raw_ips = obj.get("unitIpList")
    unit_ips: List[str] = []
    if isinstance(raw_ips, str):
        unit_ips = [ip.strip() for ip in raw_ips.split(",") if ip.strip()]
    elif isinstance(raw_ips, list):
        unit_ips = [str(ip).strip() for ip in raw_ips if str(ip).strip()]

    img_guids = obj.get("trackRelatedImageGuids")
    if not img_guids and obj.get("trackRelatedImageGuid"):
        img_guids = [str(obj["trackRelatedImageGuid"])]

    track_extra: Dict[str, Any] = {}
    if action:
        track_extra["action"] = action
    if obj.get("trackGuid"):
        track_extra["guid"] = str(obj["trackGuid"])
    if "trackIU" in obj:
        track_extra["trackIU"] = bool(obj.get("trackIU"))
    if "tactMode" in obj and obj.get("tactMode") is not None:
        track_extra["tactMode"] = obj.get("tactMode")
    if "tq" in obj and obj.get("tq") is not None:
        track_extra["tq"] = obj.get("tq")
    if obj.get("missionName"):
        track_extra["missionName"] = str(obj["missionName"])
    if "missionType" in obj and obj.get("missionType") is not None:
        track_extra["missionType"] = obj.get("missionType")
    if obj.get("missionCountryName"):
        track_extra["missionCountryName"] = str(obj["missionCountryName"])
    if "nonRangerOriginated" in obj:
        track_extra["nonRangerOriginated"] = bool(obj.get("nonRangerOriginated"))
    if originator:
        track_extra["originator"] = originator
    if sidc:
        track_extra["sidc"] = sidc
    if obj.get("trackLiveStreamUri"):
        track_extra["liveStreamUri"] = str(obj["trackLiveStreamUri"])
    if unit_ips:
        track_extra["unitIpList"] = unit_ips
    if obj.get("assoc_tns"):
        track_extra["assoc_tns"] = obj.get("assoc_tns")
    if img_guids:
        track_extra["relatedImageGuids"] = img_guids
    if alt_ft is not None:
        track_extra["trackAltitudeFt"] = round(alt_ft, 2)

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
        extra=track_extra,
    )


def _extract_mims_json_event(obj: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Extract normalized structured details from all 15 MIMS Ranger Multicast DNS JSON actions."""
    action = str(_first_present(obj, ("action",), "")).strip().upper()
    if not action:
        return None
    if action == "AREA_RX":
        return {
            "kind": "Shape/Area",
            "action": action,
            "guid": obj.get("areaGuid"),
            "name": obj.get("areaAlias") or obj.get("areaName"),
            "originator": _first_present(obj, ("originator", "areaOriginator", "shapeOriginator")),
            "area_type": obj.get("areaType"),
            "lat": _safe_float(obj.get("areaLatitude")),
            "lon": _safe_float(obj.get("areaLongitude")),
            "altitude_m": _safe_float(obj.get("areaAltitude")),
            "height_m": _safe_float(obj.get("areaHeight")),
            "radius": _safe_float(obj.get("areaRadius")),
            "area_sqm": _safe_float(obj.get("areaArea")),
            "restricted": bool(obj.get("areaRestricted", False)),
            "points_count": len(obj.get("areaPoints") or []),
            "description": obj.get("areaDescription") or None,
            "sidc": obj.get("sidc") or None,
            "non_ranger": bool(obj.get("nonRangerOriginated", False)),
            "raw": obj,
        }
    if action == "ROUTE_RX":
        vtype_val = obj.get("routeVehicleType")
        return {
            "kind": "Route",
            "action": action,
            "guid": obj.get("routeGuid"),
            "name": obj.get("routeName"),
            "originator": _first_present(obj, ("originator", "shapeOriginator")),
            "vehicle_type": VEHICLE_TYPE_MAP.get(vtype_val, vtype_val) if vtype_val is not None else None,
            "points_count": len(obj.get("routeWaypoints") or []),
            "non_ranger": bool(obj.get("nonRangerOriginated", False)),
            "raw": obj,
        }
    if action == "TRK_EMRGC_TX":
        sev_map = {0: "GREEN", 1: "YELLOW", 2: "RED"}
        sev = obj.get("alertSeverity")
        return {
            "kind": "Alert/SOS",
            "action": action,
            "guid": obj.get("alertGuid"),
            "name": obj.get("alertName"),
            "severity": sev_map.get(sev, sev) if isinstance(sev, int) else sev,
            "originator": obj.get("trackName"),
            "originator_guid": obj.get("trackGuid"),
            "raw": obj,
        }
    if action == "FREE_TXT":
        to_guids = [str(g).strip() for g in (obj.get("messageToTrackGuids") or []) if str(g).strip()]
        is_broadcast = any(g.upper() == BROADCAST_CHAT_GUID for g in to_guids)
        media_names = (
            obj.get("messageMediaPathsFilesNames")
            or obj.get("messageMediaPathsFileNames")
            or []
        )
        return {
            "kind": "FreeText/Chat",
            "action": action,
            "originator": obj.get("messageFromName"),
            "originator_guid": obj.get("messageFromTrackGuid"),
            "chat_name": "Broadcast" if is_broadcast and not obj.get("messageToChatName") else obj.get("messageToChatName"),
            "is_broadcast": is_broadcast,
            "to_guids": to_guids,
            "text": obj.get("messageTextMessage"),
            "media_names": media_names,
            "media_guids": obj.get("messageMediaPaths") or [],
            "raw": obj,
        }
    if action == "BIOMETRICS":
        hr_valid = obj.get("hrIsValid")
        rr_valid = obj.get("rrIsValid")
        t_qual = obj.get("tempQuality")
        has_valid = bool(
            hr_valid
            or rr_valid
            or (isinstance(t_qual, (int, float)) and t_qual > 0)
            or (hr_valid is None and rr_valid is None and (obj.get("heartRateVal") is not None or obj.get("bloodOxygenPercentage") is not None))
        )
        return {
            "kind": "Biometrics",
            "action": action,
            "guid": obj.get("ownerGuid"),
            "name": obj.get("sensorName") or obj.get("ownerGuid"),
            "heart_rate": obj.get("heartRateVal"),
            "hrv": obj.get("heartRateVariability"),
            "hr_valid": hr_valid,
            "resp_rate": obj.get("respiratoryRateVal"),
            "rr_valid": rr_valid,
            "skin_temp": obj.get("skinTemperature"),
            "core_temp": obj.get("coreTemperature"),
            "temp_quality": t_qual,
            "temp_hr_state": obj.get("tempHrState"),
            "has_valid_reading": has_valid,
            "spo2": obj.get("bloodOxygenPercentage"),
            "player_load": obj.get("playerLoad"),
            "acc_player_load": obj.get("accumulatedPlayerLoad"),
            "lat": _safe_float(obj.get("latitude")),
            "lon": _safe_float(obj.get("longitude")),
            "raw": obj,
        }
    if action == "RADIO_DATA":
        neighbors = obj.get("neighbors") or []
        return {
            "kind": "RadioStatus",
            "action": action,
            "guid": obj.get("radioUnitGuid"),
            "name": obj.get("radioUnitName"),
            "own_ip": obj.get("ownRadioIp"),
            "source_radio": obj.get("sourceRadio"),
            "neighbors_count": len(neighbors),
            "neighbors": neighbors,
            "raw": obj,
        }
    if action in ("JM", "JUMP_MASTER"):
        jt_val = _first_present(obj, ("jt", "jumpType"))
        wps = _first_present(obj, ("jp", "jumpWaypoints")) or []
        return {
            "kind": "JumpMaster",
            "action": action,
            "guid": _first_present(obj, ("id", "jumpGuid")),
            "name": _first_present(obj, ("name", "jumpName")),
            "originator": _first_present(obj, ("jo",)),
            "user_bft": obj.get("userBft"),
            "jump_type": JUMP_TYPE_MAP.get(jt_val, jt_val) if isinstance(jt_val, int) else jt_val,
            "jAt": obj.get("jAt"),
            "oAt": obj.get("oAt"),
            "k": obj.get("k"),
            "ft": obj.get("ft"),
            "ac": obj.get("ac"),
            "sfa": obj.get("sfa"),
            "sfl": obj.get("sfl"),
            "noe": obj.get("noe"),
            "wdim": obj.get("wdim"),
            "wdt": obj.get("wdt"),
            "points_count": len(wps) if isinstance(wps, list) else 0,
            "non_ranger": bool(obj.get("nonRangerOriginated", False)),
            "raw": obj,
        }
    if action in ("TN_ASSOC", "TRK_DEL", "AREA_DEL", "ROUTE_DEL", "JMD", "JUMP_MASTER_DELETE", "BFT_RX_EXIT"):
        guid = _first_present(obj, ("trackGuid", "areaGuid", "routeGuid", "id", "track_name", "track", "source"))
        return {
            "kind": "Control/Action",
            "action": action,
            "guid": guid,
            "source": obj.get("source"),
            "track_name": obj.get("track_name"),
            "assoc_tns": obj.get("assoc_tns") or [],
            "raw": obj,
        }
    return None


def _parse_json(text: str, default_serial: str) -> tuple[List[ParsedTrack], Optional[str], Optional[Dict[str, Any]], Any]:
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        return [], str(exc), None, None

    items: List[Any]
    if isinstance(parsed, list):
        items = parsed
    elif isinstance(parsed, dict):
        items = parsed.get("positions") if isinstance(parsed.get("positions"), list) else [parsed]
    else:
        return [], "Unsupported JSON root type", None, parsed

    tracks = [t for item in items if isinstance(item, dict) and (t := _parse_json_obj(item, default_serial))]
    mims_events = [ev for item in items if isinstance(item, dict) and (ev := _extract_mims_json_event(item))]
    return tracks, None, (mims_events[0] if mims_events else None), parsed


def _decode_varint(buf: bytes, idx: int) -> Tuple[Optional[int], int]:
    """Decode unsigned protobuf varint safely; return (None, idx) on truncation."""
    val = 0
    shift = 0
    pos = idx
    while pos < len(buf) and shift <= 63:
        byte = buf[pos]
        pos += 1
        val |= (byte & 0x7F) << shift
        if not (byte & 0x80):
            return val, pos
        shift += 7
    return None, idx


def _walk_protobuf(buf: bytes, path: str = "", depth: int = 0) -> Dict[str, Any]:
    """Best-effort protobuf AST walker for kotlinx.serialization DomainEnvelope frames."""
    collected: Dict[str, Any] = {
        "uuids": [],
        "labels": [],
        "doubles": [],
        "paths": {},
        "blobs": {},
        "repeated_msgs": {},
        "repeated_vals": {},
    }
    if depth > 7:
        return collected
    idx = 0
    n = len(buf)
    while idx < n:
        tag, next_idx = _decode_varint(buf, idx)
        if tag is None or tag == 0:
            break
        field_num = tag >> 3
        wire_type = tag & 0x07
        if field_num == 0 or field_num > 200:
            break
        cur_path = f"{path}.f{field_num}" if path else f"f{field_num}"
        idx = next_idx

        if wire_type == 0:
            val, idx2 = _decode_varint(buf, idx)
            if val is None:
                break
            idx = idx2
            collected["paths"][cur_path] = val
            collected["repeated_vals"].setdefault(cur_path, []).append(val)
        elif wire_type == 1:
            if idx + 8 > n:
                break
            val = struct.unpack("<d", buf[idx : idx + 8])[0]
            idx += 8
            if math.isfinite(val) and abs(val) < 1e9:
                rval = round(val, 7)
                collected["doubles"].append((cur_path, rval))
                collected["paths"][cur_path] = rval
                collected["repeated_vals"].setdefault(cur_path, []).append(rval)
        elif wire_type == 2:
            ln, idx2 = _decode_varint(buf, idx)
            if ln is None or ln < 0 or idx2 + ln > n:
                break
            sub = buf[idx2 : idx2 + ln]
            idx = idx2 + ln
            if ln > 0:
                if cur_path in ("f2.f11", "f2.f1.f11") and ln >= 64:
                    collected["blobs"][cur_path] = sub
                    collected["paths"][cur_path] = f"<{len(sub)} bytes binary>"
                    continue
                if ln <= 4096:
                    try:
                        txt = sub.decode("utf-8")
                        if txt and all((32 <= ord(c) < 127) or ("\u0e00" <= c <= "\u0e7f") or c == "\t" for c in txt):
                            if UUID_STR_RE.match(txt):
                                collected["uuids"].append(txt.lower())
                            elif not txt.endswith("Domain") and len(txt) <= 256:
                                collected["labels"].append(txt)
                            collected["paths"][cur_path] = txt
                            collected["repeated_vals"].setdefault(cur_path, []).append(txt)
                            if cur_path in ("f2.f11", "f2.f1.f11"):
                                collected["blobs"][cur_path] = sub
                            continue
                    except UnicodeDecodeError:
                        pass
                if cur_path in ("f2.f11", "f2.f1.f11"):
                    collected["blobs"][cur_path] = sub
                    collected["paths"][cur_path] = f"<{len(sub)} bytes binary>"
                    continue
                child = _walk_protobuf(sub, cur_path, depth + 1)
                collected["uuids"].extend(child["uuids"])
                collected["labels"].extend(child["labels"])
                collected["doubles"].extend(child["doubles"])
                collected["paths"].update(child["paths"])
                collected["blobs"].update(child["blobs"])
                if child["paths"]:
                    prefix_dot = f"{cur_path}."
                    rel_map = {
                        (k[len(prefix_dot):] if k.startswith(prefix_dot) else k): v
                        for k, v in child["paths"].items()
                    }
                    collected["repeated_msgs"].setdefault(cur_path, []).append(rel_map)
                for rk, rlist in child["repeated_msgs"].items():
                    collected["repeated_msgs"].setdefault(rk, []).extend(rlist)
                for rk, rlist in child["repeated_vals"].items():
                    collected["repeated_vals"].setdefault(rk, []).extend(rlist)
                if ln >= 64 and not child["uuids"] and not child["labels"] and not child["doubles"] and not child["paths"]:
                    collected["blobs"][cur_path] = sub
        elif wire_type == 5:
            if idx + 4 > n:
                break
            val = struct.unpack("<f", buf[idx : idx + 4])[0]
            idx += 4
            if math.isfinite(val) and abs(val) < 1e9:
                rval = round(val, 6)
                collected["paths"][cur_path] = rval
                collected["repeated_vals"].setdefault(cur_path, []).append(rval)
        else:
            break
    return collected


def _extract_geo_from_protobuf(collected: Dict[str, Any]) -> Dict[str, Optional[float]]:
    """Extract WGS-84 coordinates, altitude, CE accuracy, true speed, and bearing from protobuf numeric fields."""
    doubles = collected["doubles"]
    lat = lon = alt = accuracy = speed = bearing = None

    # First priority: same-prefix protobuf f1 (latitude) and f2 (longitude) pair
    by_prefix: Dict[str, Dict[str, float]] = {}
    for p, v in doubles:
        prefix, _, leaf = p.rpartition(".")
        by_prefix.setdefault(prefix, {})[leaf] = v

    for prefix, fields_map in by_prefix.items():
        if "f1" in fields_map and "f2" in fields_map:
            v1, v2 = fields_map["f1"], fields_map["f2"]
            if -85.0 <= v1 <= 85.0 and -180.0 <= v2 <= 180.0 and (abs(v1) > 0.5 or abs(v2) > 0.5):
                if abs(v1 - round(v1, 2)) > 1e-4 or abs(v2 - round(v2, 2)) > 1e-4:
                    lat, lon = v1, v2
                    break

    # Fallback: consecutive double pair with geographic precision
    if lat is None:
        for idx in range(len(doubles) - 1):
            p1, v1 = doubles[idx]
            p2, v2 = doubles[idx + 1]
            if -85.0 <= v1 <= 85.0 and -180.0 <= v2 <= 180.0 and abs(v1) > 0.5 and abs(v2) > 0.5:
                if (abs(v1 - round(v1, 2)) > 1e-4 and abs(v2 - round(v2, 2)) > 1e-4) and not (
                    p1.endswith(".f9") and not p2.endswith(".f10")
                ):
                    lat, lon = v1, v2
                    break

    for p, v in doubles:
        if ".f13.f9." in p and 0.0 <= v <= 360.0 and v not in (lat, lon):
            bearing = round(v, 2)
        elif (".f13.f5.f6." in p or ".f6.f2." in p) and 0.0 <= v <= 50000.0 and v not in (lat, lon):
            accuracy = round(v, 2)
        elif (".f13.f6." in p or (p.endswith(".f6.f1") and ".f5.f6." not in p)) and 0.0 <= v <= 2000.0 and v not in (lat, lon):
            speed = round(v, 2)
        elif (".f5.f4." in p or ".f5.f3." in p) and -500.0 <= v <= 50000.0 and v not in (lat, lon):
            if alt is None:
                alt = round(v, 2)
        elif (p.endswith(".f9") or ".f9." in p) and bearing is None and 0.0 <= v <= 360.0 and v not in (lat, lon):
            bearing = round(v, 2)

    if alt is None:
        for p, v in doubles:
            if (".f3." in p or ".f4." in p or p.endswith(".f3") or p.endswith(".f4")) and -500.0 <= v <= 50000.0 and v not in (lat, lon):
                alt = round(v, 2)
                break

    return {"lat": lat, "lon": lon, "alt": alt, "accuracy": accuracy, "speed": speed, "bearing": bearing}


def _detect_file_mime(data: bytes, filename: str = "") -> tuple[str, str]:
    """Infer MIME type and extension from file header magic bytes or filename."""
    lower = (filename or "").lower()
    if data.startswith(b"\xff\xd8\xff") or lower.endswith((".jpg", ".jpeg")):
        return "image/jpeg", ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n") or lower.endswith(".png"):
        return "image/png", ".png"
    if data.startswith(b"%PDF-") or lower.endswith(".pdf"):
        return "application/pdf", ".pdf"
    if len(data) >= 12 and data[4:8] == b"ftyp" or lower.endswith(".mp4"):
        return "video/mp4", ".mp4"
    if data.startswith(b"GIF8") or lower.endswith(".gif"):
        return "image/gif", ".gif"
    if data.startswith(b"<svg") or lower.endswith(".svg"):
        return "image/svg+xml", ".svg"
    if lower.endswith(".json"):
        return "application/json", ".json"
    if lower.endswith(".txt"):
        return "text/plain", ".txt"
    return "application/octet-stream", ".bin"


def _parse_mims_tcp_file(raw_bytes: bytes) -> Optional[ParseResult]:
    """Parse MIMS TCP:43594 multimedia transfer (ICD 4.1: int32(1003) + int32(len) + 36B GUID + data)."""
    if len(raw_bytes) < 44:
        return None
    for endian, label in ((">I", "big"), ("<I", "little")):
        magic = struct.unpack_from(endian, raw_bytes, 0)[0]
        total_len = struct.unpack_from(endian, raw_bytes, 4)[0]
        if magic == 1003 and 1 <= total_len <= MAX_WAYREN_MSG_BYTES:
            guid_raw = raw_bytes[8:44].decode("utf-8", errors="ignore").strip("\x00").strip()
            if label == "little" and not UUID_STR_RE.match(guid_raw):
                continue
            payload = raw_bytes[44 : 44 + total_len]
            mime, ext = _detect_file_mime(payload)
            fname = f"{guid_raw or 'mims-file'}{ext}"
            return ParseResult(
                fmt="mims_file",
                tracks=[],
                text_preview=f"[MIMS TCP:43594 File] guid={guid_raw} size={len(payload)}B ({mime})",
                extra={
                    "file_transfer": {
                        "source": "TCP:43594",
                        "byte_order": label,
                        "guid": guid_raw or None,
                        "filename": fname,
                        "mime_type": mime,
                        "size_bytes": len(payload),
                        "expected_bytes": total_len,
                        "data_bytes": payload,
                    }
                },
            )
    return None


def _parse_virtual_ptt_rtp(raw_bytes: bytes, source_hint: str) -> Optional[ParseResult]:
    """Classify MIMS Ranger Virtual PTT RTP packets (ICD Main 3.4: V=2, PT=112, SSRC='mims', 8kHz OPUS)."""
    if len(raw_bytes) < 14:
        return None
    v = (raw_bytes[0] >> 6) & 0x03
    pt = raw_bytes[1] & 0x7F
    ssrc = struct.unpack_from(">I", raw_bytes, 8)[0]
    if v != 2 or pt != VIRTUAL_PTT_PAYLOAD_TYPE or ssrc != VIRTUAL_PTT_SSRC:
        return None

    csrc_count = raw_bytes[0] & 0x0F
    hdr_len = 12 + csrc_count * 4
    if hdr_len >= len(raw_bytes):
        return None
    marker = bool((raw_bytes[1] >> 7) & 0x01)
    seq_num = struct.unpack_from(">H", raw_bytes, 2)[0]
    rtp_ts = struct.unpack_from(">I", raw_bytes, 4)[0]
    audio_len = len(raw_bytes) - hdr_len
    meta = {
        "protocol": "RTP/OPUS",
        "codec": "OPUS-8kHz-Mono",
        "payload_type": pt,
        "marker": marker,
        "sequence": seq_num,
        "timestamp": rtp_ts,
        "ssrc": f"0x{ssrc:08x} (mims)",
        "audio_bytes": audio_len,
        "source": source_hint,
    }
    return ParseResult(
        fmt="virtual_ptt_rtp",
        tracks=[],
        text_preview=f"[Virtual PTT OPUS] seq={seq_num} ts={rtp_ts} audio={audio_len}B src={source_hint}",
        extra={
            "original": meta,
            "mims_event": {
                "kind": "VirtualPTT",
                "action": "VIRTUAL_PTT",
                "guid": source_hint,
                "name": f"PTT {source_hint}",
                "sequence": seq_num,
                "audio_bytes": audio_len,
                "marker": marker,
                "raw": meta,
            },
        },
    )


def _decode_scytalys_proto3(raw_bytes: bytes, source_hint: str) -> Optional[ParseResult]:
    """Decode Scytalys Distributed API (`proto3`) wire messages carrying `BaseMessageApiInfo` in f1."""
    if len(raw_bytes) < 8:
        return None
    pb_bytes = raw_bytes
    # Support optional big-endian 4-byte length prefix framing used by libp2p / TCP streams (ICD General REQ_1)
    if pb_bytes[0] != 0x0A and len(pb_bytes) > 12:
        framed_len = struct.unpack_from(">I", pb_bytes, 0)[0]
        if framed_len == len(pb_bytes) - 4 and pb_bytes[4] == 0x0A:
            pb_bytes = pb_bytes[4:]
    if pb_bytes[0] != 0x0A:
        return None
    collected = _walk_protobuf(pb_bytes)
    paths = collected["paths"]
    if not paths or not any(k.startswith("f1.") for k in paths):
        return None

    msg_type = str(paths.get("f1.f1") or "").strip()
    base_uid = str(paths.get("f1.f2") or "").strip()
    orig_id = _extract_id_domain(paths, "f1.f7")
    has_uuid = bool(UUID_STR_RE.match(base_uid)) or bool(collected["uuids"])
    is_known_type = bool(
        msg_type
        and any(
            kw in msg_type.lower()
            for kw in ("radio", "route", "alert", "shape", "biometric", "freetext", "track", "unit", "blueforce", "jump", "file", "entity", "assoc", "mission")
        )
    )
    if not (is_known_type or (has_uuid and len(paths) >= 3)):
        return None

    rep_msgs: Dict[str, List[Dict[str, Any]]] = collected.get("repeated_msgs") or {}
    rep_vals: Dict[str, List[Any]] = collected.get("repeated_vals") or {}
    base_info: Dict[str, Any] = {}
    for k, name in (
        ("f1.f1", "type"),
        ("f1.f2", "uniqueId"),
        ("f1.f3", "sequenceNumber"),
        ("f1.f4", "ackRequired"),
        ("f1.f5", "ackNumber"),
        ("f1.f6", "messageTimestamp"),
    ):
        if paths.get(k) is not None:
            base_info[name] = bool(paths[k]) if k == "f1.f4" else paths[k]
    if orig_id:
        base_info["originatorId"] = orig_id

    orig: Dict[str, Any] = {"proto3": msg_type or "ScytalysMessageApi", "baseMessageApiInfo": base_info}
    mims_event: Optional[Dict[str, Any]] = None
    geo = _extract_geo_from_protobuf(collected)
    originator_cs = (orig_id or {}).get("name") or (orig_id or {}).get("guid") or source_hint
    unit_uuid = base_uid or (collected["uuids"][0] if collected["uuids"] else "")
    lower_t = msg_type.lower()

    # 1. RadioUnitMessageApi (wire/RadioUnitMessageApi.proto)
    if "radio" in lower_t or (paths.get("f3") and rep_msgs.get("f5")):
        ru_id = _extract_id_domain(paths, "f2")
        src_enum = paths.get("f4", 2)
        own_ip = paths.get("f3")
        src_radio = RADIO_SOURCE_MAP.get(src_enum, src_enum) if isinstance(src_enum, int) else src_enum
        neighbors: List[Dict[str, Any]] = []
        for m in rep_msgs.get("f5") or []:
            nb: Dict[str, Any] = {}
            if (nid := _extract_id_from_map(m, "f1")):
                nb["radioUnitIdentifier"] = nid
            for fk, fn in (
                ("f2", "neighborRadioMacAddress"),
                ("f3", "neighborRadioIp"),
                ("f4", "neighborInterfaceName"),
                ("f7", "neighborRadioSpeed"),
                ("f8", "distanceToNeighborRadio"),
            ):
                if m.get(fk) is not None:
                    nb[fn] = m[fk]
            lq_raw = m.get("f9")
            st_raw = m.get("f10")
            if lq_raw is not None:
                nb["neighborLinkQualityStatus"] = RADIO_LINK_QUALITY_MAP.get(lq_raw, lq_raw) if isinstance(lq_raw, int) else lq_raw
            if st_raw is not None:
                nb["neighborRadioStatus"] = RADIO_STATUS_MAP.get(st_raw, st_raw) if isinstance(st_raw, int) else st_raw
            metrics: List[Dict[str, Any]] = []
            if m.get("f5.f1.f1") is not None:
                metrics.append({"name": "SNR", "overall": m["f5.f1.f1"]})
            if m.get("f5.f2.f1") is not None:
                metrics.append({"name": "RSSI", "value": m["f5.f2.f1"]})
            if m.get("f5.f3.f1") is not None:
                metrics.append({"name": "SINR", "overall": m["f5.f3.f1"]})
            if metrics:
                nb["metrics"] = metrics
            if (np := _extract_spherical_point_from_map(m, "f6")):
                nb["neighborPosition"] = np
            if nb:
                neighbors.append(nb)

        if ru_id:
            orig["radioUnitIdentifier"] = ru_id
        if own_ip is not None:
            orig["radioUnitIp"] = own_ip
        orig["radioSourceApi"] = src_radio
        orig["neighbors"] = neighbors
        unit_uuid = str((ru_id or {}).get("guid") or unit_uuid)
        ru_name = (ru_id or {}).get("name") or originator_cs
        mims_event = {
            "kind": "RadioStatus",
            "action": "RADIO_DATA",
            "guid": unit_uuid,
            "name": ru_name,
            "own_ip": own_ip,
            "source_radio": src_radio,
            "neighbors_count": len(neighbors),
            "neighbors": neighbors,
            "proto3": msg_type or "RadioUnitMessageApi",
        }
    # 2. RouteMessageApi (wire/RouteMessageApi.proto)
    elif "route" in lower_t:
        rt_id = _extract_id_domain(paths, "f2")
        bf_id = _extract_id_domain(paths, "f3")
        wps = [pt for m in (rep_msgs.get("f4") or []) if (pt := _extract_spherical_point_from_map(m))]
        vtype = paths.get("f5", 0)
        vtype_name = VEHICLE_TYPE_MAP.get(vtype, vtype) if isinstance(vtype, int) else vtype
        if rt_id:
            orig["routeIdentifier"] = rt_id
        if bf_id:
            orig["blueforceIdentifier"] = bf_id
        if wps:
            orig["waypoints"] = wps
        orig["vehicleType"] = vtype_name
        if paths.get("f6") is not None:
            orig["isBroadcast"] = bool(paths["f6"])
        unit_uuid = str((rt_id or {}).get("guid") or unit_uuid)
        rt_name = (rt_id or {}).get("name") or originator_cs
        mims_event = {
            "kind": "Route",
            "action": "ROUTE_RX",
            "guid": unit_uuid,
            "name": rt_name,
            "originator": (bf_id or {}).get("name") or originator_cs,
            "vehicle_type": vtype_name,
            "points_count": len(wps),
            "proto3": msg_type or "RouteMessageApi",
        }
    # 3. AlertMessageApi (Distributed ICD Table 2)
    elif "alert" in lower_t:
        al_id = _extract_id_domain(paths, "f2")
        sev_val = paths.get("f3")
        sev_map = {0: "GREEN", 1: "YELLOW", 2: "RED"}
        bf_id = _extract_id_domain(paths, "f4")
        unit_uuid = str((al_id or {}).get("guid") or unit_uuid)
        al_name = (al_id or {}).get("name") or originator_cs
        orig["alertIdentifier"] = al_id
        orig["alertSeverity"] = sev_map.get(sev_val, sev_val) if isinstance(sev_val, int) else sev_val
        if bf_id:
            orig["blueforceIdentifier"] = bf_id
        mims_event = {
            "kind": "Alert/SOS",
            "action": "TRK_EMRGC_TX",
            "guid": unit_uuid,
            "name": al_name,
            "severity": orig["alertSeverity"],
            "originator": (bf_id or {}).get("name") or originator_cs,
            "proto3": msg_type or "AlertMessageApi",
        }
    # 4. FileBroadcastMessageApi (Distributed ICD Section 6.3.1: IPFS `bytes cid = 6`)
    elif "file" in lower_t:
        file_id = _extract_id_domain(paths, "f2")
        cid_raw = paths.get("f6") or paths.get("f5") or paths.get("f4")
        if not cid_raw and collected.get("blobs"):
            cid_raw = next(iter(collected["blobs"].values()), b"").hex()
        unit_uuid = str((file_id or {}).get("guid") or unit_uuid)
        fname = (file_id or {}).get("name") or paths.get("f3") or f"ipfs-{unit_uuid[:8] or 'file'}"
        orig["fileIdentifier"] = file_id
        orig["ipfsCid"] = cid_raw
        mims_event = {
            "kind": "FileBroadcast",
            "action": "FILE_IPFS",
            "guid": unit_uuid,
            "name": fname,
            "cid": cid_raw,
            "protocol": "/file_share/2.0.0",
            "proto3": msg_type or "FileBroadcastMessageApi",
        }
    # 5. BiometricsMessageApi (Distributed ICD Table 2)
    elif "biometric" in lower_t:
        owner_id = _extract_id_domain(paths, "f2")
        unit_uuid = str((owner_id or {}).get("guid") or paths.get("f2") or unit_uuid)
        mims_event = {
            "kind": "Biometrics",
            "action": "BIOMETRICS",
            "guid": unit_uuid,
            "name": (owner_id or {}).get("name") or paths.get("f15") or originator_cs,
            "heart_rate": paths.get("f3"),
            "hrv": paths.get("f4"),
            "hr_valid": bool(paths.get("f5")) if paths.get("f5") is not None else None,
            "resp_rate": paths.get("f6"),
            "rr_valid": bool(paths.get("f7")) if paths.get("f7") is not None else None,
            "skin_temp": paths.get("f8"),
            "core_temp": paths.get("f9"),
            "spo2": paths.get("f14"),
            "has_valid_reading": True,
            "proto3": msg_type or "BiometricsMessageApi",
        }
        orig["biometrics"] = mims_event
    # 6. Shape / JumpMaster / FreeText / EntityAction / Association / Unit / TrackData (Distributed ICD Table 2)
    elif "shape" in lower_t or "area" in lower_t:
        sh_id = _extract_id_domain(paths, "f2")
        pts = [pt for m in (rep_msgs.get("f5") or rep_msgs.get("f4") or []) if (pt := _extract_spherical_point_from_map(m))]
        unit_uuid = str((sh_id or {}).get("guid") or unit_uuid)
        mims_event = {
            "kind": "Shape/Area",
            "action": "AREA_RX",
            "guid": unit_uuid,
            "name": (sh_id or {}).get("name") or originator_cs,
            "points_count": len(pts),
            "proto3": msg_type or "ShapeMessageApi",
        }
        orig["shapeIdentifier"] = sh_id
    elif "jump" in lower_t:
        jm_id = _extract_id_domain(paths, "f2")
        wps = [pt for m in (rep_msgs.get("f12") or rep_msgs.get("f5") or []) if (pt := _extract_spherical_point_from_map(m))]
        unit_uuid = str((jm_id or {}).get("guid") or unit_uuid)
        mims_event = {
            "kind": "JumpMaster",
            "action": "JM",
            "guid": unit_uuid,
            "name": (jm_id or {}).get("name") or originator_cs,
            "points_count": len(wps),
            "proto3": msg_type or "JumpMasterMessageApi",
        }
        orig["jumpMasterIdentifier"] = jm_id
    elif "freetext" in lower_t or "chat" in lower_t:
        ft_id = _extract_id_domain(paths, "f2")
        unit_uuid = str((ft_id or {}).get("guid") or unit_uuid)
        msg_txt = paths.get("f4") or paths.get("f5") or paths.get("f3")
        mims_event = {
            "kind": "FreeText/Chat",
            "action": "FREE_TXT",
            "guid": unit_uuid,
            "originator": originator_cs,
            "text": msg_txt if isinstance(msg_txt, str) else None,
            "protocol": "/chat_protocol/2.0.0",
            "proto3": msg_type or "FreeTextMessageApi",
        }
        orig["freeText"] = mims_event
    elif "assoc" in lower_t:
        tgt = _extract_id_domain(paths, "f3") or _extract_id_domain(paths, "f2")
        tns = [
            {k: v for k, v in (("tn_type", m.get("f1")), ("tn_value", m.get("f2"))) if v is not None}
            for m in (rep_msgs.get("f4") or rep_msgs.get("f3") or [])
        ]
        mims_event = {
            "kind": "Control/Action",
            "action": "TN_ASSOC",
            "guid": (tgt or {}).get("guid") or unit_uuid,
            "track_name": (tgt or {}).get("guid") or unit_uuid,
            "assoc_tns": tns,
            "proto3": msg_type or "AssociationMessageApi",
        }
        orig["association"] = mims_event
    elif "entityaction" in lower_t or "action" in lower_t:
        act_enum = paths.get("f3")
        act_name = {0: "DELETE", 1: "LOST", 2: "DROP"}.get(act_enum, "DELETE")
        tgt = _extract_id_domain(paths, "f2") or _extract_id_domain(paths, "f4")
        mims_event = {
            "kind": "Control/Action",
            "action": act_name,
            "guid": (tgt or {}).get("guid") or unit_uuid,
            "name": (tgt or {}).get("name") or originator_cs,
            "proto3": msg_type or "EntityActionMessageApi",
        }
        orig["entityAction"] = mims_event
    else:
        orig["rawFields"] = paths
        mims_event = {
            "kind": "Proto3Message",
            "action": msg_type or "PROTO3",
            "guid": unit_uuid or None,
            "name": originator_cs,
            "proto3": msg_type or "ScytalysMessageApi",
            "raw": orig,
        }

    lat, lon = geo["lat"], geo["lon"]
    tracks: List[ParsedTrack] = []
    if _valid_coords(lat, lon):
        cs = str((mims_event or {}).get("name") or originator_cs or unit_uuid[:8] or source_hint)
        tracks.append(
            ParsedTrack(
                serial_number=unit_uuid or cs,
                callsign=cs,
                display_name=f"{cs} [proto3]" if cs else source_hint,
                latitude=round(lat, 6),
                longitude=round(lon, 6),
                altitude_m=geo["alt"],
                speed_kph=geo["speed"],
                heading_deg=geo["bearing"],
                accuracy_m=geo["accuracy"],
                recorded_at=_utc_now_iso(),
                raw_type=f"PROTO3:{msg_type or 'Scytalys'}",
                remarks=f"MIMS Distributed proto3 ({msg_type or 'API'})",
            )
        )

    preview = f"[MIMS Proto3 {msg_type or 'API'}] uid={unit_uuid or '-'} orig={originator_cs}"
    if _valid_coords(lat, lon):
        preview += f" GPS=({lat:.5f},{lon:.5f})"
    extra: Dict[str, Any] = {
        "original": orig,
        "proto3": {
            "type": msg_type or "ScytalysMessageApi",
            "unique_id": unit_uuid or None,
            "paths": paths,
        },
    }
    if mims_event is not None:
        extra["mims_event"] = mims_event
    return ParseResult(fmt="mims_proto3", tracks=tracks, text_preview=preview, extra=extra)


def _extract_id_from_map(rel: Dict[str, Any], prefix: str = "") -> Optional[Dict[str, Any]]:
    p = f"{prefix}." if prefix else ""
    out: Dict[str, Any] = {}
    for k, name in (("f1", "guid"), ("f2", "name"), ("f3", "createdAt"), ("f4", "updatedAt"), ("f5", "expiresAt")):
        val = rel.get(f"{p}{k}")
        if val is not None:
            out[name] = val
    if not out and not prefix and isinstance(rel.get("value"), str):
        return {"value": rel["value"]}
    return out or None


def _extract_id_domain(paths: Dict[str, Any], prefix: str) -> Optional[Dict[str, Any]]:
    out = _extract_id_from_map(paths, prefix)
    if not out and isinstance(paths.get(prefix), str):
        return {"value": paths[prefix]}
    return out


def _extract_spherical_point_from_map(rel: Dict[str, Any], prefix: str = "") -> Optional[Dict[str, Any]]:
    p = f"{prefix}." if prefix else ""
    sp: Dict[str, Any] = {}
    for k, name in (
        ("f1", "latitude"),
        ("f2", "longitude"),
        ("f3.f1", "elevation"),
        ("f4.f1", "altitude"),
        ("f5", "altitudeReferenceMode"),
    ):
        val = rel.get(f"{p}{k}")
        if val is not None:
            sp[name] = val
    ce: Dict[str, Any] = {}
    if rel.get(f"{p}f6.f1") is not None:
        ce["type"] = rel[f"{p}f6.f1"]
    if rel.get(f"{p}f6.f2.f1") is not None:
        ce["value"] = rel[f"{p}f6.f2.f1"]
    if ce:
        sp["circularError"] = ce
    return sp or None


def _build_wayren_original_dict(domain_type: str, paths: Dict[str, Any], collected: Dict[str, Any]) -> Dict[str, Any]:
    """Build pure original MIMS/Wayren schema dict containing only actual fields from the wire packet."""
    orig: Dict[str, Any] = {"domain": domain_type}
    rep_msgs: Dict[str, List[Dict[str, Any]]] = collected.get("repeated_msgs") or {}
    rep_vals: Dict[str, List[Any]] = collected.get("repeated_vals") or {}

    for k, name in (
        ("f2.f1", "type"),
        ("f2.f2", "uniqueId"),
        ("f2.f3", "sequenceNumber"),
        ("f2.f4", "ackRequired"),
        ("f2.f5", "ackNumber"),
        ("f2.f6", "messageTimestamp"),
    ):
        if k in paths and paths[k] is not None:
            orig[name] = bool(paths[k]) if k == "f2.f4" else paths[k]
    if (orig_id := _extract_id_domain(paths, "f2.f7")):
        orig["originator"] = orig_id

    if domain_type in ("BlueforceDomain", "TrackDomain", "PointDomain", "UnitDomain"):
        if paths.get("f2.f8") is not None:
            orig["unitIp"] = paths["f2.f8"]
        if (bf := _extract_id_domain(paths, "f2.f9")):
            orig["unitBlueforceIdentifier"] = bf
        if paths.get("f2.f10") is not None:
            orig["unitDescription"] = paths["f2.f10"]
        mission: Dict[str, Any] = {}
        if (m_id := _extract_id_domain(paths, "f2.f11.f1")):
            mission["missionIdentifier"] = m_id
        for k, name in (("f2.f11.f2", "missionType"), ("f2.f11.f3", "country")):
            if paths.get(k) is not None:
                mission[name] = paths[k]
        if (g_id := _extract_id_domain(paths, "f2.f11.f4")):
            mission["groupIdentifier"] = g_id
        if mission:
            orig["unitMissionData"] = mission
        if paths.get("f2.f12") is not None:
            orig["unitUserRole"] = paths["f2.f12"]

        td: Dict[str, Any] = {}
        if (tu := _extract_id_domain(paths, "f2.f13.f1")):
            td["tacticalUnitIdentifier"] = tu
        for k, name in (
            ("f2.f13.f2", "trackAlias"),
            ("f2.f13.f3", "trackSidc"),
            ("f2.f13.f4", "trackLiveStreamUri"),
            ("f2.f13.f7", "trackAffiliation"),
            ("f2.f13.f8", "trackBattleDimension"),
            ("f2.f13.f10", "trackStatus"),
            ("f2.f13.f11", "trackR2"),
            ("f2.f13.f14", "tacticalOperationMode"),
        ):
            if paths.get(k) is not None:
                td[name] = paths[k]
        if paths.get("f2.f13.f12") is not None:
            td["trackBroadcast"] = bool(paths["f2.f13.f12"])
        if paths.get("f2.f13.f6.f1") is not None:
            td["trackSpeed"] = paths["f2.f13.f6.f1"]
        if paths.get("f2.f13.f9.f1") is not None:
            td["trackBearing"] = paths["f2.f13.f9.f1"]
        if paths.get("f2.f13.f13.f1") is not None:
            td["trackHeight"] = paths["f2.f13.f13.f1"]
        if (sp := _extract_spherical_point_from_map(paths, "f2.f13.f5")):
            td["sphericalPoint"] = sp
        if rep_msgs.get("f2.f13.f15"):
            td["trackRelatedImages"] = [
                {k: v for k, v in (("imageGuid", m.get("f1")), ("fileName", m.get("f2"))) if v is not None}
                for m in rep_msgs["f2.f13.f15"]
            ]
        if td:
            orig["unitTrackData"] = td
        if domain_type == "BlueforceDomain" and paths.get("f2.f14") is not None:
            orig["isOwnUnit"] = bool(paths["f2.f14"])
    elif domain_type == "FreeTextDomain":
        if (ft_id := _extract_id_domain(paths, "f2.f8")):
            orig["freeTextIdentifier"] = ft_id
        if (rcp := _extract_id_domain(paths, "f2.f9")):
            orig["freeTextGroupRecipientId"] = rcp
        if rep_msgs.get("f2.f10"):
            orig["freeTextParticipants"] = [p for m in rep_msgs["f2.f10"] if (p := _extract_id_from_map(m))]
        if rep_vals.get("f2.f11"):
            orig["freetextParticipantsIps"] = rep_vals["f2.f11"]
        if paths.get("f2.f12") is not None:
            orig["freeTextMessageState"] = paths["f2.f12"]
        if rep_msgs.get("f2.f13"):
            orig["freeTextFileData"] = [
                {k: v for k, v in (("fileType", m.get("f1")), ("fileGuid", m.get("f2")), ("fileName", m.get("f3"))) if v is not None}
                for m in rep_msgs["f2.f13"]
            ]
        if paths.get("f2.f14") is not None:
            orig["freeTextMessageText"] = paths["f2.f14"]
    elif domain_type == "AlertDomain":
        if (al_id := _extract_id_domain(paths, "f2.f8")):
            orig["alertIdentifier"] = al_id
        if paths.get("f2.f9") is not None:
            orig["alertSeverity"] = paths["f2.f9"]
        if (bf := _extract_id_domain(paths, "f2.f10")):
            orig["alertBlueforceIdentifier"] = bf
        if paths.get("f2.f11") is not None:
            orig["isProcessed"] = bool(paths["f2.f11"])
        if paths.get("f2.f12") is not None:
            orig["alertIsSelected"] = bool(paths["f2.f12"])
    elif domain_type == "ShapeDomain":
        if (sh_id := _extract_id_domain(paths, "f2.f8")):
            orig["shapeIdentifier"] = sh_id
        if (bf := _extract_id_domain(paths, "f2.f9")):
            orig["blueforceIdentifier"] = bf
        if (sp := _extract_spherical_point_from_map(paths, "f2.f10")):
            orig["shapeSphericalPointData"] = sp
        dd: Dict[str, Any] = {}
        for k, name in (("f2.f11.f1", "drawingStrokeColor"), ("f2.f11.f2", "drawingFillColor"), ("f2.f11.f3", "drawingStrokeThickness")):
            if paths.get(k) is not None:
                dd[name] = paths[k]
        if dd:
            orig["drawingData"] = dd
        if rep_msgs.get("f2.f14"):
            pts = [pt for m in rep_msgs["f2.f14"] if (pt := _extract_spherical_point_from_map(m))]
            if pts:
                orig["shapePointsArray"] = pts
        for k, name in (
            ("f2.f12", "drawingType"), ("f2.f13", "shapeRadius"), ("f2.f15", "shapePerimeterLength"),
            ("f2.f16", "shapeArea"), ("f2.f17", "shapeStatus"), ("f2.f18", "shapeR2"),
            ("f2.f19.f1", "shapeHeight"), ("f2.f20", "shapeAlias"), ("f2.f25", "shapeDescription"),
            ("f2.f26", "shapeMissionGuid"), ("f2.f27", "sidc"),
        ):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        for k, name in (
            ("f2.f21", "shapeIsBroadcast"), ("f2.f22", "shapeIsGeofence"),
            ("f2.f23", "shapeIsRestricted"), ("f2.f24", "shapeIsFilter"), ("f2.f28", "showLabel"),
        ):
            if paths.get(k) is not None:
                orig[name] = bool(paths[k])
    elif domain_type == "RouteDomain":
        if (rt_id := _extract_id_domain(paths, "f2.f8")):
            orig["routeIdentifier"] = rt_id
        if (bf := _extract_id_domain(paths, "f2.f9")):
            orig["blueforceIdentifier"] = bf
        if rep_msgs.get("f2.f10"):
            wps = [pt for m in rep_msgs["f2.f10"] if (pt := _extract_spherical_point_from_map(m))]
            if wps:
                orig["waypoints"] = wps
        for k, name in (("f2.f11", "vehicleType"), ("f2.f13", "routeStatus"), ("f2.f14", "routeR2")):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        if paths.get("f2.f12") is not None:
            orig["routeIsBroadcast"] = bool(paths["f2.f12"])
    elif domain_type == "BiometricsDataDomain":
        for k, name in (
            ("f2.f8", "ownerGuid"), ("f2.f9", "timestamp"), ("f2.f10", "heartRateVal"),
            ("f2.f11", "heartRateVariability"), ("f2.f13", "respiratoryRateVal"),
            ("f2.f15", "skinTemperature"), ("f2.f16", "coreTemperature"),
            ("f2.f17", "tempQuality"), ("f2.f18", "tempHrState"),
            ("f2.f19", "altitude"), ("f2.f20", "latitude"), ("f2.f21", "longitude"),
            ("f2.f22", "satellites"), ("f2.f23", "speed"), ("f2.f24", "heading"),
            ("f2.f25", "hdop"), ("f2.f26", "accX"), ("f2.f27", "accY"), ("f2.f28", "accZ"),
            ("f2.f29", "distance"), ("f2.f30", "explosiveDistance"),
            ("f2.f31", "playerLoad"), ("f2.f32", "accumulatedPlayerLoad"),
            ("f2.f33", "bloodOxygenPercentage"), ("f2.f34", "sensorName"),
            ("f2.f35", "staleAt"), ("f2.f36", "expiresAt"),
        ):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        for k, name in (("f2.f12", "hrIsValid"), ("f2.f14", "rrIsValid")):
            if paths.get(k) is not None:
                orig[name] = bool(paths[k])
    elif domain_type == "RadioUnitStatusDomain":
        if (ru_id := _extract_id_domain(paths, "f2.f8")):
            orig["radioUnitIdentifierDomain"] = ru_id
        if paths.get("f2.f9") is not None:
            orig["ownRadioIp"] = paths["f2.f9"]
        if paths.get("f2.f10") is not None:
            orig["sourceRadio"] = paths["f2.f10"]
        if rep_msgs.get("f2.f11"):
            neighbors = []
            for m in rep_msgs["f2.f11"]:
                nb: Dict[str, Any] = {}
                if (n_id := _extract_id_from_map(m, "f1")):
                    nb["radioUnitIdentifierDomain"] = n_id
                for fk, fn in (
                    ("f2", "neighborRadioMacAddress"), ("f3", "neighborRadioIp"),
                    ("f4", "neighborInterfaceName"), ("f7", "neighborRadioSpeed"),
                    ("f8", "distanceToNeighborRadio"), ("f9", "neighborLinkQualityStatus"),
                    ("f10", "neighborRadioStatus"),
                ):
                    if m.get(fk) is not None:
                        nb[fn] = m[fk]
                if (np := _extract_spherical_point_from_map(m, "f6")):
                    nb["neighborPosition"] = np
                if nb:
                    neighbors.append(nb)
            if neighbors:
                orig["neighbors"] = neighbors
    elif domain_type in ("FileBroadcastDomain", "FileDomain"):
        if paths.get("f2.f8") is not None:
            orig["ip"] = paths["f2.f8"]
        fd: Dict[str, Any] = {}
        for k, name in (("f2.f9.f1", "fileType"), ("f2.f9.f2", "fileGuid"), ("f2.f9.f3", "fileName")):
            if paths.get(k) is not None:
                fd[name] = paths[k]
        if fd:
            orig["fileDataClass"] = fd
        if paths.get("f2.f10") is not None:
            orig["fileDataLength"] = paths["f2.f10"]
        if paths.get("f2.f12") is not None:
            orig["fileCID"] = paths["f2.f12"]
        if rep_msgs.get("f2.f13"):
            orig["recipientsBlueforceIdentifiers"] = [p for m in rep_msgs["f2.f13"] if (p := _extract_id_from_map(m))]
        if (grp := _extract_id_domain(paths, "f2.f14")):
            orig["groupRecipientIdentifier"] = grp
    elif domain_type == "JumpMasterDomain":
        if (jm_id := _extract_id_domain(paths, "f2.f8")):
            orig["id"] = jm_id
        if (rep := _extract_id_domain(paths, "f2.f9")):
            orig["reporterId"] = rep
        for k, name in (
            ("f2.f10", "jumpAlias"), ("f2.f11", "jumpType"), ("f2.f13.f1", "jumpAtAGL"),
            ("f2.f14.f1", "openAtAGL"), ("f2.f15", "kFactor"), ("f2.f16.f1", "forwardThrow"),
            ("f2.f17.f1", "aircraftCourse"), ("f2.f18.f1", "safeFactorAssembly"),
            ("f2.f19.f1", "safeFactorLanding"), ("f2.f20", "numberOfElements"),
            ("f2.f23", "description"), ("f2.f24", "status"), ("f2.f25", "r2"),
        ):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        if (dip := _extract_spherical_point_from_map(paths, "f2.f12")):
            orig["desiredImpactPoint"] = dip
        if rep_msgs.get("f2.f22"):
            wps = [pt for m in rep_msgs["f2.f22"] if (pt := _extract_spherical_point_from_map(m))]
            if wps:
                orig["waypoints"] = wps
        if paths.get("f2.f26") is not None:
            orig["isBroadcast"] = bool(paths["f2.f26"])
    elif domain_type == "MissionPlanDomain":
        if (bf := _extract_id_domain(paths, "f2.f10")):
            orig["blueforceIdentifier"] = bf
        if rep_msgs.get("f2.f8"):
            orig["shapeListCount"] = len(rep_msgs["f2.f8"])
        if rep_msgs.get("f2.f9"):
            orig["trackListCount"] = len(rep_msgs["f2.f9"])
        if rep_msgs.get("f2.f11"):
            orig["jumpMasterListCount"] = len(rep_msgs["f2.f11"])
    elif domain_type == "MeasurementDomain":
        if (m_id := _extract_id_domain(paths, "f2.f8")):
            orig["identifier"] = m_id
        if (fr := _extract_id_domain(paths, "f2.f9")):
            orig["fromIdentifier"] = fr
        if (to := _extract_id_domain(paths, "f2.f10")):
            orig["toIdentifier"] = to
        if (fp := _extract_spherical_point_from_map(paths, "f2.f11")):
            orig["fromPosition"] = fp
        if (tp := _extract_spherical_point_from_map(paths, "f2.f12")):
            orig["toPosition"] = tp
        for k, name in (
            ("f2.f13.f1", "rangeProjected"), ("f2.f14.f1", "rangeSlant"),
            ("f2.f15.f1", "bearingFromTo"), ("f2.f16.f1", "bearingToFrom"),
        ):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        if paths.get("f2.f17") is not None:
            orig["isTrackingDisabled"] = bool(paths["f2.f17"])
    elif domain_type == "LineOfSightDomain":
        if (l_id := _extract_id_domain(paths, "f2.f8")):
            orig["identifier"] = l_id
        if (cp := _extract_spherical_point_from_map(paths, "f2.f9")):
            orig["center"] = cp
        for k, name in (("f2.f10.f1", "range"), ("f2.f11.f1", "height")):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        if paths.get("f2.f12") is not None:
            orig["isAttachedToUnit"] = bool(paths["f2.f12"])
        if paths.get("f2.f13") is not None:
            orig["isComplete"] = bool(paths["f2.f13"])
    elif domain_type == "LiveStreamDomain":
        for k, name in (
            ("f2.f8", "itemUuid"), ("f2.f9", "url"), ("f2.f10", "urlName"),
            ("f2.f11", "urlCreateUpdateTime"), ("f2.f13", "container"), ("f2.f17", "klvReportingEntityGuid"),
        ):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        for k, name in (("f2.f12", "isCustomUrl"), ("f2.f14", "isDeleted"), ("f2.f15", "isEdit"), ("f2.f16", "containsKlvMetadata")):
            if paths.get(k) is not None:
                orig[name] = bool(paths[k])
    elif domain_type == "LoginDomain":
        if (lg_id := _extract_id_domain(paths, "f2.f8")):
            orig["loginIdentifier"] = lg_id
        for k, name in (("f2.f12", "loginTokenCreatedAt"), ("f2.f13", "loginTokenLastUpdatedAt")):
            if paths.get(k) is not None:
                orig[name] = paths[k]
    elif domain_type.endswith("EntityActionDomain"):
        for k, name in (("f2.f8", "entityCreatedAt"), ("f2.f9", "entityAction")):
            if paths.get(k) is not None:
                orig[name] = paths[k]
        if (tgt := _extract_id_domain(paths, "f2.f10")):
            orig["targetIdentifier"] = tgt
    elif domain_type.endswith("AssociationDomain"):
        if (as_id := _extract_id_domain(paths, "f2.f8")):
            orig["associationIdentifier"] = as_id
        if (ent := _extract_id_domain(paths, "f2.f9")):
            orig["associatedEntity"] = ent
        if rep_msgs.get("f2.f10"):
            orig["associationList"] = [
                {k: v for k, v in (("associationTnType", m.get("f1")), ("associationTnValue", m.get("f2"))) if v is not None}
                for m in rep_msgs["f2.f10"]
            ]
    else:
        orig["rawFields"] = paths

    return orig


def _decode_wayren_payload_bytes(payload_bytes: bytes, source_hint: str, *, assembled_chunks: int = 1) -> Optional[ParseResult]:
    """Parse a complete (or single-packet) Wayren payload buffer containing *Domain protobuf."""
    m = WAYREN_DOMAIN_RE.search(payload_bytes)
    if not m:
        return None
    name_len = m.group(1)[0]
    domain_bytes = m.group(2)
    if name_len != len(domain_bytes):
        return None

    domain_type = domain_bytes.decode("ascii", errors="ignore")
    pb_start = m.start()
    pb_slice = payload_bytes[pb_start:]
    tag2_pos = 2 + name_len
    if tag2_pos + 1 < len(pb_slice) and pb_slice[tag2_pos] == 0x12:
        body_len, body_off = _decode_varint(pb_slice, tag2_pos + 1)
        if body_len is not None and body_off + body_len <= len(pb_slice):
            pb_slice = pb_slice[: body_off + body_len]

    collected = _walk_protobuf(pb_slice)
    geo = _extract_geo_from_protobuf(collected)
    paths = collected["paths"]
    if domain_type == "FreeTextDomain":
        originator_uuid = str(paths.get("f2.f7.f1") or (collected["uuids"][0] if collected["uuids"] else ""))
        originator_callsign = paths.get("f2.f7.f2")
    else:
        originator_uuid = str(paths.get("f2.f9.f1") or paths.get("f2.f7.f1") or (collected["uuids"][0] if collected["uuids"] else ""))
        originator_callsign = paths.get("f2.f9.f2") or paths.get("f2.f7.f2")
    unit_description: Optional[str] = paths.get("f2.f10") or None
    if domain_type == "TrackDomain" and (paths.get("f2.f13.f1.f1") or len(collected["uuids"]) >= 2):
        unit_uuid = str(paths.get("f2.f13.f1.f1") or collected["uuids"][1])
        real_callsign = paths.get("f2.f13.f2") or paths.get("f2.f13.f1.f2") or originator_callsign
    elif domain_type == "FreeTextDomain":
        unit_uuid = str(paths.get("f2.f8.f1") or originator_uuid)
        real_callsign = str(paths.get("f2.f8.f2") or originator_callsign or "") or None
    elif domain_type in ("ShapeDomain", "RouteDomain", "AlertDomain") and "f2.f8.f1" in paths:
        unit_uuid = str(paths.get("f2.f8.f1") or originator_uuid)
        real_callsign = str(paths.get("f2.f20") or paths.get("f2.f8.f2") or originator_callsign or "") or None
    elif domain_type == "BiometricsDataDomain" and "f2.f8" in paths:
        unit_uuid = str(paths.get("f2.f8") or originator_uuid)
        real_callsign = str(paths.get("f2.f34") or originator_callsign or "") or None
    else:
        unit_uuid = originator_uuid
        real_callsign = originator_callsign
    track_callsign = real_callsign or (unit_uuid[:8] if unit_uuid else source_hint)

    # BiometricsDataDomain direct lat/lon/alt/speed/heading fields if present
    if domain_type == "BiometricsDataDomain" and geo["lat"] is None:
        if isinstance(paths.get("f2.f20"), (int, float)) and isinstance(paths.get("f2.f21"), (int, float)):
            geo["lat"], geo["lon"] = float(paths["f2.f20"]), float(paths["f2.f21"])
        if isinstance(paths.get("f2.f19"), (int, float)):
            geo["alt"] = round(float(paths["f2.f19"]), 2)
        if isinstance(paths.get("f2.f23"), (int, float)):
            geo["speed"] = round(float(paths["f2.f23"]), 2)
        if isinstance(paths.get("f2.f24"), (int, float)):
            geo["bearing"] = round(float(paths["f2.f24"]), 2)

    lat, lon = geo["lat"], geo["lon"]
    tracks: List[ParsedTrack] = []
    if _valid_coords(lat, lon):
        tracks.append(
            ParsedTrack(
                serial_number=unit_uuid or track_callsign,
                callsign=track_callsign,
                display_name=f"{real_callsign} ({unit_uuid[:8]})" if real_callsign and unit_uuid else track_callsign,
                latitude=round(lat, 6),
                longitude=round(lon, 6),
                altitude_m=geo["alt"],
                speed_kph=geo["speed"],
                heading_deg=geo["bearing"],
                accuracy_m=geo["accuracy"],
                recorded_at=_utc_now_iso(),
                raw_type=f"WAYREN:{domain_type}",
                remarks=unit_description or f"Wayren LAN UDP:14000 ({assembled_chunks} chunk{'s' if assembled_chunks > 1 else ''})",
            )
        )

    parts = [f"[Wayren {domain_type}]"]
    if unit_uuid:
        parts.append(f"unit={unit_uuid}")
    if real_callsign:
        parts.append(f"callsign={real_callsign}")
    if unit_description:
        parts.append(f"remark={unit_description!r}")
    if domain_type == "FreeTextDomain" and paths.get("f2.f14"):
        parts.append(f"msg={paths.get('f2.f14')!r}")
    if domain_type == "AlertDomain" and paths.get("f2.f9") is not None:
        parts.append(f"severity={paths.get('f2.f9')}")
    if domain_type == "BiometricsDataDomain" and paths.get("f2.f10") is not None:
        parts.append(f"hr={paths.get('f2.f10')}bpm")
    if _valid_coords(lat, lon):
        parts.append(f"GPS=({lat:.6f}, {lon:.6f})")
    if geo["alt"] is not None:
        parts.append(f"alt={geo['alt']}m")
    if geo["accuracy"] is not None:
        parts.append(f"ce={geo['accuracy']}m")
    if geo["speed"] is not None:
        parts.append(f"spd={geo['speed']}")
    if geo["bearing"] is not None:
        parts.append(f"bearing={geo['bearing']}°")
    if assembled_chunks > 1:
        parts.append(f"[{assembled_chunks}frags]")
    if not _valid_coords(lat, lon) and domain_type in ("BlueforceDomain", "TrackDomain", "PointDomain", "UnitDomain"):
        parts.append("(no GPS lat/lon in packet)")

    # Build rich event / file metadata across all MIMS Wayren Domains
    mims_event: Optional[Dict[str, Any]] = None
    file_transfer: Optional[Dict[str, Any]] = None
    if domain_type in ("FileBroadcastDomain", "FileDomain"):
        fguid = str(paths.get("f2.f9.f2") or paths.get("f2.f1.f9.f2") or unit_uuid or "")
        fname = str(paths.get("f2.f9.f3") or paths.get("f2.f1.f9.f3") or "")
        blobs = collected.get("blobs", {})
        payload_blob = blobs.get("f2.f11") or blobs.get("f2.f1.f11") or (next(iter(blobs.values())) if blobs else b"")
        if payload_blob:
            mime, ext = _detect_file_mime(payload_blob, fname)
            safe_name = fname or f"{fguid or 'wayren-file'}{ext}"
            file_transfer = {
                "source": f"WAYREN:{domain_type}",
                "guid": fguid or None,
                "filename": safe_name,
                "mime_type": mime,
                "size_bytes": len(payload_blob),
                "expected_bytes": paths.get("f2.f10") or len(payload_blob),
                "data_bytes": payload_blob,
            }
            parts.append(f"file={safe_name!r} ({len(payload_blob)}B)")
    elif domain_type == "FreeTextDomain":
        mims_event = {
            "kind": "FreeText/Chat",
            "action": "FREE_TXT",
            "guid": unit_uuid or None,
            "originator": originator_callsign or real_callsign,
            "originator_guid": originator_uuid,
            "chat_name": paths.get("f2.f9.f2") or paths.get("f2.f9"),
            "text": paths.get("f2.f14"),
            "domain": domain_type,
        }
    elif domain_type == "AlertDomain":
        sev_map = {0: "GREEN", 1: "YELLOW", 2: "RED"}
        sev_val = paths.get("f2.f9")
        mims_event = {
            "kind": "Alert/SOS",
            "action": "TRK_EMRGC_TX",
            "guid": paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f8.f2") or real_callsign,
            "severity": sev_map.get(sev_val, sev_val),
            "originator": originator_callsign or paths.get("f2.f10.f2"),
            "domain": domain_type,
        }
    elif domain_type == "ShapeDomain":
        dtype_map = {0: "POLYLINE", 1: "RECTANGLE", 2: "CIRCLE", 3: "IRREGULAR"}
        pts = (collected.get("repeated_msgs") or {}).get("f2.f14") or []
        mims_event = {
            "kind": "Shape/Area",
            "action": "AREA_RX",
            "guid": unit_uuid,
            "name": paths.get("f2.f20") or paths.get("f2.f8.f2") or real_callsign,
            "drawing_type": dtype_map.get(paths.get("f2.f12"), paths.get("f2.f12")),
            "points_count": len(pts),
            "description": paths.get("f2.f25"),
            "sidc": paths.get("f2.f27"),
            "lat": round(lat, 6) if lat is not None else None,
            "lon": round(lon, 6) if lon is not None else None,
            "domain": domain_type,
        }
    elif domain_type == "RouteDomain":
        wps = (collected.get("repeated_msgs") or {}).get("f2.f10") or []
        mims_event = {
            "kind": "Route",
            "action": "ROUTE_RX",
            "guid": unit_uuid,
            "name": paths.get("f2.f8.f2") or real_callsign,
            "originator": paths.get("f2.f9.f2") or originator_callsign,
            "points_count": len(wps),
            "domain": domain_type,
        }
    elif domain_type == "BiometricsDataDomain":
        mims_event = {
            "kind": "Biometrics",
            "action": "BIOMETRICS",
            "guid": paths.get("f2.f8") or unit_uuid,
            "name": paths.get("f2.f34") or real_callsign,
            "heart_rate": paths.get("f2.f10"),
            "hrv": paths.get("f2.f11"),
            "resp_rate": paths.get("f2.f13"),
            "skin_temp": paths.get("f2.f15"),
            "core_temp": paths.get("f2.f16"),
            "spo2": paths.get("f2.f33"),
            "domain": domain_type,
        }
    elif domain_type == "RadioUnitStatusDomain":
        nbs = (collected.get("repeated_msgs") or {}).get("f2.f11") or []
        mims_event = {
            "kind": "RadioStatus",
            "action": "RADIO_DATA",
            "guid": paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f8.f2") or real_callsign,
            "own_ip": paths.get("f2.f9"),
            "neighbors_count": len(nbs),
            "domain": domain_type,
        }
    elif domain_type == "JumpMasterDomain":
        wps = (collected.get("repeated_msgs") or {}).get("f2.f22") or []
        mims_event = {
            "kind": "JumpMaster",
            "action": "JM",
            "guid": paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f10") or real_callsign,
            "points_count": len(wps),
            "domain": domain_type,
        }
    elif domain_type == "MeasurementDomain":
        mims_event = {
            "kind": "Measurement",
            "action": "MEASUREMENT",
            "guid": paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f8.f2") or real_callsign,
            "range_m": paths.get("f2.f13.f1") or paths.get("f2.f14.f1"),
            "domain": domain_type,
        }
    elif domain_type == "LineOfSightDomain":
        mims_event = {
            "kind": "LineOfSight",
            "action": "LINE_OF_SIGHT",
            "guid": paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f8.f2") or real_callsign,
            "range_m": paths.get("f2.f10.f1"),
            "domain": domain_type,
        }
    elif domain_type == "LiveStreamDomain":
        mims_event = {
            "kind": "LiveStream",
            "action": "LIVE_STREAM",
            "guid": paths.get("f2.f8") or unit_uuid,
            "name": paths.get("f2.f10") or real_callsign,
            "url": paths.get("f2.f9"),
            "domain": domain_type,
        }
    elif domain_type in ("MissionPlanDomain", "LoginDomain"):
        mims_event = {
            "kind": domain_type.replace("Domain", ""),
            "action": domain_type,
            "guid": unit_uuid,
            "name": real_callsign,
            "domain": domain_type,
        }
    elif domain_type.endswith("EntityActionDomain") or domain_type.endswith("AssociationDomain"):
        act_map = {0: "DELETE", 1: "LOST", 2: "DROP"}
        act_val = paths.get("f2.f9") if domain_type.endswith("EntityActionDomain") else None
        mims_event = {
            "kind": "Control/Action",
            "action": act_map.get(act_val, domain_type) if act_val is not None else domain_type,
            "guid": paths.get("f2.f10.f1") or paths.get("f2.f8.f1") or unit_uuid,
            "name": paths.get("f2.f10.f2") or paths.get("f2.f9.f2") or real_callsign,
            "domain": domain_type,
        }

    extra_payload: Dict[str, Any] = {
        "original": _build_wayren_original_dict(domain_type, paths, collected),
        "wayren": {
            "domain": domain_type,
            "unit_uuid": unit_uuid or None,
            "callsign": real_callsign,
            "originator_callsign": originator_callsign,
            "description": unit_description,
            "latitude": round(lat, 6) if lat is not None else None,
            "longitude": round(lon, 6) if lon is not None else None,
            "altitude_m": geo["alt"],
            "accuracy_m": geo["accuracy"],
            "speed": geo["speed"],
            "bearing_deg": geo["bearing"],
            "sidc": paths.get("f2.f13.f3") or paths.get("f2.f27"),
            "message_text": paths.get("f2.f14") if domain_type == "FreeTextDomain" else None,
            "assembled_chunks": assembled_chunks,
            "labels": collected["labels"],
            "doubles": collected["doubles"],
            "paths": paths,
        }
    }
    if mims_event is not None:
        extra_payload["mims_event"] = mims_event
    if file_transfer is not None:
        extra_payload["file_transfer"] = file_transfer

    return ParseResult(
        fmt="wayren_domain",
        tracks=tracks,
        text_preview=" ".join(parts),
        extra=extra_payload,
    )


MAX_WAYREN_MSG_BYTES = 32 * 1024 * 1024  # Support large FileDomain / FileBroadcastDomain payloads (>64 KB)


def _split_wayren_chunks(raw_bytes: bytes) -> List[Dict[str, Any]]:
    """Extract one or more Wayren sync chunks (80 00 00 00) packed in a UDP datagram."""
    if len(raw_bytes) < 24 or raw_bytes[:20] == b"\x00" * 20:
        return []
    if raw_bytes[:4] != b"\x80\x00\x00\x00":
        return []

    first_msg_id = raw_bytes[8:16]
    starts: List[int] = [0]
    search_from = 20
    while True:
        pos = raw_bytes.find(b"\x80\x00\x00\x00", search_from)
        if pos == -1 or pos + 20 > len(raw_bytes):
            break
        cand_ts = struct.unpack_from(">I", raw_bytes, pos + 4)[0]
        cand_msg = raw_bytes[pos + 8 : pos + 16]
        cand_offset = struct.unpack_from(">I", raw_bytes, pos + 16)[0]
        plausible_hdr = (1_500_000_000 <= cand_ts <= 2_500_000_000) or (
            cand_msg == first_msg_id and (cand_offset == 0 or cand_offset % 200 == 0)
        )
        if plausible_hdr and cand_offset <= MAX_WAYREN_MSG_BYTES:
            if cand_offset == 0 and pos + 24 <= len(raw_bytes):
                cand_total = struct.unpack_from("<I", raw_bytes, pos + 20)[0]
                if 20 <= cand_total <= MAX_WAYREN_MSG_BYTES:
                    starts.append(pos)
            elif cand_offset > 0:
                starts.append(pos)
        search_from = pos + 4

    chunks: List[Dict[str, Any]] = []
    for idx, pos in enumerate(starts):
        end = starts[idx + 1] if idx + 1 < len(starts) else len(raw_bytes)
        if pos + 20 > end:
            continue
        msg_id = raw_bytes[pos + 8 : pos + 16].hex()
        offset = struct.unpack_from(">I", raw_bytes, pos + 16)[0]
        if offset == 0:
            if pos + 24 > end:
                continue
            total_len = struct.unpack_from("<I", raw_bytes, pos + 20)[0]
            if not (20 <= total_len <= MAX_WAYREN_MSG_BYTES):
                continue
            data = raw_bytes[pos + 24 : end]
            chunks.append({"msg_id": msg_id, "offset": 0, "total_len": total_len, "data": data})
        else:
            data = raw_bytes[pos + 20 : end]
            chunks.append({"msg_id": msg_id, "offset": offset, "total_len": None, "data": data})
    return chunks


class WayrenFragmentAssembler:
    """Stateful reassembler for multi-fragment Wayren UDP:14000 messages."""

    def __init__(self, ttl_sec: float = 1800.0, max_pending: int = 64) -> None:
        self._ttl_sec = ttl_sec
        self._max_pending = max_pending
        self._pending: Dict[str, Dict[str, Any]] = {}

    def clear(self) -> None:
        self._pending.clear()

    def _prune_locked(self, now_monotonic: float) -> None:
        expired = [k for k, v in self._pending.items() if now_monotonic - v["ts"] > self._ttl_sec]
        for k in expired:
            self._pending.pop(k, None)
        while len(self._pending) > self._max_pending:
            oldest_key = min(self._pending.items(), key=lambda kv: kv[1]["ts"])[0]
            self._pending.pop(oldest_key, None)

    def feed_and_parse(
        self,
        raw_bytes: bytes,
        source_hint: str,
        *,
        now_monotonic: Optional[float] = None,
    ) -> Optional[ParseResult]:
        import time as _time

        now = _time.monotonic() if now_monotonic is None else now_monotonic
        chunks = _split_wayren_chunks(raw_bytes)
        if not chunks:
            return None

        self._prune_locked(now)
        last_domain_res: Optional[ParseResult] = None
        last_msg_id = chunks[0]["msg_id"]

        for ch in chunks:
            msg_id = ch["msg_id"]
            last_msg_id = msg_id
            entry = self._pending.get(msg_id)
            if entry is None:
                entry = {
                    "ts": now,
                    "started_mono": now,
                    "started_at": _utc_now_iso(),
                    "total_len": None,
                    "chunks": {},
                    "bytes_received": 0,
                }
                self._pending[msg_id] = entry
            entry["ts"] = now
            if ch["total_len"] is not None:
                entry["total_len"] = ch["total_len"]
            if ch["offset"] not in entry["chunks"]:
                entry["bytes_received"] += len(ch["data"])
            entry["chunks"][ch["offset"]] = ch["data"]

            assembled = self._try_assemble(entry)
            if assembled is not None:
                chunk_count = len(entry["chunks"])
                self._pending.pop(msg_id, None)
                decoded = _decode_wayren_payload_bytes(assembled, source_hint, assembled_chunks=chunk_count)
                if decoded is not None:
                    last_domain_res = decoded

        if last_domain_res is not None:
            return last_domain_res

        # Check if raw packet still carries a readable *Domain directly even if partial
        direct = _decode_wayren_payload_bytes(raw_bytes, source_hint, assembled_chunks=len(chunks))
        if direct is not None:
            return direct

        pending_entry = self._pending.get(last_msg_id)
        if pending_entry is not None:
            have_offsets = sorted(pending_entry["chunks"].keys())
            tot = pending_entry["total_len"]
            summary = (
                f"offsets={have_offsets}"
                if len(have_offsets) <= 8
                else f"chunks={len(have_offsets)} range={have_offsets[0]}..{have_offsets[-1]}"
            )
            return ParseResult(
                fmt="wayren_fragment",
                tracks=[],
                text_preview=f"[Wayren Fragment] msg={last_msg_id[:8]} {summary} total={tot or '?'}",
                extra={
                    "wayren": {
                        "domain": "FragmentPending",
                        "msg_id": last_msg_id,
                        "chunk_count": len(have_offsets),
                        "bytes_received": pending_entry["bytes_received"],
                        "min_offset": have_offsets[0],
                        "max_offset": have_offsets[-1],
                        "offsets": have_offsets if len(have_offsets) <= 12 else [have_offsets[0], have_offsets[-1]],
                        "total_len": tot,
                    }
                },
            )
        return None

    def get_pending_transfers(self, now_monotonic: Optional[float] = None) -> List[Dict[str, Any]]:
        """Summarize multi-chunk transfers currently in progress (e.g., Wayren image/file streams)."""
        import time as _time

        now = _time.monotonic() if now_monotonic is None else now_monotonic
        self._prune_locked(now)
        transfers: List[Dict[str, Any]] = []
        for msg_id, entry in self._pending.items():
            offsets = sorted(entry["chunks"].keys())
            if not offsets:
                continue
            elapsed = max(0.2, now - entry.get("started_mono", now))
            bytes_rx = entry.get("bytes_received", 0)
            tot = entry.get("total_len")
            est_total = tot or (offsets[-1] + len(entry["chunks"][offsets[-1]]))
            pct = round(min(99.9, (bytes_rx / tot) * 100.0), 1) if tot else round(min(99.0, (bytes_rx / max(1, est_total)) * 100.0), 1)
            transfers.append(
                {
                    "msg_id": msg_id,
                    "chunks_received": len(offsets),
                    "bytes_received": bytes_rx,
                    "min_offset": offsets[0],
                    "max_offset": offsets[-1],
                    "total_len": tot,
                    "estimated_total_bytes": est_total,
                    "percent": pct,
                    "rate_bps": round(bytes_rx / elapsed),
                    "started_at": entry.get("started_at"),
                    "idle_sec": round(now - entry["ts"], 1),
                    "active": (now - entry["ts"]) <= 10.0,
                }
            )
        transfers.sort(key=lambda t: t["idle_sec"])
        return transfers

    @staticmethod
    def _try_assemble(entry: Dict[str, Any]) -> Optional[bytes]:
        total_len = entry.get("total_len")
        chunk_map: Dict[int, bytes] = entry.get("chunks", {})
        if not total_len or 0 not in chunk_map:
            return None

        # Wayren segments [uint32 total_len || payload] in 200-byte stream chunks:
        # offset=0 carries 4B total_len + 196B payload[0:196], so chunk offsets > 0 map to (offset - 4).
        ordered = sorted(chunk_map.items(), key=lambda kv: kv[0])
        covered = 0
        for off, data in ordered:
            payload_off = 0 if off == 0 else max(0, off - 4)
            if payload_off > covered:
                return None
            covered = max(covered, payload_off + len(data))
            if covered >= total_len:
                break
        if covered < total_len:
            return None

        buf = bytearray(total_len)
        for off, data in ordered:
            payload_off = 0 if off == 0 else max(0, off - 4)
            if payload_off >= total_len:
                continue
            copy_len = min(len(data), total_len - payload_off)
            buf[payload_off : payload_off + copy_len] = data[:copy_len]
        return bytes(buf)


def _parse_wayren_udp_packet(raw_bytes: bytes, source_hint: str) -> Optional[ParseResult]:
    """Decode single-packet Wayren FO-FDC MC (UDP 14000) DomainEnvelope & Sync control packets."""
    if len(raw_bytes) >= 24 and raw_bytes[:20] == b"\x00" * 20:
        return ParseResult(
            fmt="wayren_sync_ctrl",
            tracks=[],
            text_preview=f"[Wayren FO-FDC MC Sync Beacon] {len(raw_bytes)} bytes",
            extra={"wayren": {"domain": "SyncControl", "size_bytes": len(raw_bytes)}},
        )

    chunks = _split_wayren_chunks(raw_bytes)
    if chunks:
        # Try stateless single-datagram reassembly (handles multi-chunk datagrams like seq=29 directly!)
        tmp_assembler = WayrenFragmentAssembler()
        res = tmp_assembler.feed_and_parse(raw_bytes, source_hint)
        if res is not None:
            return res

    direct = _decode_wayren_payload_bytes(raw_bytes, source_hint, assembled_chunks=1)
    if direct is not None:
        return direct

    if len(raw_bytes) >= 24 and raw_bytes[:4] == b"\x80\x00\x00\x00":
        return ParseResult(
            fmt="wayren_sync_ctrl",
            tracks=[],
            text_preview=f"[Wayren FO-FDC MC Sync Beacon] {len(raw_bytes)} bytes",
            extra={"wayren": {"domain": "SyncControl", "size_bytes": len(raw_bytes)}},
        )

    return None


def parse_payload(
    raw_bytes: bytes,
    source_hint: str = "BLACKBOX-UNKNOWN",
    *,
    wayren_assembler: Optional[WayrenFragmentAssembler] = None,
) -> ParseResult:
    """Decode raw bytes from Blackbox/Wayren/MIMS into normalized tracks."""
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    preview = text[:300]

    if "<event" in text.lower() and "<point" in text.lower():
        tracks = _parse_cot_xml(text, source_hint)
        cot_raw = {
            "format": "cot_xml",
            "raw_xml": text,
        }
        return ParseResult(fmt="cot_xml", tracks=tracks, text_preview=preview, extra={"original": cot_raw})

    if NMEA_SENTENCE_RE.search(text):
        tracks = _parse_nmea(text, source_hint)
        return ParseResult(fmt="nmea", tracks=tracks, text_preview=preview, extra={"original": {"format": "nmea", "sentences": NMEA_SENTENCE_RE.findall(text)}})

    if text.startswith("{") or text.startswith("["):
        tracks, err, mims_event, raw_json = _parse_json(text, source_hint)
        extra: Dict[str, Any] = {}
        if mims_event:
            extra["mims_event"] = mims_event
        if raw_json is not None:
            extra["original"] = raw_json
        return ParseResult(fmt="json", tracks=tracks, text_preview=preview, error=err, extra=extra)

    tcp_file_res = _parse_mims_tcp_file(raw_bytes)
    if tcp_file_res is not None:
        return tcp_file_res

    ptt_res = _parse_virtual_ptt_rtp(raw_bytes, source_hint)
    if ptt_res is not None:
        return ptt_res

    if wayren_assembler is not None and len(raw_bytes) >= 24 and raw_bytes[:4] == b"\x80\x00\x00\x00":
        wayren_res = wayren_assembler.feed_and_parse(raw_bytes, source_hint)
        if wayren_res is not None:
            return wayren_res

    wayren_res = _parse_wayren_udp_packet(raw_bytes, source_hint)
    if wayren_res is not None:
        return wayren_res

    proto3_res = _decode_scytalys_proto3(raw_bytes, source_hint)
    if proto3_res is not None:
        return proto3_res

    return ParseResult(fmt="raw_unknown", tracks=[], text_preview=preview)
