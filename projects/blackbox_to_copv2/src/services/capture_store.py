"""Thread-safe packet capture ring buffer, JSONL logger, and SSE fan-out store."""

from __future__ import annotations

import asyncio
import base64
import json
import threading
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

from config.settings import CAPTURES_DIR
from src.parsers.packet_parser import ParseResult, WayrenFragmentAssembler, parse_payload
from src.services.copv2_bridge import Copv2Bridge, track_to_ingest_record, track_to_sse_position
from src.services.crypto_service import detect_encrypted_envelope, try_decrypt_envelope


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


MIMS_FUNCTION_DEFS: List[Tuple[str, str, str]] = [
    ("blueforce", "พิกัดตัวเอง (Blueforce / BLUE_FRC)", "ขยับ/เปิด GPS บนแอป MIMS"),
    ("track", "ปักหมุดเป้า (TrackDomain / TRK_DATA)", "สร้างหมุดเป้าหมาย (เช่น ฝ่ายเรา/ข้าศึก + Remark)"),
    ("freetext", "ส่งแชท (FreeTextDomain / FREE_TXT)", "ส่งข้อความแชทในห้อง Broadcast หรือส่วนตัว"),
    ("alert", "SOS ฉุกเฉิน (AlertDomain / TRK_EMRGC_TX)", "กดปุ่ม Alert / Injured / Troops in contact"),
    ("shape", "วาดพื้นที่ / วง / เส้น (ShapeDomain / AREA_RX)", "วาด Polygon / Circle / Line บนแผนที่"),
    ("route", "สร้างเส้นทาง (RouteDomain / ROUTE_RX)", "วาด Route จุดเดินทาง"),
    ("file", "ส่งรูป / ไฟล์สมบูรณ์ (FileDomain / TCP:43594)", "ส่งรูปเล็ก (<50KB แนะนำ) จนจบ 100%"),
    ("delete_action", "ลบหมุด/พื้นที่/เส้นทาง (*EntityAction / *_DEL)", "ลองกดลบหมุด เส้นทาง หรือพื้นที่"),
    ("assoc", "ผูกเลข TN (TrackAssociation / TN_ASSOC)", "ลองผูก Track Number Association"),
    ("radio", "สถานะวิทยุ (RadioUnitStatus / RADIO_DATA)", "อัปเดตสถานะวิทยุ / เพื่อนบ้าน Mesh"),
    ("jumpmaster", "กระโดดร่ม (JumpMasterDomain / JM)", "ส่งแผน/ข้อมูล Jump Master"),
    ("biometrics", "ชีวมิติ (BiometricsDataDomain / BIOMETRICS)", "ส่งข้อมูลชีพจร/เซ็นเซอร์ร่างกาย"),
    ("mission_los_stream", "MissionPlan / LiveStream / Measure / LoS", "แชร์แผน/สตรีมกล้อง/วัดระยะ/LoS"),
    ("aspis_json", "โหมด ASPIS JSON (UDP:43210)", "เปิดปลั๊กอิน ASPIS Network ส่งบน LAN"),
    ("cot_xml", "โหมด CoT XML (UDP:43211 / 6969)", "เปิดปลั๊กอิน CoT Network ส่งบน LAN"),
    ("virtual_ptt", "เสียงวิทยุ (Virtual PTT OPUS/RTP)", "ส่ง/กดคีย์พูด Virtual PTT (PT=112 SSRC=mims)"),
    ("mims_proto3", "โหมด Distributed Protobuf (proto3)", "ส่งจาก Distributed Mode / API Adapter"),
]


def _classify_function_keys(
    *,
    fmt: str,
    wayren_info: Optional[Dict[str, Any]],
    original: Any,
    ev_record: Optional[Dict[str, Any]],
    file_meta: Optional[Dict[str, Any]],
) -> List[str]:
    keys: List[str] = []
    dom = str((wayren_info or {}).get("domain") or "")
    if fmt == "cot_xml":
        keys.append("cot_xml")
    elif fmt == "virtual_ptt_rtp":
        keys.append("virtual_ptt")
    elif fmt == "mims_proto3":
        keys.append("mims_proto3")
    elif fmt == "json":
        keys.append("aspis_json")
        if isinstance(original, dict):
            action = str(original.get("action") or "").upper()
            action_map = {
                "BLUE_FRC": "blueforce",
                "TRK_DATA": "track",
                "FREE_TXT": "freetext",
                "TRK_EMRGC_TX": "alert",
                "AREA_RX": "shape",
                "ROUTE_RX": "route",
                "RADIO_DATA": "radio",
                "JM": "jumpmaster",
                "JUMP_MASTER": "jumpmaster",
                "BIOMETRICS": "biometrics",
                "TN_ASSOC": "assoc",
                "TRK_DEL": "delete_action",
                "AREA_DEL": "delete_action",
                "ROUTE_DEL": "delete_action",
                "JMD": "delete_action",
                "JUMP_MASTER_DELETE": "delete_action",
                "BFT_RX_EXIT": "delete_action",
            }
            if action in action_map:
                keys.append(action_map[action])
    elif fmt == "mims_file" or file_meta is not None:
        keys.append("file")

    if dom:
        if dom in ("BlueforceDomain", "UnitDomain"):
            keys.append("blueforce")
        elif dom in ("TrackDomain", "PointDomain"):
            keys.append("track")
        elif dom == "FreeTextDomain":
            keys.append("freetext")
        elif dom == "AlertDomain":
            keys.append("alert")
        elif dom == "ShapeDomain":
            keys.append("shape")
        elif dom == "RouteDomain":
            keys.append("route")
        elif dom in ("FileDomain", "FileBroadcastDomain") and file_meta is not None:
            if "file" not in keys:
                keys.append("file")
        elif dom.endswith("EntityActionDomain"):
            keys.append("delete_action")
        elif dom.endswith("AssociationDomain"):
            keys.append("assoc")
        elif dom == "RadioUnitStatusDomain":
            keys.append("radio")
        elif dom == "JumpMasterDomain":
            keys.append("jumpmaster")
        elif dom == "BiometricsDataDomain":
            keys.append("biometrics")
        elif dom in ("MissionPlanDomain", "MeasurementDomain", "LineOfSightDomain", "LiveStreamDomain"):
            keys.append("mission_los_stream")

    if ev_record:
        kind = str(ev_record.get("kind") or "")
        if "Alert" in kind and "alert" not in keys:
            keys.append("alert")
        elif "FreeText" in kind and "freetext" not in keys:
            keys.append("freetext")
        elif kind == "RadioStatus" and "radio" not in keys:
            keys.append("radio")
        elif kind == "Route" and "route" not in keys:
            keys.append("route")
        elif kind == "Biometrics" and "biometrics" not in keys:
            keys.append("biometrics")
        elif kind == "JumpMaster" and "jumpmaster" not in keys:
            keys.append("jumpmaster")
        elif kind == "VirtualPTT" and "virtual_ptt" not in keys:
            keys.append("virtual_ptt")
    return list(dict.fromkeys(keys))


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
        self._lock = threading.RLock()
        self._captures: Deque[Dict[str, Any]] = deque(maxlen=max_captures)
        self._raw_records: Deque[Dict[str, Any]] = deque(maxlen=2000)
        self._raw_history: Deque[Tuple[int, str, str, int, str, int, bytes]] = deque(maxlen=max_captures)
        self._checklist_stats: Dict[str, Dict[str, Any]] = {}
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
        self._decryption_key: str = ""
        self._crypto_counts: Dict[str, int] = {"plaintext": 0, "locked": 0, "decrypted": 0}
        self._aging_config: Dict[str, int] = {
            "bft_aging_sec": 60,
            "track_aging_sec": 60,
            "shape_aging_sec": 120,
            "route_aging_sec": 120,
            "jm_aging_sec": 120,
            "biometrics_aging_sec": 20,  # Fixed by Scytalys ICD Section 5.3 / 3.3.6
        }
        self._exited_guids: Set[str] = set()
        self._deleted_guids: Set[str] = set()
        self._biometrics_latest: Dict[str, Dict[str, Any]] = {}
        self._radio_latest: Dict[str, Dict[str, Any]] = {}
        self._ptt_feed: Deque[Dict[str, Any]] = deque(maxlen=40)
        self._chat_media_guids: Dict[str, Dict[str, Any]] = {}
        self._tn_assoc_by_guid: Dict[str, List[Dict[str, Any]]] = {}
        self._overlays: Dict[str, Dict[str, Any]] = {}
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

    def _append_capture_log(self, entry: Dict[str, Any], raw_entry: Optional[Dict[str, Any]] = None) -> None:
        day = datetime.now(timezone.utc).strftime("%Y%m%d")
        log_file = self.captures_dir / f"packets_{day}.jsonl"
        try:
            with open(log_file, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            pass
        if raw_entry is not None:
            raw_file = self.captures_dir / f"raw_wire_{day}.jsonl"
            try:
                with open(raw_file, "a", encoding="utf-8") as fh:
                    fh.write(json.dumps(raw_entry, ensure_ascii=False) + "\n")
            except OSError:
                pass

    def _decode_payload_with_crypto_locked(
        self,
        raw_bytes: bytes,
        *,
        source_hint: str,
    ) -> Tuple[ParseResult, str, str]:
        """Try decrypting known envelopes using active key, then parse plaintext or report lock state."""
        active_key = self._decryption_key
        detected_cipher = detect_encrypted_envelope(raw_bytes)
        if detected_cipher is not None:
            plain_bytes, _ = try_decrypt_envelope(raw_bytes, active_key)
            if plain_bytes is None:
                detail = (
                    f"[LOCKED] ถอดรหัสไม่สำเร็จ ({detected_cipher}) — Key ไม่ถูกต้อง (อ่านค่าไม่ได้)"
                    if active_key
                    else f"[LOCKED] ข้อมูลถูกเข้ารหัส ({detected_cipher}) — ยังไม่ได้ใส่ Key (อ่านค่าไม่ได้)"
                )
                return (
                    ParseResult(
                        fmt="encrypted_locked",
                        tracks=[],
                        text_preview=detail,
                        error=detail,
                        extra={"cipher": detected_cipher},
                    ),
                    "encrypted_locked",
                    detail,
                )
            parsed = parse_payload(plain_bytes, source_hint=source_hint, wayren_assembler=self._wayren_assembler)
            detail = f"[UNLOCKED] ถอดรหัสสำเร็จ ({detected_cipher})"
            if isinstance(parsed.extra, dict):
                parsed.extra["decrypted_from_cipher"] = detected_cipher
            return parsed, "decrypted", detail

        parsed = parse_payload(raw_bytes, source_hint=source_hint, wayren_assembler=self._wayren_assembler)
        if parsed.fmt == "raw_unknown":
            detail = (
                "[LOCKED] อ่านค่าไม่ได้ (Key ไม่ตรง หรือเป็นรูปแบบเข้ารหัสเฉพาะที่ยังไม่มีสเปก)"
                if active_key
                else "[LOCKED] อ่านค่าไม่ได้ — ข้อมูลไม่ทราบสเปก/อาจถูกเข้ารหัส (ยังไม่ได้ใส่ Key)"
            )
            return parsed, "encrypted_locked", detail
        return parsed, "plaintext", "Plaintext (ยังไม่ถูกเข้ารหัสบนสาย)"

    def _apply_packet_locked(
        self,
        *,
        seq: int,
        now_iso: str,
        transport: str,
        listen_port: int,
        remote_ip: str,
        remote_port: int,
        raw_bytes: bytes,
        persist_files: bool,
    ) -> Tuple[Dict[str, Any], Dict[str, Any], List[Dict[str, Any]], ParseResult]:
        default_serial = f"BB-{remote_ip.replace('.', '-')}"
        parsed, crypto_status, crypto_detail = self._decode_payload_with_crypto_locked(
            raw_bytes, source_hint=default_serial
        )

        sse_positions = [track_to_sse_position(t, received_at=now_iso) for t in parsed.tracks]
        ingest_preview = [
            track_to_ingest_record(t, mission_id=self.bridge.mission_id if self.bridge else "", received_at=now_iso)
            for t in parsed.tracks
        ]

        file_meta: Optional[Dict[str, Any]] = None
        raw_ft = parsed.extra.get("file_transfer")
        if persist_files and isinstance(raw_ft, dict) and isinstance(raw_ft.get("data_bytes"), (bytes, bytearray)):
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

        self._total_tracks_decoded += len(sse_positions)
        if crypto_status == "encrypted_locked":
            self._crypto_counts["locked"] += 1
        elif crypto_status == "decrypted":
            self._crypto_counts["decrypted"] += 1
        else:
            self._crypto_counts["plaintext"] += 1

        capture_entry = {
            "seq": seq,
            "received_at": now_iso,
            "transport": transport.upper(),
            "listen_port": listen_port,
            "remote": f"{remote_ip}:{remote_port}",
            "size_bytes": len(raw_bytes),
            "format": parsed.fmt,
            "crypto_status": crypto_status,
            "crypto_detail": crypto_detail,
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
        now_mono = time.monotonic()
        if ev_record is not None:
            self._events.appendleft({**ev_record, "seq": seq, "original": parsed.extra.get("original")})
            ev_kind = str(ev_record.get("kind") or "")
            ev_action = str(ev_record.get("action") or "").upper()
            ev_guid = str(ev_record.get("guid") or "").strip().lower()
            if ev_kind == "Biometrics":
                b_key = ev_guid or str(ev_record.get("name") or f"{remote_ip}:{seq}")
                self._biometrics_latest[b_key] = {**ev_record, "seq": seq, "_mono": now_mono}
            elif ev_kind == "RadioStatus":
                r_key = ev_guid or str(ev_record.get("own_ip") or ev_record.get("name") or remote_ip)
                self._radio_latest[r_key] = {**ev_record, "seq": seq, "_mono": now_mono}
            elif ev_kind == "VirtualPTT":
                self._ptt_feed.appendleft({**ev_record, "seq": seq})
            elif ev_kind == "FreeText/Chat":
                for mg in ev_record.get("media_guids") or []:
                    mg_l = str(mg).strip().lower()
                    if mg_l:
                        self._chat_media_guids[mg_l] = {
                            "chat_name": ev_record.get("chat_name"),
                            "originator": ev_record.get("originator"),
                            "is_broadcast": bool(ev_record.get("is_broadcast")),
                        }
            elif ev_kind in ("Shape/Area", "Route", "JumpMaster"):
                ov_key = ev_guid or f"{ev_kind}:{ev_record.get('name') or seq}"
                self._deleted_guids.discard(ov_key)
                self._overlays[ov_key] = {**ev_record, "guid": ev_record.get("guid") or ov_key, "seq": seq, "_lastMono": now_mono}
            elif ev_action == "TN_ASSOC":
                tgt_key = str(ev_record.get("track_name") or ev_guid or "").strip().lower()
                tns = list(ev_record.get("assoc_tns") or [])
                if tgt_key and tns:
                    self._tn_assoc_by_guid[tgt_key] = tns
                    for trk in self._tracks.values():
                        t_g = str(trk.get("guid") or trk.get("serialNumber") or "").strip().lower()
                        if t_g == tgt_key:
                            trk["assoc_tns"] = tns
                    for wu in self._wayren_units.values():
                        u_g = str(wu.get("unitUuid") or wu.get("key") or "").strip().lower()
                        if u_g == tgt_key:
                            wu["assoc_tns"] = tns
            elif ev_action == "BFT_RX_EXIT" and ev_guid:
                self._exited_guids.add(ev_guid)
            elif ev_action in ("TRK_DEL", "AREA_DEL", "ROUTE_DEL", "JMD", "JUMP_MASTER_DELETE", "DELETE") and ev_guid:
                self._deleted_guids.add(ev_guid)
                self._overlays.pop(ev_guid, None)
        if file_meta is not None:
            # Distinguish Chat vs Broadcast multimedia per ICD REQ_6 (Multicast DNS 4.2) & Main REQ_61
            f_guid_l = str(file_meta.get("guid") or "").strip().lower()
            chat_ref = self._chat_media_guids.get(f_guid_l) if f_guid_l else None
            if chat_ref:
                file_meta["file_scope"] = "chat"
                file_meta["chat_name"] = chat_ref.get("chat_name")
                file_meta["chat_sender"] = chat_ref.get("originator")
            else:
                file_meta["file_scope"] = "broadcast"
            self._files.appendleft({**file_meta, "seq": seq})

        wayren_info = parsed.extra.get("wayren")
        function_keys = _classify_function_keys(
            fmt=parsed.fmt,
            wayren_info=wayren_info if isinstance(wayren_info, dict) else None,
            original=parsed.extra.get("original"),
            ev_record=ev_record,
            file_meta=file_meta,
        )
        raw_entry = {
            "seq": seq,
            "received_at": now_iso,
            "transport": transport.upper(),
            "listen_port": listen_port,
            "remote": f"{remote_ip}:{remote_port}",
            "size_bytes": len(raw_bytes),
            "format": parsed.fmt,
            "crypto_status": crypto_status,
            "function_keys": function_keys,
            "raw_hex": raw_bytes.hex(" "),
            "raw_base64": base64.b64encode(raw_bytes).decode("ascii"),
            "original": parsed.extra.get("original"),
        }
        capture_entry["function_keys"] = function_keys
        for fk in function_keys:
            prev_fk = self._checklist_stats.get(fk, {"count": 0})
            self._checklist_stats[fk] = {
                "count": int(prev_fk.get("count", 0)) + 1,
                "last_at": now_iso,
                "last_seq": seq,
            }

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
            p_guid = str(pos.get("guid") or pos.get("serialNumber") or "").strip().lower()
            if p_guid:
                self._exited_guids.discard(p_guid)
                self._deleted_guids.discard(p_guid)
                if not pos.get("assoc_tns") and p_guid in self._tn_assoc_by_guid:
                    pos["assoc_tns"] = self._tn_assoc_by_guid[p_guid]
            self._tracks[pos["identityKey"]] = {
                **pos,
                "transport": transport.upper(),
                "remote": f"{remote_ip}:{remote_port}",
                "format": parsed.fmt,
                "crypto_status": crypto_status,
                "lastSeq": seq,
                "lastSizeBytes": len(raw_bytes),
                "lastPreview": parsed.text_preview,
                "lastOriginal": parsed.extra.get("original"),
                "lastMimsEvent": ev_record,
                "_lastMono": now_mono,
            }

        return capture_entry, raw_entry, sse_positions, parsed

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
        with self._lock:
            self._total_packets += 1
            seq = self._total_packets
            self._raw_history.append((seq, now_iso, transport, listen_port, remote_ip, remote_port, raw_bytes))
            capture_entry, raw_entry, sse_positions, parsed = self._apply_packet_locked(
                seq=seq,
                now_iso=now_iso,
                transport=transport,
                listen_port=listen_port,
                remote_ip=remote_ip,
                remote_port=remote_port,
                raw_bytes=raw_bytes,
                persist_files=True,
            )
            self._raw_records.append(raw_entry)

        self._append_capture_log(capture_entry, raw_entry=raw_entry)
        self._broadcast_sse(sse_positions)

        if self.bridge and parsed.tracks:
            self.bridge.forward_tracks(parsed.tracks)

        return capture_entry

    def set_decryption_key(self, key: str) -> Dict[str, Any]:
        """Update active passphrase and re-evaluate buffered raw captures immediately."""
        clean_key = str(key or "").strip()
        with self._lock:
            self._decryption_key = clean_key
            self._reprocess_history_locked()
            return self.get_crypto_status()

    def clear_decryption_key(self) -> Dict[str, Any]:
        """Clear active passphrase and re-lock encrypted buffered packets immediately."""
        return self.set_decryption_key("")

    def _reprocess_history_locked(self) -> None:
        history = list(self._raw_history)
        self._captures.clear()
        self._checklist_stats.clear()
        self._tracks.clear()
        self._wayren_units.clear()
        self._events.clear()
        self._wayren_assembler.clear()
        self._exited_guids.clear()
        self._deleted_guids.clear()
        self._biometrics_latest.clear()
        self._radio_latest.clear()
        self._ptt_feed.clear()
        self._chat_media_guids.clear()
        self._tn_assoc_by_guid.clear()
        self._overlays.clear()
        self._total_tracks_decoded = 0
        self._sync_beacon_count = 0
        self._last_sync_beacon_at = None
        self._crypto_counts = {"plaintext": 0, "locked": 0, "decrypted": 0}
        new_raw_records: List[Dict[str, Any]] = []
        for seq, ts, transport, listen_port, remote_ip, remote_port, raw_bytes in history:
            _, raw_entry, _, _ = self._apply_packet_locked(
                seq=seq,
                now_iso=ts,
                transport=transport,
                listen_port=listen_port,
                remote_ip=remote_ip,
                remote_port=remote_port,
                raw_bytes=raw_bytes,
                persist_files=False,
            )
            new_raw_records.append(raw_entry)
        self._raw_records.clear()
        for item in new_raw_records:
            self._raw_records.append(item)

    def get_crypto_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "has_key": bool(self._decryption_key),
                "key_len": len(self._decryption_key),
                "supported_cipher": "AES-256-GCM (PBKDF2-HMAC-SHA256 / BBEC1 & JSON V1)",
                "counts": dict(self._crypto_counts),
            }

    def get_two_device_summary(
        self,
        *,
        peer_a_ip: str = "192.168.99.10",
        peer_b_ip: str = "172.20.10.3",
    ) -> Dict[str, Any]:
        """Summarize live encrypted traffic from Sender (Device 1) vs decrypted output from Receiver (Device 2)."""
        with self._lock:
            captures = list(self._captures)
            raw_recs = list(self._raw_records)
            units = sorted(self._wayren_units.values(), key=lambda x: -(x.get("packetCount") or 0))
            tracks = list(self._tracks.values())

        def _ip_of(remote: str) -> str:
            return str(remote or "").split(":", 1)[0].strip()

        def _cap_brief(c: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
            if c is None:
                return None
            return {
                "seq": c.get("seq"),
                "received_at": c.get("received_at"),
                "transport": c.get("transport"),
                "listen_port": c.get("listen_port"),
                "remote": c.get("remote"),
                "size_bytes": c.get("size_bytes"),
                "format": c.get("format"),
                "crypto_status": c.get("crypto_status"),
                "text_preview": c.get("text_preview"),
                "hex_preview": str(c.get("hex_preview") or "")[:240],
                "original": c.get("original"),
            }

        # Device 1 (Sender on LAN / UDP:14000)
        d1_recs = [r for r in raw_recs if _ip_of(r.get("remote", "")) == peer_a_ip and r.get("listen_port") == 14000]
        d1_locked = sum(1 for r in d1_recs if r.get("crypto_status") == "encrypted_locked")
        d1_plain = len(d1_recs) - d1_locked
        d1_latest = next((c for c in captures if _ip_of(c.get("remote", "")) == peer_a_ip and c.get("listen_port") == 14000), None)

        # Device 2 (Receiver on Wi-Fi/LAN: wire :14000 vs decrypted REST:7070 / HTTP:8097 / CoT:43211 / ASPIS:43210)
        d2_http_recs = [
            r for r in raw_recs
            if _ip_of(r.get("remote", "")) == peer_b_ip and r.get("transport") in ("HTTP", "REST")
        ]
        d2_cot_aspis_recs = [
            r for r in raw_recs
            if _ip_of(r.get("remote", "")) == peer_b_ip and r.get("listen_port") in (43210, 43211)
        ]
        d2_latest_http = next(
            (c for c in captures if _ip_of(c.get("remote", "")) == peer_b_ip and c.get("transport") in ("HTTP", "REST")),
            None,
        )
        d2_latest_cot = next(
            (c for c in captures if _ip_of(c.get("remote", "")) == peer_b_ip and c.get("listen_port") in (43210, 43211)),
            None,
        )
        d2_latest_14000 = next(
            (c for c in captures if _ip_of(c.get("remote", "")) == peer_b_ip and c.get("listen_port") == 14000),
            None,
        )

        return {
            "sender": {
                "ip": peer_a_ip,
                "total_pkts": len(d1_recs),
                "locked_pkts": d1_locked,
                "plaintext_pkts": d1_plain,
                "latest": _cap_brief(d1_latest),
            },
            "receiver": {
                "ip": peer_b_ip,
                "decrypted_http_pkts": len(d2_http_recs),
                "cot_aspis_pkts": len(d2_cot_aspis_recs),
                "latest_decrypted": _cap_brief(d2_latest_http or d2_latest_cot),
                "latest_wire14000": _cap_brief(d2_latest_14000),
                "decoded_units_count": len(units),
                "active_tracks_count": len(tracks),
            },
        }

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
            "_lastMono": time.monotonic(),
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

    def configure_aging(
        self,
        *,
        bft_aging_sec: Optional[int] = None,
        track_aging_sec: Optional[int] = None,
        shape_aging_sec: Optional[int] = None,
        route_aging_sec: Optional[int] = None,
        jm_aging_sec: Optional[int] = None,
    ) -> Dict[str, int]:
        with self._lock:
            for k, val in (
                ("bft_aging_sec", bft_aging_sec),
                ("track_aging_sec", track_aging_sec),
                ("shape_aging_sec", shape_aging_sec),
                ("route_aging_sec", route_aging_sec),
                ("jm_aging_sec", jm_aging_sec),
            ):
                if val is not None:
                    self._aging_config[k] = max(1, min(86400, int(val)))
            return dict(self._aging_config)

    def get_aging_config(self) -> Dict[str, int]:
        with self._lock:
            return dict(self._aging_config)

    def _compute_entity_aging_locked(
        self,
        *,
        guid: str,
        is_iu: bool,
        last_mono: Optional[float],
        now_mono: float,
    ) -> Tuple[str, Optional[float], bool]:
        """Apply ICD Entity Aging rules: IU BFT transitions to LOST (Last Known Position); Track drops after expiry."""
        g_norm = (guid or "").strip().lower()
        age_sec = round(max(0.0, now_mono - last_mono), 1) if last_mono is not None else None
        if g_norm and g_norm in self._deleted_guids:
            return "EXPIRED", age_sec, False
        if g_norm and g_norm in self._exited_guids:
            return "EXITED", age_sec, False
        limit = int(self._aging_config["bft_aging_sec"] if is_iu else self._aging_config["track_aging_sec"])
        if age_sec is not None and age_sec > limit:
            if is_iu:
                return "LOST", age_sec, True
            return "EXPIRED", age_sec, False
        return "ACTIVE", age_sec, False

    def get_wayren_units(self, *, now_monotonic: Optional[float] = None) -> List[Dict[str, Any]]:
        now_m = time.monotonic() if now_monotonic is None else now_monotonic
        with self._lock:
            out: List[Dict[str, Any]] = []
            for raw_item in self._wayren_units.values():
                item = {k: v for k, v in raw_item.items() if k != "_lastMono"}
                dom = str(item.get("domain") or "")
                is_iu = dom in ("BlueforceDomain", "UnitDomain")
                status, age_sec, lkp = self._compute_entity_aging_locked(
                    guid=str(item.get("unitUuid") or item.get("key") or ""),
                    is_iu=is_iu,
                    last_mono=raw_item.get("_lastMono"),
                    now_mono=now_m,
                )
                item["entityStatus"] = status
                item["ageSec"] = age_sec
                item["lastKnownPosition"] = lkp
                out.append(item)
        out.sort(key=lambda x: -(x.get("packetCount") or 0))
        return out

    def get_active_tracks(
        self,
        *,
        include_expired: bool = False,
        now_monotonic: Optional[float] = None,
    ) -> List[Dict[str, Any]]:
        now_m = time.monotonic() if now_monotonic is None else now_monotonic
        with self._lock:
            out: List[Dict[str, Any]] = []
            for raw_item in self._tracks.values():
                item = {k: v for k, v in raw_item.items() if k != "_lastMono"}
                action = str(item.get("action") or "").upper()
                fmt = str(item.get("format") or "")
                is_iu = bool(item.get("trackIU")) or action == "BLUE_FRC" or "BlueforceDomain" in str(item.get("lastPreview") or "") or fmt in ("cot_xml", "nmea")
                guid = str(item.get("guid") or item.get("serialNumber") or "")
                status, age_sec, lkp = self._compute_entity_aging_locked(
                    guid=guid,
                    is_iu=is_iu,
                    last_mono=raw_item.get("_lastMono"),
                    now_mono=now_m,
                )
                if status == "EXPIRED" and not include_expired:
                    continue
                item["entityStatus"] = status
                item["ageSec"] = age_sec
                item["lastKnownPosition"] = lkp
                out.append(item)
            return out

    def get_biometrics_feed(self, *, now_monotonic: Optional[float] = None) -> List[Dict[str, Any]]:
        """Return live Biometrics records enforcing ICD fixed 20-second aging timer."""
        now_m = time.monotonic() if now_monotonic is None else now_monotonic
        ttl = int(self._aging_config["biometrics_aging_sec"])
        with self._lock:
            out: List[Dict[str, Any]] = []
            for rec in self._biometrics_latest.values():
                age = max(0.0, now_m - float(rec.get("_mono", now_m)))
                if age > ttl:
                    continue
                clean = {k: v for k, v in rec.items() if k != "_mono"}
                clean["age_sec"] = round(age, 1)
                clean["ttl_remaining_sec"] = round(max(0.0, ttl - age), 1)
                out.append(clean)
        out.sort(key=lambda x: x.get("age_sec", 0.0))
        return out

    def get_radio_status_feed(self, *, now_monotonic: Optional[float] = None) -> List[Dict[str, Any]]:
        """Return latest Radio Unit Status & RLQ neighbor telemetry per radio node."""
        now_m = time.monotonic() if now_monotonic is None else now_monotonic
        with self._lock:
            out: List[Dict[str, Any]] = []
            for rec in self._radio_latest.values():
                clean = {k: v for k, v in rec.items() if k != "_mono"}
                clean["age_sec"] = round(max(0.0, now_m - float(rec.get("_mono", now_m))), 1)
                out.append(clean)
        out.sort(key=lambda x: x.get("age_sec", 0.0))
        return out

    def get_ptt_feed(self, limit: int = 20) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._ptt_feed)[:limit]

    def get_tactical_overlays(self, *, now_monotonic: Optional[float] = None) -> List[Dict[str, Any]]:
        """Return live Shape/Area, Route, and Jump Master overlays enforcing per-type ICD Entity Aging."""
        now_m = time.monotonic() if now_monotonic is None else now_monotonic
        with self._lock:
            out: List[Dict[str, Any]] = []
            for key, ov in self._overlays.items():
                if key in self._deleted_guids:
                    continue
                kind = str(ov.get("kind") or "")
                ttl = int(
                    self._aging_config["route_aging_sec"]
                    if kind == "Route"
                    else (self._aging_config["jm_aging_sec"] if kind == "JumpMaster" else self._aging_config["shape_aging_sec"])
                )
                age = max(0.0, now_m - float(ov.get("_lastMono", now_m)))
                if age > ttl:
                    continue
                clean = {k: v for k, v in ov.items() if k != "_lastMono"}
                clean["age_sec"] = round(age, 1)
                clean["ttl_remaining_sec"] = round(max(0.0, ttl - age), 1)
                out.append(clean)
        out.sort(key=lambda x: x.get("age_sec", 0.0))
        return out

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

    def get_function_checklist(self) -> List[Dict[str, Any]]:
        with self._lock:
            stats = dict(self._checklist_stats)
        out: List[Dict[str, Any]] = []
        for key, label, hint in MIMS_FUNCTION_DEFS:
            st = stats.get(key, {})
            cnt = int(st.get("count", 0))
            out.append(
                {
                    "key": key,
                    "label": label,
                    "hint": hint,
                    "captured": cnt > 0,
                    "count": cnt,
                    "last_at": st.get("last_at"),
                    "last_seq": st.get("last_seq"),
                }
            )
        return out

    def get_raw_wire_log_path(self) -> Path:
        day = datetime.now(timezone.utc).strftime("%Y%m%d")
        return self.captures_dir / f"raw_wire_{day}.jsonl"

    def read_export_records(self, *, include_sync: bool = True) -> List[Dict[str, Any]]:
        """Return untruncated raw+original records for Dev export (disk log first, memory fallback)."""
        raw_path = self.get_raw_wire_log_path()
        records: List[Dict[str, Any]] = []
        if raw_path.exists():
            try:
                with open(raw_path, "r", encoding="utf-8") as fh:
                    for line in fh:
                        line = line.strip()
                        if not line:
                            continue
                        try:
                            rec = json.loads(line)
                        except json.JSONDecodeError:
                            continue
                        if not include_sync and rec.get("format") == "wayren_sync_ctrl":
                            continue
                        records.append(rec)
                if records:
                    return records
            except OSError:
                pass
        with self._lock:
            mem = list(self._raw_records)
        if not include_sync:
            mem = [r for r in mem if r.get("format") != "wayren_sync_ctrl"]
        return mem

    def get_stats(self) -> Dict[str, Any]:
        with self._lock:
            covered = sum(1 for key, _, _ in MIMS_FUNCTION_DEFS if int(self._checklist_stats.get(key, {}).get("count", 0)) > 0)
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
                "checklist_covered": covered,
                "checklist_total": len(MIMS_FUNCTION_DEFS),
                "raw_wire_file": str(self.get_raw_wire_log_path()),
            }

    def clear(self) -> None:
        with self._lock:
            self._captures.clear()
            self._raw_records.clear()
            self._raw_history.clear()
            self._checklist_stats.clear()
            self._tracks.clear()
            self._wayren_units.clear()
            self._events.clear()
            self._files.clear()
            self._file_paths.clear()
            self._wayren_assembler.clear()
            self._exited_guids.clear()
            self._deleted_guids.clear()
            self._biometrics_latest.clear()
            self._radio_latest.clear()
            self._ptt_feed.clear()
            self._chat_media_guids.clear()
            self._tn_assoc_by_guid.clear()
            self._overlays.clear()
            self._sync_beacon_count = 0
            self._last_sync_beacon_at = None
            self._crypto_counts = {"plaintext": 0, "locked": 0, "decrypted": 0}
