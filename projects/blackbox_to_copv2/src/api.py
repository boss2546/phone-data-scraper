"""FastAPI server exposing Blackbox raw capture inspector and COPv2 SSE tracking stream."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

from config.settings import (
    COPV2_DEFAULT_MISSION_ID,
    COPV2_FORWARD_ENABLED,
    COPV2_INGEST_API_KEY,
    COPV2_INGEST_URL,
    TCP_PORTS,
    UDP_MULTICAST_GROUPS,
    UDP_PORTS,
    WEB_DIR,
)
from src.listeners.network_probe import (
    discover_local_ips,
    discover_network_diagnostics,
    discover_serial_ports,
    discover_wayren_lan_peers,
    probe_tcp_ports,
)
from src.listeners.stream_listeners import StreamListenerManager
from src.services.capture_store import CaptureStore
from src.services.copv2_bridge import Copv2Bridge
from src.services.crypto_service import encrypt_packet_envelope
from src.services.simulator import build_sample_cot_xml, build_sample_nmea, send_test_udp_packet
from src.services.udp_relay import LanWifiUdpRelay
from src.services.wayren_rest_poller import WayrenRestPoller


class WayrenRestConfigBody(BaseModel):
    enabled: Optional[bool] = None
    host: Optional[str] = None
    port: Optional[int] = None
    channels: Optional[List[str]] = None
    interval_sec: Optional[float] = None
    reset_cursors: bool = False


class RelayConfigBody(BaseModel):
    enabled: Optional[bool] = None
    peer_a_ip: Optional[str] = None
    iface_a_ip: Optional[str] = None
    peer_b_ip: Optional[str] = None
    iface_b_ip: Optional[str] = None
    port: Optional[int] = None
    mcast_group: Optional[str] = None
    send_multicast: Optional[bool] = None


class CryptoKeyBody(BaseModel):
    key: str = ""


class AgingConfigBody(BaseModel):
    bft_aging_sec: Optional[int] = None
    track_aging_sec: Optional[int] = None
    shape_aging_sec: Optional[int] = None
    route_aging_sec: Optional[int] = None
    jm_aging_sec: Optional[int] = None


class CryptoTestSendBody(BaseModel):
    passphrase: str = "1234"
    callsign: str = "E2EE-LAB-01"
    lat: float = 13.9131
    lon: float = 100.4521
    port: int = 43210


class ForwardConfigBody(BaseModel):
    enabled: Optional[bool] = None
    ingest_url: Optional[str] = None
    api_key: Optional[str] = None
    mission_id: Optional[str] = None


class ProbeBody(BaseModel):
    host: str
    ports: Optional[List[int]] = None


class TestSendBody(BaseModel):
    fmt: str = "cot_xml"
    port: int = 6969
    uid: str = "WAYREN-HUB-OGGBLAFBOHIDIKDJ"
    callsign: str = "RANGER-ALPHA-01"
    lat: float = 13.7563
    lon: float = 100.5018


def create_app(
    *,
    enable_listeners: bool = True,
    udp_ports: Optional[List[int]] = None,
    multicast_groups: Optional[List[str]] = None,
    tcp_ports: Optional[List[int]] = None,
    store: Optional[CaptureStore] = None,
) -> FastAPI:
    """Build configured FastAPI application for Blackbox -> COPv2 bridging."""
    bridge = Copv2Bridge(
        ingest_url=COPV2_INGEST_URL,
        api_key=COPV2_INGEST_API_KEY,
        mission_id=COPV2_DEFAULT_MISSION_ID,
        enabled=COPV2_FORWARD_ENABLED,
    )
    capture_store = store or CaptureStore(bridge=bridge)
    udp_relay = LanWifiUdpRelay()
    wayren_poller = WayrenRestPoller(
        on_message=lambda host, port, raw_bytes: capture_store.record_packet("rest", port, host, port, raw_bytes)
    )

    def _on_wire_packet(transport: str, listen_port: int, remote_ip: str, remote_port: int, raw_bytes: bytes):
        if transport.lower() == "udp":
            udp_relay.maybe_relay(listen_port, remote_ip, raw_bytes)
        return capture_store.record_packet(transport, listen_port, remote_ip, remote_port, raw_bytes)

    listener_mgr = StreamListenerManager(
        udp_ports=UDP_PORTS if udp_ports is None else udp_ports,
        multicast_groups=UDP_MULTICAST_GROUPS if multicast_groups is None else multicast_groups,
        tcp_ports=TCP_PORTS if tcp_ports is None else tcp_ports,
        on_packet=_on_wire_packet,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if enable_listeners:
            listener_mgr.start()
        try:
            yield
        finally:
            wayren_poller.close()
            udp_relay.close()
            if enable_listeners:
                listener_mgr.stop()
            bridge.close()

    app = FastAPI(
        title="Blackbox (Wayren HUB / MIMS Ranger) -> COPv2 Bridge",
        description="Captures Wayren HUB / MIMS CoT / NMEA / JSON telemetry on this MacBook and streams it directly to COPv2.",
        version="1.0.0",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.store = capture_store
    app.state.bridge = bridge
    app.state.listeners = listener_mgr
    app.state.udp_relay = udp_relay
    app.state.wayren_poller = wayren_poller

    @app.get("/", include_in_schema=False)
    def inspector_ui():
        page = WEB_DIR / "inspector.html"
        if page.exists():
            return FileResponse(page, headers={"Cache-Control": "no-store, max-age=0"})
        return JSONResponse({"message": "inspector.html not found"}, status_code=404)

    @app.get("/health")
    def health() -> Dict[str, Any]:
        return {
            "status": "healthy",
            "local_ips": discover_local_ips(),
            "bindings": listener_mgr.active_bindings,
            "stats": capture_store.get_stats(),
        }

    @app.get("/api/status")
    def status(limit: int = Query(30, ge=1, le=200)) -> Dict[str, Any]:
        rs = udp_relay.get_status()
        ws = wayren_poller.get_status()
        peer_b = ws["host"] if ws.get("enabled") else rs["peer_b_ip"]
        net_diag = discover_network_diagnostics()
        return {
            "local_ips": net_diag["interfaces"],
            "network_diagnostics": net_diag,
            "serial_ports": discover_serial_ports(),
            "blackbox_lan_peers": net_diag["wayren_peers"],
            "bindings": listener_mgr.active_bindings,
            "stats": capture_store.get_stats(),
            "crypto_status": capture_store.get_crypto_status(),
            "aging_config": capture_store.get_aging_config(),
            "relay_status": rs,
            "wayren_rest_status": ws,
            "device_split": capture_store.get_two_device_summary(
                peer_a_ip=rs["peer_a_ip"],
                peer_b_ip=peer_b,
            ),
            "forward_config": bridge.get_config(),
            "wayren_units": capture_store.get_wayren_units(),
            "active_tracks": capture_store.get_active_tracks(),
            "biometrics_feed": capture_store.get_biometrics_feed(),
            "radio_status_feed": capture_store.get_radio_status_feed(),
            "ptt_feed": capture_store.get_ptt_feed(),
            "tactical_overlays": capture_store.get_tactical_overlays(),
            "pending_transfers": capture_store.get_pending_transfers(),
            "events_feed": capture_store.get_events(limit=50),
            "received_files": capture_store.get_files(limit=30),
            "function_checklist": capture_store.get_function_checklist(),
            "recent_captures": capture_store.get_recent_captures(limit=limit),
        }

    @app.get("/api/network/diagnostics")
    def network_diagnostics() -> Dict[str, Any]:
        return discover_network_diagnostics()

    @app.get("/api/aging/config")
    def get_aging_config() -> Dict[str, int]:
        return capture_store.get_aging_config()

    @app.post("/api/aging/config")
    def update_aging_config(body: AgingConfigBody) -> Dict[str, int]:
        return capture_store.configure_aging(
            bft_aging_sec=body.bft_aging_sec,
            track_aging_sec=body.track_aging_sec,
            shape_aging_sec=body.shape_aging_sec,
            route_aging_sec=body.route_aging_sec,
            jm_aging_sec=body.jm_aging_sec,
        )

    @app.get("/api/export/raw", include_in_schema=False)
    def export_raw_jsonl(include_sync: bool = Query(True)):
        """Download untruncated raw device wire captures (raw_hex + raw_base64 + original) for Dev team."""
        records = capture_store.read_export_records(include_sync=include_sync)
        body = "\n".join(json.dumps(r, ensure_ascii=False) for r in records) + ("\n" if records else "")
        fname = capture_store.get_raw_wire_log_path().name
        return Response(
            content=body,
            media_type="application/x-ndjson; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{fname}"',
                "Cache-Control": "no-store",
            },
        )

    @app.get("/api/export/original-json", include_in_schema=False)
    def export_original_json(include_sync: bool = Query(False)):
        """Download clean JSON array containing ONLY pure original device/MIMS schema data (no COPv2 transform)."""
        records = capture_store.read_export_records(include_sync=include_sync)
        cleaned = [
            {
                "seq": r.get("seq"),
                "received_at": r.get("received_at"),
                "transport": r.get("transport"),
                "listen_port": r.get("listen_port"),
                "remote": r.get("remote"),
                "size_bytes": r.get("size_bytes"),
                "format": r.get("format"),
                "function_keys": r.get("function_keys") or [],
                "original": r.get("original"),
            }
            for r in records
            if include_sync or r.get("original") is not None
        ]
        fname = capture_store.get_raw_wire_log_path().name.replace("raw_wire_", "mims_original_").replace(".jsonl", ".json")
        return Response(
            content=json.dumps(cleaned, ensure_ascii=False, indent=2),
            media_type="application/json; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{fname}"',
                "Cache-Control": "no-store",
            },
        )

    @app.get("/wayren_decoder.js", include_in_schema=False)
    def download_wayren_decoder():
        """Serve standalone zero-dependency Node.js Wayren UDP:14000 decoder."""
        decoder_path = WEB_DIR.parent / "wayren_decoder.js"
        if not decoder_path.exists():
            return JSONResponse({"error": "wayren_decoder.js not found"}, status_code=404)
        return FileResponse(decoder_path, media_type="application/javascript; charset=utf-8", filename="wayren_decoder.js")

    @app.get("/api/bundle.tar.gz", include_in_schema=False)
    def download_agent_bundle():
        """Serve clean portable blackbox_to_copv2.tar.gz for 1-command deployment to Linux/Ubuntu servers."""
        import io
        import tarfile

        project_root = WEB_DIR.parent
        buf = io.BytesIO()
        allowed_roots = {"run.py", "requirements.txt", "config", "src", "web", "tests"}
        skip_parts = {"__pycache__", ".venv", "venv", ".git", ".pytest_cache"}
        with tarfile.open(fileobj=buf, mode="w:gz") as tf:
            for item in sorted(project_root.rglob("*")):
                rel = item.relative_to(project_root)
                if not rel.parts or rel.parts[0] not in allowed_roots:
                    continue
                if any(part in skip_parts or part.startswith(".") for part in rel.parts):
                    continue
                if item.is_file():
                    tf.add(str(item), arcname=f"blackbox_to_copv2/{rel.as_posix()}")
        return Response(
            content=buf.getvalue(),
            media_type="application/gzip",
            headers={
                "Content-Disposition": 'attachment; filename="blackbox_to_copv2.tar.gz"',
                "Cache-Control": "no-store",
            },
        )

    @app.get("/api/files/{file_key}", include_in_schema=False)
    def serve_received_file(file_key: str):
        info = capture_store.get_file_info(file_key)
        if not info:
            return JSONResponse({"error": "File not found"}, status_code=404)
        fpath, mime = info
        if not fpath.exists():
            return JSONResponse({"error": "File missing on disk"}, status_code=404)
        return FileResponse(fpath, media_type=mime, filename=fpath.name)

    @app.post("/api/blackbox/ingest")
    async def ingest_raw(request: Request) -> Dict[str, Any]:
        """Accept raw CoT XML, NMEA, or JSON directly over HTTP."""
        raw_bytes = await request.body()
        client_host = request.client.host if request.client else "127.0.0.1"
        client_port = request.client.port if request.client else 0
        entry = capture_store.record_packet("http", 8097, client_host, client_port, raw_bytes)
        return {
            "status": "accepted",
            "seq": entry["seq"],
            "format": entry["format"],
            "parsed_tracks_count": entry["parsed_tracks_count"],
            "copv2_positions": entry["copv2_positions"],
        }

    @app.post("/api/blackbox/probe")
    def probe_device(body: ProbeBody) -> Dict[str, Any]:
        """Scan common Wayren Companion / MIMS / TAK ports on a LAN target IP."""
        default_ports = [80, 443, 5000, 8000, 8080, 8087, 8088, 8089, 9000, 14000, 14555, 50051]
        target_ports = body.ports or default_ports
        results = probe_tcp_ports(body.host.strip(), target_ports)
        return {"host": body.host.strip(), "results": results}

    @app.post("/api/blackbox/test-send")
    def test_send(body: TestSendBody) -> Dict[str, Any]:
        """Explicitly send a real local UDP datagram to verify the pipeline end-to-end."""
        if body.fmt == "nmea":
            payload = build_sample_nmea()
        elif body.fmt == "json":
            payload = json.dumps(
                {
                    "serialNumber": body.uid,
                    "callsign": body.callsign,
                    "latitude": body.lat,
                    "longitude": body.lon,
                    "altitudeM": 20.0,
                    "speedKph": 12.5,
                    "headingDeg": 90.0,
                }
            ).encode("utf-8")
        else:
            payload = build_sample_cot_xml(
                uid=body.uid,
                callsign=body.callsign,
                lat=body.lat,
                lon=body.lon,
            )

        sent = send_test_udp_packet(payload, host="127.0.0.1", port=body.port)
        return {"status": "sent", "bytes_sent": sent, "target": f"127.0.0.1:{body.port}", "format": body.fmt}

    @app.post("/api/copv2/config")
    def update_forward_config(body: ForwardConfigBody) -> Dict[str, Any]:
        return bridge.configure(
            enabled=body.enabled,
            ingest_url=body.ingest_url,
            api_key=body.api_key,
            mission_id=body.mission_id,
        )

    @app.post("/api/captures/clear")
    def clear_captures() -> Dict[str, str]:
        capture_store.clear()
        return {"status": "cleared"}

    @app.get("/api/crypto/status")
    def get_crypto_status() -> Dict[str, Any]:
        return capture_store.get_crypto_status()

    @app.post("/api/crypto/key")
    def set_crypto_key(body: CryptoKeyBody) -> Dict[str, Any]:
        """Set operator decryption passphrase and re-evaluate buffered captures immediately."""
        return {"status": "updated", "crypto_status": capture_store.set_decryption_key(body.key)}

    @app.delete("/api/crypto/key")
    def delete_crypto_key() -> Dict[str, Any]:
        """Clear operator passphrase and lock encrypted captures immediately."""
        return {"status": "cleared", "crypto_status": capture_store.clear_decryption_key()}

    @app.get("/api/relay/status")
    def get_relay_status() -> Dict[str, Any]:
        return udp_relay.get_status()

    @app.post("/api/relay/config")
    def configure_relay(body: RelayConfigBody) -> Dict[str, Any]:
        """Enable/disable two-way UDP:14000 LAN <-> Wi-Fi peer relay."""
        return udp_relay.configure(
            enabled=body.enabled,
            peer_a_ip=body.peer_a_ip,
            iface_a_ip=body.iface_a_ip,
            peer_b_ip=body.peer_b_ip,
            iface_b_ip=body.iface_b_ip,
            port=body.port,
            mcast_group=body.mcast_group,
            send_multicast=body.send_multicast,
        )

    @app.get("/api/wayren-rest/status")
    def get_wayren_rest_status() -> Dict[str, Any]:
        return wayren_poller.get_status()

    @app.post("/api/wayren-rest/config")
    def configure_wayren_rest(body: WayrenRestConfigBody) -> Dict[str, Any]:
        """Enable/disable direct Wayren REST (:7070) polling without any phone app."""
        return wayren_poller.configure(
            enabled=body.enabled,
            host=body.host,
            port=body.port,
            channels=body.channels,
            interval_sec=body.interval_sec,
            reset_cursors=body.reset_cursors,
        )

    @app.post("/api/crypto/test-encrypted")
    def send_encrypted_lab_test(body: CryptoTestSendBody) -> Dict[str, Any]:
        """Send an AES-256-GCM encrypted MIMS TRK_DATA UDP packet locally for key-gate testing."""
        passphrase = str(body.passphrase or "").strip() or "1234"
        inner_json = json.dumps(
            {
                "action": "TRK_DATA",
                "guid": "e2ee-lab-test-unit-01",
                "callsign": body.callsign,
                "latitude": body.lat,
                "longitude": body.lon,
                "remark": f"Lab E2EE Test (AES-256-GCM, KeyLen={len(passphrase)})",
            },
            ensure_ascii=False,
        ).encode("utf-8")
        encrypted_bytes = encrypt_packet_envelope(inner_json, passphrase)
        sent = send_test_udp_packet(encrypted_bytes, host="127.0.0.1", port=body.port)
        return {
            "status": "sent",
            "cipher": "AES-256-GCM (BBEC1)",
            "bytes_sent": sent,
            "target": f"127.0.0.1:{body.port}",
        }

    @app.get("/api/v1/tracking/snapshot")
    def tracking_snapshot(missionId: Optional[str] = Query(None)) -> Dict[str, Any]:
        """Instant WebC4I-compatible snapshot of current BLACKBOX active & LOST BFT positions."""
        positions = capture_store.get_active_tracks()
        out: Dict[str, Any] = {
            "type": "tracking.position.snapshot",
            "positions": positions,
            "count": len(positions),
        }
        if missionId and missionId.strip():
            out["missionId"] = missionId.strip()
        elif bridge.mission_id:
            out["missionId"] = bridge.mission_id
        return out

    @app.get("/api/v1/tracking/events")
    async def sse_tracking_events(missionId: Optional[str] = Query(None)):
        """COPv2-compatible SSE stream consumed directly by jdsp-web `useGlobalTracking.ts`."""
        loop = asyncio.get_running_loop()
        queue = capture_store.subscribe_sse(loop)

        def _format_batch(positions: List[Dict[str, Any]]) -> str:
            payload: Dict[str, Any] = {
                "type": "tracking.position.batch",
                "positions": positions,
            }
            if missionId and missionId.strip():
                payload["missionId"] = missionId.strip()
            elif bridge.mission_id:
                payload["missionId"] = bridge.mission_id
            return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"

        async def event_generator():
            try:
                initial = capture_store.get_active_tracks()
                if initial:
                    yield _format_batch(initial)
                else:
                    yield ": connected\n\n"

                while True:
                    try:
                        positions = await asyncio.wait_for(queue.get(), timeout=15.0)
                        yield _format_batch(positions)
                    except asyncio.TimeoutError:
                        yield ": keep-alive\n\n"
            finally:
                capture_store.unsubscribe_sse(queue)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
            },
        )

    return app
