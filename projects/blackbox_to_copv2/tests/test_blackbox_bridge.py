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

    def test_wayren_lan_blueforce_domain_and_sync_ctrl(self):
        # Real packet payload pattern captured from Blackbox ETH 192.168.99.10:14000 (UUID + bearing 104.62)
        real_pkt = bytes.fromhex(
            "800000006b0e71b1636e46cfab12109f000000007e00000007863749069ab93f6e4fd1e335"
            "ba676ffe14153959aee196ae757bd028e389715b857b384390ffe778c9c1ef3adac7f3b00d00000000"
            "0a0f426c7565666f726365446f6d61696e12354a260a2437383066306365302d633461372d336236642d"
            "613265372d3266383139343632386333346a0b4a09090000000064275a40b109da4fc6907d0000005e9c829b5d0fed18"
        )
        res = parse_payload(real_pkt, source_hint="BB-192-168-99-10")
        self.assertEqual(res.fmt, "wayren_domain")
        self.assertEqual(res.tracks, [])
        w = res.extra["wayren"]
        self.assertEqual(w["domain"], "BlueforceDomain")
        self.assertEqual(w["unit_uuid"], "780f0ce0-c4a7-3b6d-a2e7-2f8194628c34")
        self.assertAlmostEqual(w["bearing_deg"], 104.62, places=2)

        # Control sync beacon starting with 20 zero bytes + 0x80000000
        ctrl_pkt = (b"\x00" * 20) + bytes.fromhex("800000006b0e7079") + (b"\xaa" * 32)
        res_ctrl = parse_payload(ctrl_pkt)
        self.assertEqual(res_ctrl.fmt, "wayren_sync_ctrl")

        # Simulated BlueforceDomain containing IEEE-754 double GPS (lat=13.913863, lon=100.452102)
        import struct
        lat_lon_sub = b"\x09" + struct.pack("<d", 13.913863) + b"\x11" + struct.pack("<d", 100.452102)
        pos_block = bytes([0x6A, len(lat_lon_sub)]) + lat_lon_sub
        uuid_block = b"\x4a\x26\x0a\x24" + b"780f0ce0-c4a7-3b6d-a2e7-2f8194628c34"
        inner = uuid_block + pos_block
        gps_pkt = b"\x0a\x0fBlueforceDomain\x12" + bytes([len(inner)]) + inner
        res_gps = parse_payload(gps_pkt)
        self.assertEqual(res_gps.fmt, "wayren_domain")
        self.assertEqual(len(res_gps.tracks), 1)
        self.assertAlmostEqual(res_gps.tracks[0].latitude, 13.913863, places=6)
        self.assertAlmostEqual(res_gps.tracks[0].longitude, 100.452102, places=6)

    def test_wayren_fragment_reassembly_reversed_chunks_with_full_gps(self):
        # Construct exact 271-byte seq=29-style Wayren payload split at 200B, sent out-of-order (offset=200 before offset=0)
        import struct
        from src.parsers.packet_parser import WayrenFragmentAssembler

        # Build exact 217-byte BlueforceDomain body (54-byte router prefix + 217B = 271B total!)
        kin_body = (
            b"\x09" + struct.pack("<d", 13.890625)
            + b"\x11" + struct.pack("<d", 100.6256901)
            + b"\x1a\x09\x09" + struct.pack("<d", 5.278639)
            + b"\x22\x09\x09" + struct.pack("<d", 5.278639)
            + b"\x32\x0b\x12\x09\x09" + struct.pack("<d", 7.60)
            + b"\x40\x03"
            + b"\x4a\x09\x09" + struct.pack("<d", 138.54602)
            + b"\x6a\x00"
        )
        # Pad prefix inside domain body so lat double straddles byte 200 just like seq=29
        uuid_part = b"\x4a\x26\x0a\x24" + b"780f0ce0-c4a7-3b6d-a2e7-2f8194628c34"
        pad_len = 271 - (54 + 17 + 3 + len(uuid_part) + len(kin_body))
        pad_sub = b"\x1a" + bytes([pad_len - 2]) + (b"x" * (pad_len - 2))
        domain_body = uuid_part + pad_sub + kin_body
        envelope = b"\x0a\x0fBlueforceDomain\x12" + bytes([(len(domain_body) & 0x7F) | 0x80, len(domain_body) >> 7]) + domain_body
        full_payload = (b"\x07" + (b"\xaa" * 53)) + envelope
        self.assertEqual(len(full_payload), 271)

        msg_id = bytes.fromhex("cf1c144dbebf4c3b")
        # Real Wayren segmentation: chunk(offset=0) holds [4B total_len || 196B payload[0:196]] (+ optional 18B UDP trailer);
        # chunk(offset=200) holds payload[196:] (+ 2B suffix).
        chunk0 = (
            b"\x80\x00\x00\x00\x6b\x0e\x74\xe1"
            + msg_id
            + struct.pack(">I", 0)
            + struct.pack("<I", len(full_payload))
            + full_payload[:196]
            + (b"\xaa" * 16 + b"\xed\x18")
        )
        chunk1 = (
            b"\x80\x00\x00\x00\x6b\x0e\x74\xe1"
            + msg_id
            + struct.pack(">I", 200)
            + full_payload[196:]
            + b"\xf9\x05"
        )

        # Case 1: Both chunks reversed inside ONE UDP datagram (like seq=29)
        combined_pkt = chunk1 + chunk0
        res1 = parse_payload(combined_pkt, source_hint="BB-192-168-99-10")
        self.assertEqual(res1.fmt, "wayren_domain")
        self.assertEqual(len(res1.tracks), 1)
        t1 = res1.tracks[0]
        self.assertAlmostEqual(t1.latitude, 13.890625, places=6)
        self.assertAlmostEqual(t1.longitude, 100.625690, places=6)
        self.assertAlmostEqual(t1.altitude_m, 5.28, places=2)
        self.assertAlmostEqual(t1.accuracy_m, 7.60, places=2)
        self.assertIsNone(t1.speed_kph)
        self.assertAlmostEqual(t1.heading_deg, 138.55, places=2)

        # Case 2: Arriving as TWO separate UDP packets out of order into WayrenFragmentAssembler
        asm = WayrenFragmentAssembler()
        r_part1 = parse_payload(chunk1, wayren_assembler=asm)
        self.assertEqual(r_part1.fmt, "wayren_fragment")
        self.assertEqual(r_part1.tracks, [])
        r_done = parse_payload(chunk0, wayren_assembler=asm)
        self.assertEqual(r_done.fmt, "wayren_domain")
        self.assertEqual(len(r_done.tracks), 1)
        self.assertAlmostEqual(r_done.tracks[0].latitude, 13.890625, places=6)
        self.assertAlmostEqual(r_done.tracks[0].longitude, 100.625690, places=6)

        # Case 3: Real seq=25 223-byte capture from 192.168.99.10:14000 (verifies depth-5 Speed=8.5 extraction & honest callsign=None)
        real_seq25 = bytes.fromhex(
            "800000006b0e78519c42ed2d219b8e0a00000000b500000007d423fb079ab93f6e4fd1e335ba676ffe14153959"
            "aee196ae757bd028e389715b857b384390ffe778c9c1ef3a9ae2f3b00d000000000a0f426c7565666f72636544"
            "6f6d61696e126c4a260a2437383066306365302d633461372d336236642d613265372d3266383139343632386333"
            "346a422a350972d1fb8c2cdb2b40115f5a16440b2859401a0909d8ad947e95501440220909d8ad947e9550144032"
            "0b12090900000000000021404a090900000000e8f75540e90c18825f6d030000001c81b47ee810ed18"
        )
        r25 = parse_payload(real_seq25, source_hint="BB-192-168-99-10")
        self.assertEqual(r25.fmt, "wayren_domain")
        w25 = r25.extra["wayren"]
        self.assertIsNone(w25["callsign"])
        self.assertAlmostEqual(w25["latitude"], 13.928074, places=6)
        self.assertAlmostEqual(w25["longitude"], 100.625688, places=6)
        self.assertAlmostEqual(w25["altitude_m"], 5.08, places=2)
        self.assertAlmostEqual(w25["accuracy_m"], 8.5, places=2)
        self.assertIsNone(w25["speed"])
        self.assertAlmostEqual(w25["bearing_deg"], 87.87, places=2)

        # Case 4: Real seq=54 (BlueforceDomain, 2frags, callsign="boss") captured from 192.168.99.10:14000
        real_seq54 = bytes.fromhex(
            "800000006b0e8b063024da15e8ae0150000000c840113b10c43f0d2859401a09098e5a38ca802625402209098e5a38"
            "ca80262540320b12090900000000000024403200380040034a09090000000043d869405000580160016a0070007001"
            "f105800000006b0e8b063024da15e8ae0150000000000e01000007ea3c130b9ab93f6e4fd1e335ba676ffe14153959"
            "aee196ae757bd028e389715b857b384390ffe778c9c1ef3abcb5f4b00d000000000a0f426c7565666f726365446f"
            "6d61696e12c40142004a3a0a2437383066306365302d633461372d336236642d613265372d32663831393436323863"
            "33341204626f737318fd98a986a33420a698bc86a3345a280a260a2464336464663636612d623662612d343265662d"
            "623364372d65616265626265353663643260016a561a0022002a35095cc314fe6fdb2be10dabc23a1a2f0000005341"
            "70884315ed18"
        )
        r54 = parse_payload(real_seq54, source_hint="BB-192-168-99-10")
        self.assertEqual(r54.fmt, "wayren_domain")
        w54 = r54.extra["wayren"]
        self.assertEqual(w54["domain"], "BlueforceDomain")
        self.assertEqual(w54["unit_uuid"], "780f0ce0-c4a7-3b6d-a2e7-2f8194628c34")
        self.assertEqual(w54["callsign"], "boss")
        self.assertAlmostEqual(w54["latitude"], 13.928589, places=6)
        self.assertAlmostEqual(w54["longitude"], 100.625809, places=6)
        self.assertAlmostEqual(w54["altitude_m"], 10.58, places=2)
        self.assertAlmostEqual(w54["accuracy_m"], 10.0, places=2)
        self.assertIsNone(w54["speed"])
        self.assertAlmostEqual(w54["bearing_deg"], 206.76, places=2)

        # Case 5: Real seq=49 (TrackDomain, 2frags, track boss-Trk3) captured from 192.168.99.10:14000
        real_seq49 = bytes.fromhex(
            "800000006b0e8ae17c4ba59339270cac000000c8331a0f53484750552d2d2d2d2d2d2d2d2d2d22002a23091c473f"
            "d309912b4011036f32ca6c1659401a09090000000041e415403204080112003200380340034a005000580060016a"
            "00e905800000006b0e8ae17c4ba59339270cac000000000d010000077759da359ab93f6e4fd1e335c55f4daf5eef"
            "38d6a1deff53e8595de2e389715b857b384390ffe778c9c1ef3af2b4f4b00d000000000a0b547261636b446f6d"
            "61696e12c7014a2c0a2437383066306365302d633461372d336236642d613265372d326638313934363238633334"
            "1204626f737352006a94010a3f0a2434343332653239392d326232392d346433332d393863392d38616634313330"
            "66323365621209626f73732d54726b3318e784ba86a33420e784ba86a3341209626f73732d54726be10dabc23a1a"
            "2a000000b598ce153b15ed18"
        )
        r49 = parse_payload(real_seq49, source_hint="BB-192-168-99-10")
        self.assertEqual(r49.fmt, "wayren_domain")
        w49 = r49.extra["wayren"]
        self.assertEqual(w49["domain"], "TrackDomain")
        self.assertEqual(w49["unit_uuid"], "4432e299-2b29-4d33-98c9-8af4130f23eb")
        self.assertEqual(w49["callsign"], "boss-Trk3")
        self.assertAlmostEqual(w49["latitude"], 13.783278, places=6)
        self.assertAlmostEqual(w49["longitude"], 100.350390, places=6)
        self.assertAlmostEqual(w49["altitude_m"], 5.47, places=2)

        # Case 6: Large >64KB file transfer datagram (3 packed chunks > 65536 + false 80000000 inside payload rejected)
        from src.parsers.packet_parser import _split_wayren_chunks
        msg_id = bytes.fromhex("902d867fafdf4d2f")
        ts_hdr = b"\x6b\x0e\x9b\x59"
        # First chunk contains false 8000000000000000... at offset 20 inside payload (must be ignored!)
        c_big1 = b"\x80\x00\x00\x00" + ts_hdr + msg_id + struct.pack(">I", 688000) + (b"\x00" * 16 + b"\x80\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff\xff\xff" + b"\xaa" * 100)
        c_big2 = b"\x80\x00\x00\x00" + ts_hdr + msg_id + struct.pack(">I", 687800) + (b"\xbb" * 202)
        c_big3 = b"\x80\x00\x00\x00" + ts_hdr + msg_id + struct.pack(">I", 687600) + (b"\xcc" * 202)
        chunks_big = _split_wayren_chunks(c_big1 + c_big2 + c_big3)
        self.assertEqual([c["offset"] for c in chunks_big], [688000, 687800, 687600])

        # Case 7: Real TrackDomain with unitDescription remark="bosss1347876" (seq=16 captured 17:20:15)
        real_seq16_remark = bytes.fromhex(
            "800000006b0e9f5f8486598a898241e3000000c8a33412096e7574742d54726b311a0f534e4750552d2d2d2d2d"
            "2d2d2d2d2d22002a2309e3c01a67729d2b40119ec79f27591759401a0909000000c01fc7094032040801120032"
            "00380240034a005000580060016a00c906800000006b0e9f5f8486598a898241e3000000001901000007bc3a6d"
            "089ab93f6e4fd1e3351a6b47cd827338bbab6fe2eba4b4f6b9e389715b857b384390ffe778c9c1ef3aee86f5b0"
            "0d000000000a0b547261636b446f6d61696e12d3014a2c0a2437383066306365302d633461372d336236642d61"
            "3265372d32663831393436323863333412046e757474520c626f737373313334373837366a94010a3f0a243334"
            "6136313439662d623938372d343830392d396166662d62626662383466306266393612096e7574742d54726b31"
            "189c97fa88a334209c97fa88e10dd0dee09968000000f3715956001aed18"
        )
        r16 = parse_payload(real_seq16_remark, source_hint="BB-192-168-99-10")
        self.assertEqual(r16.fmt, "wayren_domain")
        w16 = r16.extra["wayren"]
        self.assertEqual(w16["callsign"], "nutt-Trk1")
        self.assertEqual(w16["originator_callsign"], "nutt")
        self.assertEqual(w16["description"], "bosss1347876")
        self.assertEqual(w16["sidc"], "SNGPU----------")
        self.assertAlmostEqual(w16["latitude"], 13.807513, places=6)
        self.assertAlmostEqual(w16["longitude"], 100.364817, places=6)
        self.assertEqual(r16.tracks[0].remarks, "bosss1347876")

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

                # Verify MIMS ASPIS JSON events (Chat, Alert, Biometrics) & TCP:43594 File Transfer
                chat_payload = json.dumps({
                    "action": "FREE_TXT",
                    "messageFromName": "nutt",
                    "messageTextMessage": "ทดสอบแชทถึงศูนย์",
                    "messageMediaPathsFileNames": ["photo.jpg"],
                }).encode("utf-8")
                client.post("/api/blackbox/ingest", content=chat_payload)

                alert_payload = json.dumps({
                    "action": "TRK_EMRGC_TX",
                    "alertGuid": "11111111-1111-1111-1111-111111111111",
                    "alertName": "Troops in contact",
                    "alertSeverity": 2,
                    "trackName": "nutt",
                }).encode("utf-8")
                client.post("/api/blackbox/ingest", content=alert_payload)

                jpeg_fake = b"\xff\xd8\xff\xe0" + (b"\xaa" * 64) + b"\xff\xd9"
                guid = b"e546868c-47cc-465b-aa2a-0f0a129adbcf"
                import struct
                tcp_file_frame = struct.pack(">II", 1003, len(jpeg_fake)) + guid + jpeg_fake
                file_res = client.post("/api/blackbox/ingest", content=tcp_file_frame).json()
                self.assertEqual(file_res["format"], "mims_file")

                full_status = client.get("/api/status").json()
                self.assertEqual(len(full_status["events_feed"]), 2)
                self.assertEqual(len(full_status["received_files"]), 1)
                fmeta = full_status["received_files"][0]
                self.assertEqual(fmeta["mime_type"], "image/jpeg")
                dl = client.get(fmeta["url"])
                self.assertEqual(dl.status_code, 200)
                self.assertEqual(dl.content, jpeg_fake)


if __name__ == "__main__":
    unittest.main(verbosity=2)
