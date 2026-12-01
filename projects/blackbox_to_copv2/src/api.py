"""FastAPI server exposing Blackbox raw capture inspector and COPv2 SSE tracking stream."""

from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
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
    discover_serial_ports,
    discover_wayren_lan_peers,
    probe_tcp_ports,
)
from src.listeners.stream_listeners import StreamListenerManager
from src.services.capture_store import CaptureStore
from src.services.copv2_bridge import Copv2Bridge
from src.services.simulator import build_sample_cot_xml, build_sample_nmea, send_test_udp_packet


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
    listener_mgr = StreamListenerManager(
        udp_ports=UDP_PORTS if udp_ports is None else udp_ports,
        multicast_groups=UDP_MULTICAST_GROUPS if multicast_groups is None else multicast_groups,
        tcp_ports=TCP_PORTS if tcp_ports is None else tcp_ports,
        on_packet=capture_store.record_packet,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if enable_listeners:
            listener_mgr.start()
        try:
            yield
        finally:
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
        return {
            "local_ips": discover_local_ips(),
            "serial_ports": discover_serial_ports(),
            "blackbox_lan_peers": discover_wayren_lan_peers(),
            "bindings": listener_mgr.active_bindings,
            "stats": capture_store.get_stats(),
            "forward_config": bridge.get_config(),
            "wayren_units": capture_store.get_wayren_units(),
            "active_tracks": capture_store.get_active_tracks(),
            "pending_transfers": capture_store.get_pending_transfers(),
            "events_feed": capture_store.get_events(limit=50),
            "received_files": capture_store.get_files(limit=30),
            "recent_captures": capture_store.get_recent_captures(limit=limit),
        }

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
