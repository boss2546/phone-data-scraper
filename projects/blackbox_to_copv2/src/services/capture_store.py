"""Thread-safe packet capture ring buffer, JSONL logger, and SSE fan-out store."""

from __future__ import annotations

import asyncio
import json
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Tuple

from config.settings import CAPTURES_DIR
from src.parsers.packet_parser import WayrenFragmentAssembler, parse_payload
from src.services.copv2_bridge import Copv2Bridge, track_to_ingest_record, track_to_sse_position


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


class CaptureStore:
    """Stores raw packet captures, active BLACKBOX tracks, and notifies SSE subscribers."""

    def __init__(
        self,
        captures_dir: Path = CAPTURES_DIR,
        bridge: Optional[Copv2Bridge] = None,
        max_captures: int = 200,
    ) -> None:
        self.captures_dir = captures_dir
        self.captures_dir.mkdir(parents=True, exist_ok=True)
        self.files_dir = self.captures_dir / "files"
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self.bridge = bridge
        self._lock = threading.Lock()
        self._captures: Deque[Dict[str, Any]] = deque(maxlen=max_captures)
        self._tracks: Dict[str, Dict[str, Any]] = {}
        self._wayren_units: Dict[str, Dict[str, Any]] = {}
        self._events: Deque[Dict[str, Any]] = deque(maxlen=120)
        self._files: Deque[Dict[str, Any]] = deque(maxlen=50)
        self._file_paths: Dict[str, Tuple[Path, str]] = {}
        self._wayren_assembler = WayrenFragmentAssembler()
        self._sse_subscribers: List[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []
        self._total_packets = 0
        self._total_tracks_decoded = 0
        self._sync_beacon_count = 0
        self._last_sync_beacon_at: Optional[str] = None
        self._started_at = _utc_now_iso()

    def subscribe_sse(self, loop: asyncio.AbstractEventLoop) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        with self._lock:
            self._sse_subscribers.append((loop, q))
        return q

    def unsubscribe_sse(self, queue: asyncio.Queue) -> None:
        with self._lock:
            self._sse_subscribers = [(lp, q) for lp, q in self._sse_subscribers if q is not queue]

    def _broadcast_sse(self, positions: List[Dict[str, Any]]) -> None:
        if not positions:
            return
        with self._lock:
            subs = list(self._sse_subscribers)

        for loop, q in subs:
            if loop.is_closed():
                continue

            def _put(target_q: asyncio.Queue = q, items: List[Dict[str, Any]] = positions) -> None:
                if target_q.full():
                    try:
                        target_q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                target_q.put_nowait(items)

            try:
                loop.call_soon_threadsafe(_put)
            except RuntimeError:
                pass

    def _append_capture_log(self, entry: Dict[str, Any]) -> None:
        day = datetime.now(timezone.utc).strftime("%Y%m%d")
        log_file = self.captures_dir / f"packets_{day}.jsonl"
        try:
            with open(log_file, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            pass

    def record_packet(
        self,
        transport: str,
        listen_port: int,
        remote_ip: str,
        remote_port: int,
        raw_bytes: bytes,
    ) -> Dict[str, Any]:
        """Parse an incoming packet, persist raw audit record, and fan out COPv2 events."""
        now_iso = _utc_now_iso()
        default_serial = f"BB-{remote_ip.replace('.', '-')}"
        with self._lock:
            parsed = parse_payload(raw_bytes, source_hint=default_serial, wayren_assembler=self._wayren_assembler)

        sse_positions = [track_to_sse_position(t, received_at=now_iso) for t in parsed.tracks]
        ingest_preview = [
            track_to_ingest_record(t, mission_id=self.bridge.mission_id if self.bridge else "", received_at=now_iso)
            for t in parsed.tracks
        ]

        file_meta: Optional[Dict[str, Any]] = None
        raw_ft = parsed.extra.get("file_transfer")
        if isinstance(raw_ft, dict) and isinstance(raw_ft.get("data_bytes"), (bytes, bytearray)):
            file_meta = self._persist_received_file(
                data=bytes(raw_ft["data_bytes"]),
                filename=str(raw_ft.get("filename") or "file.bin"),
                guid=raw_ft.get("guid"),
                mime_type=str(raw_ft.get("mime_type") or "application/octet-stream"),
                source=str(raw_ft.get("source") or transport.upper()),
                remote=f"{remote_ip}:{remote_port}",
                received_at=now_iso,
            )

        mims_event = parsed.extra.get("mims_event")
        if isinstance(mims_event, dict):
            ev_record = {
                **{k: v for k, v in mims_event.items() if k != "raw"},
                "transport": f"{transport.upper()}:{listen_port}",
                "remote": f"{remote_ip}:{remote_port}",
                "received_at": now_iso,
            }
        else:
            ev_record = None

        with self._lock:
            self._total_packets += 1
            seq = self._total_packets
            self._total_tracks_decoded += len(sse_positions)

            capture_entry = {
                "seq": seq,
                "received_at": now_iso,
                "transport": transport.upper(),
                "listen_port": listen_port,
                "remote": f"{remote_ip}:{remote_port}",
                "size_bytes": len(raw_bytes),
                "format": parsed.fmt,
                "parsed_tracks_count": len(sse_positions),
                "parse_error": parsed.error,
                "text_preview": parsed.text_preview,
                "hex_preview": raw_bytes[:2048].hex(" "),
                "original": parsed.extra.get("original"),
                "wayren": parsed.extra.get("wayren"),
                "mims_event": ev_record,
                "file_transfer": file_meta,
                "copv2_positions": sse_positions,
                "copv2_ingest_sample": ingest_preview,
            }
            self._captures.appendleft(capture_entry)
            if ev_record is not None:
                self._events.appendleft({**ev_record, "seq": seq, "original": parsed.extra.get("original")})
            if file_meta is not None:
                self._files.appendleft({**file_meta, "seq": seq})

            wayren_info = parsed.extra.get("wayren")
            if isinstance(wayren_info, dict):
                self._upsert_wayren_unit_locked(
                    wayren_info=wayren_info,
                    transport=transport.upper(),
                    listen_port=listen_port,
                    remote_ip=remote_ip,
                    now_iso=now_iso,
                    preview=parsed.text_preview,
                    seq=seq,
                    size_bytes=len(raw_bytes),
                    hex_preview=capture_entry["hex_preview"],
                    original=parsed.extra.get("original"),
                    mims_event=ev_record,
                    copv2_positions=sse_positions,
                )

            for pos in sse_positions:
                self._tracks[pos["identityKey"]] = {
                    **pos,
                    "transport": transport.upper(),
                    "remote": f"{remote_ip}:{remote_port}",
                    "format": parsed.fmt,
                    "lastSeq": seq,
                    "lastSizeBytes": len(raw_bytes),
                    "lastPreview": parsed.text_preview,
                    "lastOriginal": parsed.extra.get("original"),
                    "lastMimsEvent": ev_record,
                }

        self._append_capture_log(capture_entry)
        self._broadcast_sse(sse_positions)

        if self.bridge and parsed.tracks:
            self.bridge.forward_tracks(parsed.tracks)

        return capture_entry

    def _upsert_wayren_unit_locked(
        self,
        *,
        wayren_info: Dict[str, Any],
        transport: str,
        listen_port: int,
        remote_ip: str,
        now_iso: str,
        preview: str,
        seq: Optional[int] = None,
        size_bytes: Optional[int] = None,
        hex_preview: Optional[str] = None,
        original: Any = None,
        mims_event: Optional[Dict[str, Any]] = None,
        copv2_positions: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        domain = str(wayren_info.get("domain") or "Wayren")
        if domain == "SyncControl":
            self._sync_beacon_count += 1
            self._last_sync_beacon_at = now_iso
            return
        if domain == "FragmentPending":
            return

        unit_uuid = str(wayren_info.get("unit_uuid") or "")
        key = unit_uuid or f"{remote_ip}:{listen_port}:{domain}"
        prev = self._wayren_units.get(key, {})

        lat = wayren_info.get("latitude")
        lon = wayren_info.get("longitude")
        bearing = wayren_info.get("bearing_deg")
        spd = wayren_info.get("speed")
        alt = wayren_info.get("altitude_m")
        acc = wayren_info.get("accuracy_m")
        callsign = wayren_info.get("callsign")
        description = wayren_info.get("description")
        originator_cs = wayren_info.get("originator_callsign")
        sidc = wayren_info.get("sidc")
        has_new_gps = lat is not None and lon is not None

        self._wayren_units[key] = {
            "key": key,
            "unitUuid": unit_uuid or prev.get("unitUuid"),
            "callsign": callsign if callsign is not None else prev.get("callsign"),
            "originatorCallsign": originator_cs if originator_cs is not None else prev.get("originatorCallsign"),
            "description": description if description is not None else prev.get("description"),
            "sidc": sidc if sidc is not None else prev.get("sidc"),
            "domain": domain,
            "transport": f"{transport}:{listen_port}",
            "remoteIp": remote_ip,
            "latitude": lat if has_new_gps else prev.get("latitude"),
            "longitude": lon if has_new_gps else prev.get("longitude"),
            "altitudeM": alt if alt is not None else prev.get("altitudeM"),
            "accuracyM": acc if acc is not None else prev.get("accuracyM"),
            "speed": spd if spd is not None else prev.get("speed"),
            "bearingDeg": bearing if bearing is not None else prev.get("bearingDeg"),
            "packetCount": int(prev.get("packetCount", 0)) + 1,
            "lastSeen": now_iso,
            "lastGpsAt": now_iso if has_new_gps else prev.get("lastGpsAt"),
            "lastPreview": preview,
            "lastSeq": seq,
            "lastSizeBytes": size_bytes,
            "lastHexPreview": hex_preview,
            "lastOriginal": original if original is not None else prev.get("lastOriginal"),
            "lastWayren": wayren_info,
            "lastMimsEvent": mims_event if mims_event is not None else prev.get("lastMimsEvent"),
            "lastCopv2Positions": copv2_positions if copv2_positions else prev.get("lastCopv2Positions"),
        }

    def _persist_received_file(
        self,
        *,
        data: bytes,
        filename: str,
        guid: Optional[str],
        mime_type: str,
        source: str,
        remote: str,
        received_at: str,
    ) -> Dict[str, Any]:
        safe_base = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in Path(filename).name)[:96] or "file.bin"
        stamp = int(time.time() * 1000)
        file_key = f"{stamp}_{safe_base}"
        dest = self.files_dir / file_key
        try:
            dest.write_bytes(data)
        except OSError:
            pass
        with self._lock:
            self._file_paths[file_key] = (dest, mime_type)
        return {
            "file_key": file_key,
            "guid": guid,
            "filename": safe_base,
            "mime_type": mime_type,
            "size_bytes": len(data),
            "source": source,
            "remote": remote,
            "received_at": received_at,
            "url": f"/api/files/{file_key}",
        }

    def get_wayren_units(self) -> List[Dict[str, Any]]:
        with self._lock:
            items = list(self._wayren_units.values())
        items.sort(key=lambda x: -(x.get("packetCount") or 0))
        return items

    def get_active_tracks(self) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._tracks.values())

    def get_recent_captures(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._captures)[:limit]

    def get_pending_transfers(self) -> List[Dict[str, Any]]:
        with self._lock:
            return self._wayren_assembler.get_pending_transfers()

    def get_events(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._events)[:limit]

    def get_files(self, limit: int = 30) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._files)[:limit]

    def get_file_info(self, file_key: str) -> Optional[Tuple[Path, str]]:
        with self._lock:
            return self._file_paths.get(file_key)

    def get_stats(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "started_at": self._started_at,
                "total_packets": self._total_packets,
                "total_tracks_decoded": self._total_tracks_decoded,
                "active_devices_count": len(self._tracks),
                "wayren_units_count": len(self._wayren_units),
                "events_count": len(self._events),
                "files_count": len(self._files),
                "sync_beacon_count": self._sync_beacon_count,
                "last_sync_beacon_at": self._last_sync_beacon_at,
                "sse_clients": len(self._sse_subscribers),
            }

    def clear(self) -> None:
        with self._lock:
            self._captures.clear()
            self._tracks.clear()
            self._wayren_units.clear()
            self._events.clear()
            self._files.clear()
            self._file_paths.clear()
            self._wayren_assembler.clear()
            self._sync_beacon_count = 0
            self._last_sync_beacon_at = None
