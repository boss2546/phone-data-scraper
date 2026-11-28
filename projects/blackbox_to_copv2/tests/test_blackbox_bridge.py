"""End-to-end test suite for Blackbox -> COPv2 Bridge (no mocks on core sockets/HTTP)."""

from __future__ import annotations

import json
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_DIR))

from fastapi.testclient import TestClient

from src.api import create_app
from src.listeners.stream_listeners import StreamListenerManager
from src.parsers.packet_parser import parse_payload
from src.services.capture_store import CaptureStore
from src.services.copv2_bridge import Copv2Bridge
from src.services.simulator import build_sample_cot_xml, build_sample_nmea


class TestPacketParser(unittest.TestCase):
    def test_cot_xml_ground_air_sea_and_sentinel(self):
        xml = (
            '<event version="2.0" uid="BB-001" type="a-f-G-U-C" time="2026-11-26T06:30:00Z">'
            '<point lat="13.7563" lon="100.5018" hae="9999999.0" ce="4.5" le="9999999.0"/>'
            '<detail><contact callsign="RANGER-1"/><track course="180.0" speed="10.0"/></detail>'
            "</event>"
            '<event version="2.0" uid="AIR-01" type="a-f-A-M-F" time="2026-11-26T06:30:01Z">'
            '<point lat="14.1" lon="100.6" hae="1200.0" ce="10.0"/>'
            '<detail><contact callsign="UAV-01"/></detail>'
            "</event>"
            '<event version="2.0" uid="SEA-01" type="a-f-S-X" time="2026-11-26T06:30:02Z">'
            '<point lat="12.5" lon="100.9" hae="0"/>'
            '<detail><contact callsign="HTMS-1"/></detail>'
            "</event>"
        ).encode("utf-8")

        res = parse_payload(xml)
        self.assertEqual(res.fmt, "cot_xml")
        self.assertEqual(len(res.tracks), 3)

        g, a, s = res.tracks
        self.assertEqual((g.serial_number, g.callsign, g.asset_domain), ("BB-001", "RANGER-1", "GROUND"))
        self.assertIsNone(g.altitude_m)  # sentinel filtered
        self.assertEqual(g.speed_kph, 36.0)  # 10 m/s -> 36 kph
        self.assertEqual(g.heading_deg, 180.0)
        self.assertEqual(g.accuracy_m, 4.5)

        self.assertEqual((a.asset_domain, a.equipment_type, a.service_branch), ("AIR", "AIRCRAFT", "RTAF"))
        self.assertEqual((s.asset_domain, s.equipment_type, s.service_branch), ("SEA", "SEA_SURFACE", "RTN"))

    def test_nmea_rmc_and_bad_checksum(self):
        good = build_sample_nmea()
        res = parse_payload(good, source_hint="WAYREN-D0")
        self.assertEqual(res.fmt, "nmea")
        self.assertEqual(len(res.tracks), 1)
        t = res.tracks[0]
        self.assertAlmostEqual(t.latitude, 13.7563, places=4)
        self.assertAlmostEqual(t.longitude, 100.5018, places=4)
        self.assertAlmostEqual(t.speed_kph, 23.15, places=2)  # 12.5 kts * 1.852
        self.assertEqual(t.heading_deg, 90.0)

        bad = b"$GPRMC,063000.00,A,1345.3780,N,10030.1080,E,012.5,090.0,261126,,,A*00\r\n"
        self.assertEqual(len(parse_payload(bad).tracks), 0)

    def test_json_and_raw_unknown(self):
        js = json.dumps({"serialNumber": "WB-99", "callsign": "UNIT-99", "lat": 13.5, "lng": 100.2}).encode()
        res = parse_payload(js)
        self.assertEqual(res.fmt, "json")
        self.assertEqual(res.tracks[0].serial_number, "WB-99")

        raw = b"\xde\xad\xbe\xef\x01\x02"
        unk = parse_payload(raw)
        self.assertEqual(unk.fmt, "raw_unknown")
        self.assertEqual(unk.tracks, [])

    def test_mims_aspis_blue_frc_and_trk_data_json(self):
        blue_frc = json.dumps(
            {
                "action": "BLUE_FRC",
                "trackGuid": "780f0ce0-c4a7-3b6d-a2e7-2f8194628c34",
                "trackName": "Test02",
                "trackUpdatedAt": 1795686410787,
                "trackLatitude": 13.91423332,
                "trackLongitude": 100.45197279,
                "trackAltitude": 619.52,
                "trackSpeed": 0.0,
                "trackBearing": 282.22,
                "trackOriginator": "Test02",
                "trackBattleDimension": 3,
            }
        ).encode("utf-8")
        res_bf = parse_payload(blue_frc)
        self.assertEqual(res_bf.fmt, "json")
        self.assertEqual(len(res_bf.tracks), 1)
        t_bf = res_bf.tracks[0]
        self.assertEqual((t_bf.serial_number, t_bf.callsign, t_bf.display_name), ("Test02", "Test02", "Test02"))
        self.assertAlmostEqual(t_bf.latitude, 13.914233, places=6)
        self.assertAlmostEqual(t_bf.altitude_m, 619.52, places=2)
        self.assertAlmostEqual(t_bf.heading_deg, 282.22, places=2)

        trk_data = json.dumps(
            {
                "action": "TRK_DATA",
                "trackSIDC": "SHAPU----------",
                "trackOriginator": "Test01",
                "trackGuid": "1288a2f8-effa-4e83-9eab-986ace71f1b5",
                "trackName": "Test01-Trk6",
                "trackAlias": "Test01-Trk6",
                "trackBattleDimension": 1,
                "trackUpdatedAt": 1795685383523,
                "trackLatitude": 13.904365,
                "trackLongitude": 100.415944,
                "trackAltitude": 15.55,
            }
        ).encode("utf-8")
        res_trk = parse_payload(trk_data)
        self.assertEqual(res_trk.fmt, "json")
        t_trk = res_trk.tracks[0]
        self.assertEqual(t_trk.serial_number, "Test01-Trk6")
        self.assertEqual(t_trk.display_name, "Test01-Trk6 (by Test01)")
        self.assertEqual(t_trk.asset_domain, "AIR")
        self.assertEqual(t_trk.raw_type, "MIMS:TRK_DATA:SHAPU----------")


class TestEndToEndBridge(unittest.TestCase):
    def test_real_udp_listener_to_capture_store_and_copv2_ingest(self):
        received_posts = []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                body = self.rfile.read(length)
                received_posts.append((self.path, self.headers.get("x-api-key"), json.loads(body.decode("utf-8"))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"accepted":1}')

            def log_message(self, *args):
                pass

        srv = HTTPServer(("127.0.0.1", 0), Handler)
        srv_thread = threading.Thread(target=srv.serve_forever, daemon=True)
        srv_thread.start()

        with tempfile.TemporaryDirectory() as tmp:
            bridge = Copv2Bridge(
                ingest_url=f"http://127.0.0.1:{srv.server_port}/api/v1/tracking/positions",
                api_key="test-key",
                mission_id="mission-bb-1",
                enabled=True,
            )
            store = CaptureStore(captures_dir=Path(tmp), bridge=bridge)
            mgr = StreamListenerManager(udp_ports=[0], multicast_groups=[], tcp_ports=[], on_packet=store.record_packet)
            bindings = mgr.start()
            udp_port = bindings[0]["port"]

            try:
                sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                sock.sendto(build_sample_cot_xml(uid="HUB-123", callsign="ALPHA-1"), ("127.0.0.1", udp_port))
                sock.close()

                deadline = time.time() + 3.0
                while time.time() < deadline and not received_posts:
                    time.sleep(0.05)

                self.assertEqual(len(received_posts), 1)
                path, api_key, body = received_posts[0]
                self.assertEqual(path, "/api/v1/tracking/positions")
                self.assertEqual(api_key, "test-key")
                self.assertEqual(body[0]["deviceId"], "HUB-123")
                self.assertEqual(body[0]["missionId"], "mission-bb-1")
                self.assertEqual(body[0]["sourceSystem"], "BLACKBOX")

                tracks = store.get_active_tracks()
                self.assertEqual(len(tracks), 1)
                self.assertEqual(tracks[0]["identityKey"], "BLACKBOX:SERIAL_NUMBER:HUB-123")
                self.assertEqual(tracks[0]["sourceSystem"], "BLACKBOX")
                self.assertEqual(tracks[0]["assetDomain"], "GROUND")
                self.assertTrue(list(Path(tmp).glob("packets_*.jsonl")))
            finally:
                mgr.stop()
                bridge.close()
                srv.shutdown()
                srv.server_close()

    def test_fastapi_http_ingest_and_sse_stream(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = CaptureStore(captures_dir=Path(tmp))
            app = create_app(enable_listeners=False, store=store)
            with TestClient(app) as client:
                res = client.post(
                    "/api/blackbox/ingest",
                    content=build_sample_cot_xml(uid="BB-HTTP-1", callsign="SCOUT-7"),
                )
                self.assertEqual(res.status_code, 200)
                data = res.json()
                self.assertEqual(data["format"], "cot_xml")
                self.assertEqual(data["parsed_tracks_count"], 1)
                pos = data["copv2_positions"][0]
                self.assertEqual(pos["identityKey"], "BLACKBOX:SERIAL_NUMBER:BB-HTTP-1")

                status_res = client.get("/api/status").json()
                self.assertEqual(status_res["stats"]["active_devices_count"], 1)

                with client.stream("GET", "/api/v1/tracking/events?missionId=m-99") as sse:
                    self.assertEqual(sse.status_code, 200)
                    for line in sse.iter_lines():
                        if line.startswith("data: "):
                            event = json.loads(line[6:])
                            self.assertEqual(event["missionId"], "m-99")
                            self.assertEqual(event["positions"][0]["serialNumber"], "BB-HTTP-1")
                            break


if __name__ == "__main__":
    unittest.main(verbosity=2)
