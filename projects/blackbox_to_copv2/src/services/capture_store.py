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
from src.parsers.packet_parser import parse_payload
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
        self.bridge = bridge
        self._lock = threading.Lock()
        self._captures: Deque[Dict[str, Any]] = deque(maxlen=max_captures)
        self._tracks: Dict[str, Dict[str, Any]] = {}
        self._sse_subscribers: List[Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []
        self._total_packets = 0
        self._total_tracks_decoded = 0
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
        parsed = parse_payload(raw_bytes, source_hint=default_serial)

        sse_positions = [track_to_sse_position(t, received_at=now_iso) for t in parsed.tracks]
        ingest_preview = [
            track_to_ingest_record(t, mission_id=self.bridge.mission_id if self.bridge else "", received_at=now_iso)
            for t in parsed.tracks
        ]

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
                "hex_preview": raw_bytes[:128].hex(" "),
                "copv2_positions": sse_positions,
                "copv2_ingest_sample": ingest_preview,
            }
            self._captures.appendleft(capture_entry)

            for pos in sse_positions:
                self._tracks[pos["identityKey"]] = {
                    **pos,
                    "transport": transport.upper(),
                    "remote": f"{remote_ip}:{remote_port}",
                    "format": parsed.fmt,
                }

        self._append_capture_log(capture_entry)
        self._broadcast_sse(sse_positions)

        if self.bridge and parsed.tracks:
            self.bridge.forward_tracks(parsed.tracks)

        return capture_entry

    def get_active_tracks(self) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._tracks.values())

    def get_recent_captures(self, limit: int = 50) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._captures)[:limit]

    def get_stats(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "started_at": self._started_at,
                "total_packets": self._total_packets,
                "total_tracks_decoded": self._total_tracks_decoded,
                "active_devices_count": len(self._tracks),
                "sse_clients": len(self._sse_subscribers),
            }

    def clear(self) -> None:
        with self._lock:
            self._captures.clear()
            self._tracks.clear()
