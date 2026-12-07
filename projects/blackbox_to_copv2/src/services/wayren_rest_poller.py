"""Background poller pulling decrypted *Domain messages directly from Wayren REST (:7070)."""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple

logger = logging.getLogger("blackbox_to_copv2.wayren_rest")

DEFAULT_CHANNELS: List[str] = ["3883177442805791130", "16140341465198178175"]

MessageCallback = Callable[[str, int, bytes], Any]


def parse_wayren_rest_messages(
    raw_json_or_list: Any,
    *,
    channel_id: str,
    after_receive_num: int = -1,
) -> List[Tuple[int, bytes]]:
    """Extract (receive_num, payload_bytes) sorted ascending strictly above `after_receive_num`."""
    if isinstance(raw_json_or_list, (bytes, bytearray)):
        raw_json_or_list = raw_json_or_list.decode("utf-8", errors="replace")
    if isinstance(raw_json_or_list, str):
        text = raw_json_or_list.strip()
        if not text:
            return []
        arr = json.loads(text)
    else:
        arr = raw_json_or_list

    if not isinstance(arr, list):
        return []

    out: List[Tuple[int, bytes]] = []
    for item in arr:
        if not isinstance(item, dict):
            continue
        item_ch = (item.get("header") or {}).get("channel")
        if item_ch is not None and str(item_ch) != str(channel_id):
            continue
        meta = item.get("metadata") or {}
        rnum_raw = meta.get("receive_num")
        try:
            rnum = int(str(rnum_raw))
        except (TypeError, ValueError):
            continue
        if rnum <= after_receive_num:
            continue
        data_arr = item.get("data")
        if not isinstance(data_arr, list) or not data_arr:
            continue
        try:
            payload = bytes((int(b) & 0xFF) for b in data_arr)
        except (TypeError, ValueError):
            continue
        out.append((rnum, payload))

    out.sort(key=lambda x: x[0])
    return out


class WayrenRestPoller:
    """Polls Wayren Router REST endpoints (`/api/v1/message`) without needing an on-phone app."""

    def __init__(self, on_message: MessageCallback) -> None:
        self._on_message = on_message
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.enabled: bool = False
        self.host: str = "172.20.10.3"
        self.port: int = 7070
        self.channels: List[str] = list(DEFAULT_CHANNELS)
        self.interval_sec: float = 1.5
        self._cursors: Dict[Tuple[str, int, str], int] = {}
        self._poll_count: int = 0
        self._messages_pulled: int = 0
        self._last_ok_at: Optional[float] = None
        self._last_error: Optional[str] = None

    def configure(
        self,
        *,
        enabled: Optional[bool] = None,
        host: Optional[str] = None,
        port: Optional[int] = None,
        channels: Optional[List[str]] = None,
        interval_sec: Optional[float] = None,
        reset_cursors: bool = False,
    ) -> Dict[str, Any]:
        """Enable/disable or re-target direct Wayren REST polling."""
        with self._lock:
            changed_target = False
            if host is not None and host.strip():
                if host.strip() != self.host:
                    changed_target = True
                self.host = host.strip()
            if port is not None and 1 <= int(port) <= 65535:
                if int(port) != self.port:
                    changed_target = True
                self.port = int(port)
            if channels is not None:
                clean_ch = [str(c).strip() for c in channels if str(c).strip()]
                if clean_ch:
                    self.channels = clean_ch
            if interval_sec is not None:
                self.interval_sec = max(0.5, min(30.0, float(interval_sec)))
            if reset_cursors or changed_target:
                self._cursors.clear()
            if enabled is not None:
                self.enabled = bool(enabled)

            if self.enabled:
                self._last_error = None
                self._ensure_thread_locked()
            else:
                self._stop_event.set()
            return self.get_status_locked()

    def _ensure_thread_locked(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        th = threading.Thread(target=self._poll_loop, name="WayrenRestPoller", daemon=True)
        self._thread = th
        th.start()

    def _poll_loop(self) -> None:
        while not self._stop_event.is_set():
            with self._lock:
                if not self.enabled:
                    break
                host = self.host
                port = self.port
                channels = list(self.channels)
                interval = self.interval_sec

            self.poll_once(host=host, port=port, channels=channels)
            self._stop_event.wait(interval)

    _NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    @classmethod
    def _fetch_bytes(cls, url: str) -> bytes:
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with cls._NO_PROXY_OPENER.open(req, timeout=2.5) as resp:
            return resp.read()

    def poll_once(
        self,
        *,
        host: Optional[str] = None,
        port: Optional[int] = None,
        channels: Optional[List[str]] = None,
    ) -> int:
        """Fetch any new decrypted messages once across target channels. Returns ingested count."""
        with self._lock:
            target_host = host or self.host
            target_port = port or self.port
            target_channels = list(channels or self.channels)
            self._poll_count += 1

        ingested = 0
        any_ok = False
        last_err: Optional[str] = None

        for ch in target_channels:
            cursor_key = (target_host, target_port, ch)
            with self._lock:
                after_num = self._cursors.get(cursor_key, -1)

            if after_num >= 0:
                url = f"http://{target_host}:{target_port}/api/v1/message?channel={ch}&min_receive_num={after_num + 1}&limit=40"
            else:
                url = f"http://{target_host}:{target_port}/api/v1/message?channel={ch}&limit=25&mode=new"

            try:
                body = self._fetch_bytes(url)
                any_ok = True
                msgs = parse_wayren_rest_messages(body, channel_id=ch, after_receive_num=after_num)
                if not msgs and after_num >= 0:
                    # Detect Wayren restart where server receive_num resets back down (e.g. 103 -> 1)
                    probe_url = f"http://{target_host}:{target_port}/api/v1/message?channel={ch}&limit=1&mode=new"
                    probe_msgs = parse_wayren_rest_messages(
                        self._fetch_bytes(probe_url),
                        channel_id=ch,
                        after_receive_num=-1,
                    )
                    if probe_msgs and probe_msgs[-1][0] < after_num:
                        logger.info(
                            "Wayren REST cursor reset detected on channel %s (%s -> %s); reloading",
                            ch,
                            after_num,
                            probe_msgs[-1][0],
                        )
                        with self._lock:
                            self._cursors[cursor_key] = -1
                        after_num = -1
                        reload_url = f"http://{target_host}:{target_port}/api/v1/message?channel={ch}&limit=25&mode=new"
                        msgs = parse_wayren_rest_messages(
                            self._fetch_bytes(reload_url),
                            channel_id=ch,
                            after_receive_num=-1,
                        )
                for rnum, payload in msgs:
                    self._on_message(target_host, target_port, payload)
                    with self._lock:
                        if rnum > self._cursors.get(cursor_key, -1):
                            self._cursors[cursor_key] = rnum
                        self._messages_pulled += 1
                    ingested += 1
            except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
                last_err = str(exc)

        with self._lock:
            if any_ok:
                self._last_ok_at = time.time()
                self._last_error = None
            elif last_err:
                self._last_error = last_err

        return ingested

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return self.get_status_locked()

    def get_status_locked(self) -> Dict[str, Any]:
        max_cursor = max(self._cursors.values()) if self._cursors else None
        return {
            "enabled": self.enabled,
            "host": self.host,
            "port": self.port,
            "channels": list(self.channels),
            "interval_sec": self.interval_sec,
            "poll_count": self._poll_count,
            "messages_pulled": self._messages_pulled,
            "last_receive_num": max_cursor,
            "last_ok_at": self._last_ok_at,
            "last_error": self._last_error,
        }

    def close(self) -> None:
        self._stop_event.set()
        with self._lock:
            self.enabled = False
            th = self._thread
        if th is not None and th.is_alive():
            th.join(timeout=1.5)
