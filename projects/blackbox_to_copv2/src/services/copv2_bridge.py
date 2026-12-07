"""COPv2 canonical payload mapping and optional HTTP Ingest forwarding."""

from __future__ import annotations

import ipaddress
import logging
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx

from src.parsers.packet_parser import ParsedTrack

logger = logging.getLogger("blackbox_to_copv2.bridge")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def track_to_sse_position(track: ParsedTrack, received_at: Optional[str] = None) -> Dict[str, Any]:
    """Convert ParsedTrack to COPv2 `useGlobalTracking` SSE position schema."""
    now_iso = received_at or _utc_now_iso()
    serial = track.serial_number.strip()
    identity_key = f"BLACKBOX:SERIAL_NUMBER:{serial}"
    pos_id = f"pos-bb-{int(time.time() * 1000)}-{uuid.uuid4().hex[:6]}"

    payload: Dict[str, Any] = {
        "positionId": pos_id,
        "sourceSystem": "BLACKBOX",
        "identityType": "SERIAL_NUMBER",
        "serialNumber": serial,
        "identityKey": identity_key,
        "normalizedIdentity": identity_key,
        "callsign": track.callsign,
        "displayName": track.display_name,
        "assetDomain": track.asset_domain,
        "equipmentType": track.equipment_type,
        "channel": "BLACKBOX",
        "serviceBranch": track.service_branch,
        "latitude": track.latitude,
        "longitude": track.longitude,
        "recordedAt": track.recorded_at or now_iso,
        "receivedAt": now_iso,
    }
    if track.altitude_m is not None:
        payload["altitudeM"] = track.altitude_m
    if track.speed_kph is not None:
        payload["speedKph"] = track.speed_kph
    if track.heading_deg is not None:
        payload["headingDeg"] = track.heading_deg
    if track.accuracy_m is not None:
        payload["accuracyM"] = track.accuracy_m
    if track.extra:
        for k in (
            "action", "guid", "trackIU", "tactMode", "tq", "nonRangerOriginated",
            "missionName", "missionType", "originator", "sidc", "liveStreamUri",
            "unitIpList", "assoc_tns", "trackAltitudeFt", "relatedImageGuids",
        ):
            if k in track.extra and track.extra[k] is not None:
                payload[k] = track.extra[k]
    return payload


def track_to_ingest_record(
    track: ParsedTrack,
    mission_id: str = "",
    received_at: Optional[str] = None,
) -> Dict[str, Any]:
    """Convert ParsedTrack to COPv2 POST `/api/v1/tracking/positions` payload item."""
    now_iso = received_at or _utc_now_iso()
    chanel = "AIR" if track.asset_domain == "AIR" else ("GPS_WHITE_BOX_BOAT" if track.asset_domain == "SEA" else "GPS_WHITE_BOX")
    record: Dict[str, Any] = {
        "deviceId": track.serial_number,
        "transactionId": f"bb-{track.serial_number}-{int(time.time() * 1000)}-{uuid.uuid4().hex[:4]}",
        "chanel": chanel,
        "sourceSystem": "BLACKBOX",
        "serviceBranch": track.service_branch,
        "callsign": track.callsign,
        "name": track.display_name,
        "timestamp": track.recorded_at or now_iso,
        "remark": track.remarks or f"Blackbox ({track.raw_type or 'stream'})",
        "latitude": track.latitude,
        "longitude": track.longitude,
        "altitude": round(track.altitude_m or 0),
        "speed": round(track.speed_kph or 0, 2),
        "heading": round(track.heading_deg or 0),
    }
    if mission_id.strip():
        record["missionId"] = mission_id.strip()
    return record


@dataclass
class ForwardStats:
    forwarded_batches: int = 0
    forwarded_positions: int = 0
    failed_batches: int = 0
    last_status: str = "disabled"
    last_error: str = ""
    last_forwarded_at: str = ""


def _is_local_or_private_url(url: str) -> bool:
    host = (urlparse(url).hostname or "").strip().lower()
    if host in ("localhost", "127.0.0.1", "::1"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_private or ip.is_loopback or ip.is_link_local
    except ValueError:
        return False


class Copv2Bridge:
    """Forwards normalized Blackbox tracks to a remote/local COPv2 Ingest endpoint."""

    def __init__(
        self,
        ingest_url: str,
        api_key: str = "",
        mission_id: str = "",
        enabled: bool = False,
    ) -> None:
        self.ingest_url = ingest_url
        self.api_key = api_key
        self.mission_id = mission_id
        self.enabled = enabled
        self.stats = ForwardStats(last_status="ready" if enabled else "disabled")
        self._client = httpx.Client(timeout=5.0)
        self._direct_client = httpx.Client(timeout=5.0, trust_env=False)

    def configure(
        self,
        *,
        enabled: Optional[bool] = None,
        ingest_url: Optional[str] = None,
        api_key: Optional[str] = None,
        mission_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if enabled is not None:
            self.enabled = enabled
        if ingest_url is not None and ingest_url.strip():
            self.ingest_url = ingest_url.strip()
        if api_key is not None:
            self.api_key = api_key.strip()
        if mission_id is not None:
            self.mission_id = mission_id.strip()
        self.stats.last_status = "ready" if self.enabled else "disabled"
        return self.get_config()

    def get_config(self) -> Dict[str, Any]:
        return {
            "enabled": self.enabled,
            "ingest_url": self.ingest_url,
            "has_api_key": bool(self.api_key),
            "mission_id": self.mission_id,
            "stats": {
                "forwarded_batches": self.stats.forwarded_batches,
                "forwarded_positions": self.stats.forwarded_positions,
                "failed_batches": self.stats.failed_batches,
                "last_status": self.stats.last_status,
                "last_error": self.stats.last_error,
                "last_forwarded_at": self.stats.last_forwarded_at,
            },
        }

    def forward_tracks(self, tracks: List[ParsedTrack]) -> bool:
        """Push parsed tracks to COPv2 Ingest endpoint when forwarding is enabled."""
        if not self.enabled or not tracks:
            return False

        payload = [track_to_ingest_record(t, mission_id=self.mission_id) for t in tracks]
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["x-api-key"] = self.api_key

        try:
            client = self._direct_client if _is_local_or_private_url(self.ingest_url) else self._client
            res = client.post(self.ingest_url, json=payload, headers=headers)
            res.raise_for_status()
            self.stats.forwarded_batches += 1
            self.stats.forwarded_positions += len(payload)
            self.stats.last_status = f"ok ({res.status_code})"
            self.stats.last_error = ""
            self.stats.last_forwarded_at = _utc_now_iso()
            return True
        except Exception as exc:
            self.stats.failed_batches += 1
            self.stats.last_status = "error"
            self.stats.last_error = str(exc)
            logger.warning("COPv2 ingest forward error: %s", exc)
            return False

    def close(self) -> None:
        self._client.close()
        self._direct_client.close()
