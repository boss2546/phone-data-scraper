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
        # Official MIMS schema specifies `trackAltitude` in feet: 619.52 ft * 0.3048 = 188.83 m
        self.assertAlmostEqual(t_bf.altitude_m, 188.83, places=2)
        self.assertAlmostEqual(t_bf.extra.get("trackAltitudeFt"), 619.52, places=2)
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
                "unitIpList": "192.168.168.10,172.20.10.3",
            }
        ).encode("utf-8")
        res_trk = parse_payload(trk_data)
        self.assertEqual(res_trk.fmt, "json")
        t_trk = res_trk.tracks[0]
        self.assertEqual(t_trk.serial_number, "Test01-Trk6")
        self.assertEqual(t_trk.display_name, "Test01-Trk6 (by Test01)")
        self.assertEqual(t_trk.asset_domain, "AIR")
        self.assertEqual(t_trk.raw_type, "MIMS:TRK_DATA:SHAPU----------")
        self.assertEqual(t_trk.extra.get("unitIpList"), ["192.168.168.10", "172.20.10.3"])

    def test_official_mims_json_schemas_jm_tn_assoc_broadcast_freetext(self):
        jm_pkt = json.dumps(
            {
                "action": "JM",
                "id": "af80c15c-0621-4abe-b941-edc3bbd8c033",
                "userBft": "f73fdc61-cb8f-370e-8d88-c439e7b17725",
                "name": "ranger-JUMP1",
                "jo": "ranger",
                "jAt": 5,
                "oAt": 2,
                "ft": 300,
                "ac": 45,
                "jt": 0,
                "jp": [{"x": 100.5, "y": 13.75, "z": 500.0}, {"x": 100.51, "y": 13.76, "z": 5500.0}],
                "k": 40,
                "noe": 4,
                "sfa": 1,
                "sfl": 1,
                "wdim": 1,
                "wdt": "2026-04-16T00:15Z",
                "nonRangerOriginated": False,
            }
        ).encode("utf-8")
        res_jm = parse_payload(jm_pkt)
        ev_jm = res_jm.extra["mims_event"]
        self.assertEqual(ev_jm["kind"], "JumpMaster")
        self.assertEqual(ev_jm["guid"], "af80c15c-0621-4abe-b941-edc3bbd8c033")
        self.assertEqual(ev_jm["name"], "ranger-JUMP1")
        self.assertEqual(ev_jm["jump_type"], "HALO")
        self.assertEqual(ev_jm["points_count"], 2)

        tn_pkt = json.dumps(
            {
                "action": "TN_ASSOC",
                "source": "a7dfe64a-08ab-481b-97e3-ca1d21f3f63d",
                "track_name": "b5eac0f8-b583-4052-a06f-6c706b8e525d",
                "assoc_tns": [{"tn_type": "Link-16", "tn_value": "00123"}],
            }
        ).encode("utf-8")
        ev_tn = parse_payload(tn_pkt).extra["mims_event"]
        self.assertEqual(ev_tn["action"], "TN_ASSOC")
        self.assertEqual(ev_tn["track_name"], "b5eac0f8-b583-4052-a06f-6c706b8e525d")
        self.assertEqual(ev_tn["assoc_tns"][0]["tn_value"], "00123")

        ft_pkt = json.dumps(
            {
                "action": "FREE_TXT",
                "messageFromName": "Alpha-1",
                "messageFromTrackGuid": "d912c9f0-abb4-4e0b-a197-69cfbc91f4f0",
                "messageToTrackGuids": ["30703FF4-F1F5-4697-B9D6-97807D97DC8E"],
                "messageToChatName": "",
                "messageTextMessage": "Broadcast check",
                "messageMediaPaths": ["bb6cf542-a843-4fc2-9b46-e833cfe86c8a"],
                "messageMediaPathsFilesNames": ["recon.jpg"],
            }
        ).encode("utf-8")
        ev_ft = parse_payload(ft_pkt).extra["mims_event"]
        self.assertTrue(ev_ft["is_broadcast"])
        self.assertEqual(ev_ft["chat_name"], "Broadcast")
        self.assertEqual(ev_ft["media_names"], ["recon.jpg"])

    def test_scytalys_proto3_radio_unit_and_virtual_ptt_and_tcp_file(self):
        import struct

        def _ld(fnum: int, b: bytes) -> bytes:
            return bytes([(fnum << 3) | 2, len(b)]) + b

        def _vi(fnum: int, val: int) -> bytes:
            return bytes([(fnum << 3) | 0, val])

        def _db(fnum: int, val: float) -> bytes:
            return bytes([(fnum << 3) | 1]) + struct.pack("<d", val)

        base_info = _ld(1, b"RadioUnitMessageApi") + _ld(2, b"11111111-2222-3333-4444-555555555555") + _ld(7, _ld(1, b"11111111-2222-3333-4444-555555555555") + _ld(2, b"RANGER-1"))
        ru_id = _ld(1, b"11111111-2222-3333-4444-555555555555") + _ld(2, b"RANGER-1")
        nb_id = _ld(1, b"66666666-7777-8888-9999-000000000000") + _ld(2, b"GR-2")
        snr_metric = _ld(1, _db(1, 74.5))
        nb_pos = _db(1, 13.9135) + _db(2, 100.4521)
        nb = _ld(1, nb_id) + _ld(3, b"192.168.168.12") + _ld(5, snr_metric) + _ld(6, nb_pos) + _vi(9, 0) + _vi(10, 0)
        proto3_pkt = _ld(1, base_info) + _ld(2, ru_id) + _ld(3, b"192.168.168.10") + _vi(4, 0) + _ld(5, nb)

        res_p3 = parse_payload(proto3_pkt, source_hint="BB-RADIO")
        self.assertEqual(res_p3.fmt, "mims_proto3")
        ev_p3 = res_p3.extra["mims_event"]
        self.assertEqual(ev_p3["kind"], "RadioStatus")
        self.assertEqual(ev_p3["source_radio"], "MPU5")
        self.assertEqual(ev_p3["neighbors"][0]["neighborLinkQualityStatus"], "GOOD")
        self.assertEqual(ev_p3["neighbors"][0]["metrics"][0]["overall"], 74.5)
        self.assertEqual(len(res_p3.tracks), 1)
        self.assertAlmostEqual(res_p3.tracks[0].latitude, 13.9135, places=4)

        # Virtual PTT RTP packet: V=2, PT=112, SSRC=0x6d696d73 ('mims')
        rtp_hdr = struct.pack(">BBHII", 0x80, 0x80 | 112, 42, 1600, 0x6D696D73) + b"\xaa\xbb\xcc\xdd"
        res_ptt = parse_payload(rtp_hdr, source_hint="192.168.168.10")
        self.assertEqual(res_ptt.fmt, "virtual_ptt_rtp")
        self.assertEqual(res_ptt.extra["mims_event"]["sequence"], 42)

        # TCP:43594 File Transfer (1003 | total_len | 36B GUID | JPEG payload)
        guid_b = b"e546868c-47cc-465b-aa2a-0f0a129adbcf"
        jpg_b = b"\xff\xd8\xff\xe0TESTJPEGDATA"
        tcp_file = struct.pack(">II", 1003, len(jpg_b)) + guid_b + jpg_b
        res_file = parse_payload(tcp_file)
        self.assertEqual(res_file.fmt, "mims_file")
        self.assertEqual(res_file.extra["file_transfer"]["mime_type"], "image/jpeg")
        self.assertEqual(res_file.extra["file_transfer"]["guid"], guid_b.decode())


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

                # Verify checklist & Dev exports (untruncated raw + pure Original JSON without COPv2)
                chk = {item["key"]: item for item in full_status["function_checklist"]}
                self.assertTrue(chk["freetext"]["captured"])
                self.assertTrue(chk["alert"]["captured"])
                self.assertTrue(chk["file"]["captured"])

                raw_exp = client.get("/api/export/raw?include_sync=1")
                self.assertEqual(raw_exp.status_code, 200)
                raw_lines = [json.loads(line) for line in raw_exp.text.strip().splitlines()]
                self.assertGreaterEqual(len(raw_lines), 4)
                # Ensure no COPv2 clutter inside raw wire lines and raw_hex is complete
                for rl in raw_lines:
                    self.assertNotIn("copv2_positions", rl)
                    self.assertEqual(len(bytes.fromhex(rl["raw_hex"])), rl["size_bytes"])

                orig_exp = client.get("/api/export/original-json")
                self.assertEqual(orig_exp.status_code, 200)
                orig_items = orig_exp.json()
                self.assertTrue(any((it.get("original") or {}).get("action") == "FREE_TXT" for it in orig_items))
                for it in orig_items:
                    self.assertNotIn("copv2_positions", it)

    def test_wayren_repeated_points_new_domains_and_large_raw_record(self):
        import struct

        def varint(n: int) -> bytes:
            out = bytearray()
            while True:
                b = n & 0x7F
                n >>= 7
                if n:
                    out.append(b | 0x80)
                else:
                    out.append(b)
                    break
            return bytes(out)

        def f_bytes(fnum: int, data: bytes) -> bytes:
            return varint((fnum << 3) | 2) + varint(len(data)) + data

        def f_double(fnum: int, val: float) -> bytes:
            return varint((fnum << 3) | 1) + struct.pack("<d", val)

        def f_varint(fnum: int, val: int) -> bytes:
            return varint((fnum << 3) | 0) + varint(val)

        # Build ShapeDomain with 3 repeated polygon points in f2.f14
        pts = [
            f_double(1, 13.7501) + f_double(2, 100.5001),
            f_double(1, 13.7511) + f_double(2, 100.5011),
            f_double(1, 13.7521) + f_double(2, 100.5021),
        ]
        shape_body = (
            f_bytes(8, f_bytes(1, b"11111111-2222-3333-4444-555555555555") + f_bytes(2, "โซนทดสอบ".encode("utf-8")))
            + f_varint(12, 3)
            + b"".join(f_bytes(14, p) for p in pts)
            + f_bytes(20, "พื้นที่ A".encode("utf-8"))
        )
        shape_env = f_bytes(1, b"ShapeDomain") + f_bytes(2, shape_body)
        shape_res = parse_payload(shape_env, source_hint="UDP:14000")
        self.assertEqual(shape_res.fmt, "wayren_domain")
        orig_shape = shape_res.extra["original"]
        self.assertEqual(orig_shape["shapeAlias"], "พื้นที่ A")
        self.assertEqual(len(orig_shape["shapePointsArray"]), 3)
        self.assertAlmostEqual(orig_shape["shapePointsArray"][0]["latitude"], 13.7501, places=4)
        self.assertAlmostEqual(orig_shape["shapePointsArray"][2]["longitude"], 100.5021, places=4)

        # Verify LiveStreamDomain decodes into pure Original JSON
        ls_body = f_bytes(8, b"aaaa-bbbb") + f_bytes(9, b"rtsp://192.168.99.20:8554/cam1") + f_bytes(10, b"DroneCam") + f_varint(13, 1)
        ls_env = f_bytes(1, b"LiveStreamDomain") + f_bytes(2, ls_body)
        ls_res = parse_payload(ls_env, source_hint="UDP:14000")
        self.assertEqual(ls_res.extra["original"]["url"], "rtsp://192.168.99.20:8554/cam1")
        self.assertEqual(ls_res.extra["original"]["urlName"], "DroneCam")
        self.assertEqual(ls_res.extra["mims_event"]["action"], "LIVE_STREAM")

        # Verify >2048B JSON packet is NOT truncated in raw_wire_YYYYMMDD.jsonl
        with tempfile.TemporaryDirectory() as tmp:
            store = CaptureStore(captures_dir=Path(tmp))
            big_json = json.dumps({"action": "AREA_RX", "areaName": "BigPoly", "areaPoints": [{"x": 13.7 + i * 0.001, "y": 100.5} for i in range(120)]}).encode("utf-8")
            self.assertGreater(len(big_json), 2500)
            store.record_packet("udp", 43210, "192.168.99.10", 43210, big_json)
            recs = store.read_export_records()
            self.assertEqual(len(recs), 1)
            self.assertEqual(len(bytes.fromhex(recs[0]["raw_hex"])), len(big_json))
            self.assertEqual(len(recs[0]["original"]["areaPoints"]), 120)

    def test_crypto_key_gate_blocks_without_key_and_unlocks_live(self):
        from fastapi.testclient import TestClient
        from src.services.crypto_service import encrypt_packet_envelope

        payload = json.dumps(
            {
                "action": "TRK_DATA",
                "guid": "enc-unit-1",
                "callsign": "SECRET-ALPHA",
                "latitude": 13.8888,
                "longitude": 100.4444,
            }
        ).encode("utf-8")
        cipher_pkt = encrypt_packet_envelope(payload, "1234")

        with tempfile.TemporaryDirectory() as tmp:
            store = CaptureStore(captures_dir=Path(tmp))
            app = create_app(enable_listeners=False, store=store)
            client = TestClient(app)

            # 1) Without key -> MUST be locked and unreadable
            locked_entry = store.record_packet("udp", 43210, "127.0.0.1", 50000, cipher_pkt)
            self.assertEqual(locked_entry["format"], "encrypted_locked")
            self.assertEqual(locked_entry["crypto_status"], "encrypted_locked")
            self.assertEqual(locked_entry["parsed_tracks_count"], 0)
            self.assertEqual(store.get_active_tracks(), [])

            # 2) Wrong key -> STILL locked and unreadable
            res_wrong = client.post("/api/crypto/key", json={"key": "0000"})
            self.assertEqual(res_wrong.status_code, 200)
            st_wrong = client.get("/api/status").json()
            self.assertEqual(st_wrong["active_tracks"], [])
            self.assertEqual(st_wrong["crypto_status"]["counts"]["locked"], 1)
            self.assertEqual(st_wrong["crypto_status"]["counts"]["decrypted"], 0)

            # 3) Correct key -> Immediately unlocks buffered packet
            res_ok = client.post("/api/crypto/key", json={"key": "1234"})
            self.assertEqual(res_ok.status_code, 200)
            st_ok = client.get("/api/status").json()
            self.assertEqual(st_ok["crypto_status"]["has_key"], True)
            self.assertEqual(st_ok["crypto_status"]["counts"]["decrypted"], 1)
            self.assertEqual(st_ok["crypto_status"]["counts"]["locked"], 0)
            self.assertEqual(len(st_ok["active_tracks"]), 1)
            self.assertEqual(st_ok["active_tracks"][0]["callsign"], "SECRET-ALPHA")
            self.assertAlmostEqual(st_ok["active_tracks"][0]["latitude"], 13.8888, places=4)

            # 4) Clear key -> Immediately locks again
            res_clr = client.delete("/api/crypto/key")
            self.assertEqual(res_clr.status_code, 200)
            st_clr = client.get("/api/status").json()
            self.assertEqual(st_clr["crypto_status"]["has_key"], False)
            self.assertEqual(st_clr["active_tracks"], [])
            self.assertEqual(st_clr["crypto_status"]["counts"]["locked"], 1)

    def test_udp_relay_two_way_forwarding(self):
        from src.services.udp_relay import LanWifiUdpRelay

        rx_a = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        rx_a.bind(("127.0.0.1", 0))
        port_rx = rx_a.getsockname()[1]
        rx_a.settimeout(2.0)

        relay = LanWifiUdpRelay()
        st = relay.configure(
            enabled=True,
            peer_a_ip="127.0.0.1",
            iface_a_ip="127.0.0.1",
            peer_b_ip="127.0.0.1",
            iface_b_ip="127.0.0.1",
            port=port_rx,
        )
        self.assertTrue(st["enabled"])
        try:
            relay.maybe_relay(port_rx, "127.0.0.1", b"from_peer_a")
            data, _ = rx_a.recvfrom(1024)
            self.assertEqual(data, b"from_peer_a")
            self.assertEqual(relay.get_status()["a_to_b_pkts"], 1)

            # Unrelated IP or wrong port must NOT be relayed
            relay.maybe_relay(port_rx, "192.0.2.99", b"ignore_me")
            relay.maybe_relay(port_rx + 1, "127.0.0.1", b"ignore_port")
            self.assertEqual(relay.get_status()["a_to_b_pkts"], 1)

            # Simulate closed/stale outbound socket; relay must auto-rebuild and clear errors
            relay._sock_b.close()
            relay.maybe_relay(port_rx, "127.0.0.1", b"recovered_after_drop")
            data2, _ = rx_a.recvfrom(1024)
            self.assertEqual(data2, b"recovered_after_drop")
            self.assertEqual(relay.get_status()["a_to_b_pkts"], 2)
            self.assertIsNone(relay.get_status()["last_error"])
        finally:
            relay.close()
            rx_a.close()

    def test_wayren_rest_poller_parses_and_ingests(self):
        import struct
        from src.services.wayren_rest_poller import WayrenRestPoller, parse_wayren_rest_messages

        lat_lon_sub = b"\x09" + struct.pack("<d", 13.7563) + b"\x11" + struct.pack("<d", 100.5018)
        pos_block = bytes([0x6A, len(lat_lon_sub)]) + lat_lon_sub
        uuid_block = b"\x4a\x26\x0a\x24" + b"780f0ce0-c4a7-3b6d-a2e7-2f8194628c34"
        inner = uuid_block + pos_block
        gps_pkt = b"\x0a\x0fBlueforceDomain\x12" + bytes([len(inner)]) + inner

        channel_id = "3883177442805791130"
        sample_msgs = [
            {
                "header": {"channel": channel_id},
                "metadata": {"receive_num": "74"},
                "data": list(gps_pkt),
            },
            {
                "header": {"channel": channel_id},
                "metadata": {"receive_num": "75"},
                "data": list(gps_pkt),
            },
            {
                "header": {"channel": "9999999"},
                "metadata": {"receive_num": "76"},
                "data": list(gps_pkt),
            },
        ]

        # 1. Pure parser respects channel filter & after_receive_num cursor
        parsed = parse_wayren_rest_messages(sample_msgs, channel_id=channel_id, after_receive_num=74)
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0][0], 75)
        self.assertEqual(parsed[0][1], gps_pkt)

        # 2. Live HTTPServer stub for /api/v1/ping and /api/v1/message
        from urllib.parse import parse_qs, urlparse

        stub_state = {"msgs": list(sample_msgs[:2])}

        class WayrenStubHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path.startswith("/api/v1/ping"):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"pong")
                    return
                if self.path.startswith("/api/v1/message"):
                    qs = parse_qs(urlparse(self.path).query)
                    items = list(stub_state["msgs"])
                    if "min_receive_num" in qs:
                        min_r = int(qs["min_receive_num"][0])
                        items = [m for m in items if int(m["metadata"]["receive_num"]) >= min_r]
                    if "limit" in qs:
                        lim = int(qs["limit"][0])
                        items = items[-lim:]
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(json.dumps(items).encode("utf-8"))
                    return
                self.send_response(404)
                self.end_headers()

            def log_message(self, format, *args):
                return

        stub_server = HTTPServer(("127.0.0.1", 0), WayrenStubHandler)
        stub_port = stub_server.server_address[1]
        stub_thread = threading.Thread(target=stub_server.serve_forever, daemon=True)
        stub_thread.start()

        with tempfile.TemporaryDirectory() as tmpdir:
            store = CaptureStore(captures_dir=Path(tmpdir))
            poller = WayrenRestPoller(
                on_message=lambda host, port, payload: store.record_packet(
                    "REST",
                    port,
                    host,
                    port,
                    payload,
                )
            )
            try:
                poller.configure(enabled=False, host="127.0.0.1", port=stub_port, channels=[channel_id], interval_sec=1.0)
                first_count = poller.poll_once()
                self.assertEqual(first_count, 2)
                # Repeating poll_once with identical receive_num <= 75 must skip duplicates
                second_count = poller.poll_once()
                self.assertEqual(second_count, 0)

                status = poller.get_status()
                self.assertEqual(status["messages_pulled"], 2)
                self.assertEqual(status["last_receive_num"], 75)

                # Simulate phone app restart where Wayren resets receive_num back to 1
                stub_state["msgs"] = [
                    {
                        "header": {"channel": channel_id},
                        "metadata": {"receive_num": "1"},
                        "data": list(gps_pkt),
                    }
                ]
                third_count = poller.poll_once()
                self.assertEqual(third_count, 1)
                self.assertEqual(poller.get_status()["last_receive_num"], 1)

                summary = store.get_two_device_summary(peer_b_ip="127.0.0.1")
                self.assertGreaterEqual(summary["receiver"]["decrypted_http_pkts"], 3)
                self.assertEqual(summary["receiver"]["latest_decrypted"]["transport"], "REST")
                self.assertEqual(summary["receiver"]["latest_decrypted"]["format"], "wayren_domain")

                # 3. Verify FastAPI /api/wayren-rest/* endpoints
                stub_state["msgs"] = list(sample_msgs[:2])
                app = create_app(enable_listeners=False, store=store)
                with TestClient(app) as client:
                    cfg_resp = client.post(
                        "/api/wayren-rest/config",
                        json={"enabled": True, "host": "127.0.0.1", "port": stub_port, "channels": [channel_id], "interval_sec": 0.5},
                    )
                    self.assertEqual(cfg_resp.status_code, 200)
                    deadline = time.time() + 2.5
                    rest_st = {}
                    while time.time() < deadline:
                        rest_st = client.get("/api/wayren-rest/status").json()
                        if rest_st.get("messages_pulled", 0) >= 2:
                            break
                        time.sleep(0.05)
                    self.assertTrue(rest_st["enabled"])
                    self.assertIsNotNone(rest_st["last_ok_at"])
                    self.assertIsNone(rest_st["last_error"])
                    self.assertGreaterEqual(rest_st["messages_pulled"], 2)
                    client.post("/api/wayren-rest/config", json={"enabled": False})
            finally:
                poller.close()
                stub_server.shutdown()
                stub_server.server_close()

    def test_entity_aging_biometrics_ttl_and_new_api_endpoints(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            store = CaptureStore(captures_dir=Path(tmpdir))
            store.configure_aging(bft_aging_sec=10, track_aging_sec=10)

            # Record a BFT IU, a non-IU Track, and a Biometrics packet
            bft = json.dumps(
                {
                    "action": "BLUE_FRC",
                    "trackGuid": "aaaaaaaa-1111-2222-3333-444444444444",
                    "trackName": "RANGER-BFT",
                    "trackLatitude": 13.75,
                    "trackLongitude": 100.50,
                    "trackIU": True,
                }
            ).encode("utf-8")
            trk = json.dumps(
                {
                    "action": "TRK_DATA",
                    "trackGuid": "bbbbbbbb-1111-2222-3333-444444444444",
                    "trackName": "TGT-01",
                    "trackLatitude": 13.76,
                    "trackLongitude": 100.51,
                    "trackIU": False,
                }
            ).encode("utf-8")
            bio = json.dumps(
                {
                    "action": "BIOMETRICS",
                    "ownerGuid": "aaaaaaaa-1111-2222-3333-444444444444",
                    "sensorName": "BIO-SENSOR-1",
                    "heartRateVal": 78,
                    "bloodOxygenPercentage": 98,
                }
            ).encode("utf-8")

            store.record_packet("udp", 43210, "192.168.168.10", 50000, bft)
            store.record_packet("udp", 43210, "192.168.168.10", 50000, trk)
            store.record_packet("udp", 43210, "192.168.168.10", 50000, bio)

            now_m = time.monotonic()
            active_now = store.get_active_tracks(now_monotonic=now_m)
            self.assertEqual(len(active_now), 2)
            self.assertEqual(len(store.get_biometrics_feed(now_monotonic=now_m)), 1)

            # Advance +15s: Track expires (>10s), IU becomes LOST with Last Known Position, Biometrics still alive (<20s)
            after_15 = store.get_active_tracks(now_monotonic=now_m + 15.0)
            self.assertEqual(len(after_15), 1)
            self.assertEqual(after_15[0]["callsign"], "RANGER-BFT")
            self.assertEqual(after_15[0]["entityStatus"], "LOST")
            self.assertTrue(after_15[0]["lastKnownPosition"])
            self.assertEqual(len(store.get_biometrics_feed(now_monotonic=now_m + 15.0)), 1)

            # Advance +25s: Biometrics strictly expires after ICD 20s limit
            self.assertEqual(len(store.get_biometrics_feed(now_monotonic=now_m + 25.0)), 0)

            # BFT_RX_EXIT moves IU to EXITED
            exit_pkt = json.dumps({"action": "BFT_RX_EXIT", "trackGuid": "aaaaaaaa-1111-2222-3333-444444444444"}).encode("utf-8")
            store.record_packet("udp", 43210, "192.168.168.10", 50000, exit_pkt)
            after_exit = store.get_active_tracks(now_monotonic=now_m + 15.0)
            self.assertEqual(after_exit[0]["entityStatus"], "EXITED")

            # Verify FastAPI endpoints (/api/aging/config, /api/network/diagnostics, /api/v1/tracking/snapshot)
            app = create_app(enable_listeners=False, store=store)
            with TestClient(app) as client:
                ag = client.post("/api/aging/config", json={"bft_aging_sec": 45, "track_aging_sec": 30})
                self.assertEqual(ag.status_code, 200)
                self.assertEqual(ag.json()["bft_aging_sec"], 45)
                self.assertEqual(ag.json()["biometrics_aging_sec"], 20)

                diag = client.get("/api/network/diagnostics")
                self.assertEqual(diag.status_code, 200)
                self.assertIn("interfaces", diag.json())
                self.assertIn("subnet_overlaps", diag.json())

                snap = client.get("/api/v1/tracking/snapshot")
                self.assertEqual(snap.status_code, 200)
                self.assertIn("positions", snap.json())

                st = client.get("/api/status").json()
                for key in ("network_diagnostics", "aging_config", "biometrics_feed", "radio_status_feed", "ptt_feed", "tactical_overlays"):
                    self.assertIn(key, st)

    def test_icd_chat_vs_broadcast_file_tn_assoc_overlays_and_proto3_framing(self):
        import struct

        def _ld(fnum: int, b: bytes) -> bytes:
            return bytes([(fnum << 3) | 2, len(b)]) + b

        # 1. Verify length-prefixed (>I) Distributed FileBroadcastMessageApi w/ IPFS CID & AlertMessageApi
        base_file = _ld(1, b"FileBroadcastMessageApi") + _ld(2, b"12121212-3434-5656-7878-909090909090")
        fid = _ld(2, b"12121212-3434-5656-7878-909090909090") + _ld(3, b"map.png")
        raw_pb = _ld(1, base_file) + _ld(2, fid) + _ld(6, b"bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi")
        framed_pb = struct.pack(">I", len(raw_pb)) + raw_pb
        res_f = parse_payload(framed_pb)
        self.assertEqual(res_f.fmt, "mims_proto3")
        self.assertEqual(res_f.extra["mims_event"]["kind"], "FileBroadcast")
        self.assertTrue(str(res_f.extra["mims_event"]["cid"]).startswith("bafybei"))

        # 2. Verify Store: Chat vs Broadcast file scope (ICD REQ_6), TN_ASSOC live merge, Track Quality `tq`, and Overlay Aging
        with tempfile.TemporaryDirectory() as tmpdir:
            store = CaptureStore(captures_dir=Path(tmpdir))
            store.configure_aging(route_aging_sec=2, shape_aging_sec=10)

            chat_msg = json.dumps({
                "action": "FREE_TXT",
                "messageFromName": "Alpha",
                "messageToChatName": "AlphaTeam",
                "messageTextMessage": "Map image attached",
                "messageMediaPaths": ["aaaaaaaa-bbbb-cccc-dddd-111111111111"],
            }).encode("utf-8")
            store.record_packet("udp", 43210, "192.168.168.10", 50000, chat_msg)

            jpg_bytes = b"\xff\xd8\xff\xe0MOCKJPEG"
            chat_file = struct.pack(">II", 1003, len(jpg_bytes)) + b"aaaaaaaa-bbbb-cccc-dddd-111111111111" + jpg_bytes
            bcast_file = struct.pack(">II", 1003, len(jpg_bytes)) + b"ffffffff-0000-0000-0000-999999999999" + jpg_bytes
            store.record_packet("tcp", 43594, "192.168.168.10", 50001, chat_file)
            store.record_packet("tcp", 43594, "192.168.168.10", 50002, bcast_file)

            files = store.get_files()
            self.assertEqual(files[1]["file_scope"], "chat")
            self.assertEqual(files[1]["chat_name"], "AlphaTeam")
            self.assertEqual(files[0]["file_scope"], "broadcast")

            # Track Quality `tq` + live TN_ASSOC attachment
            trk_msg = json.dumps({
                "action": "TRK_DATA",
                "trackGuid": "cccccccc-1111-2222-3333-444444444444",
                "trackName": "HOSTILE-09",
                "trackLatitude": 13.80,
                "trackLongitude": 100.40,
                "tq": 92,
            }).encode("utf-8")
            tn_msg = json.dumps({
                "action": "TN_ASSOC",
                "source": "a7dfe64a-08ab-481b-97e3-ca1d21f3f63d",
                "track_name": "cccccccc-1111-2222-3333-444444444444",
                "assoc_tns": [{"tn_type": "Link-16", "tn_value": "00777"}],
            }).encode("utf-8")
            store.record_packet("udp", 43210, "192.168.168.10", 50003, trk_msg)
            store.record_packet("udp", 43210, "192.168.168.10", 50004, tn_msg)
            trk = store.get_active_tracks()[0]
            self.assertEqual(trk["tq"], 92)
            self.assertEqual(trk["assoc_tns"][0]["tn_value"], "00777")

            # Stateful Overlays + Delete + Aging
            area_msg = json.dumps({
                "action": "AREA_RX",
                "areaGuid": "dddddddd-1111-2222-3333-444444444444",
                "areaName": "LZ-Bravo",
                "areaPoints": [],
            }).encode("utf-8")
            route_msg = json.dumps({
                "action": "ROUTE_RX",
                "routeGuid": "eeeeeeee-1111-2222-3333-444444444444",
                "routeName": "Exfil-1",
                "routeWaypoints": [{"x": 100.5, "y": 13.7, "z": 10}],
                "routeVehicleType": 2,
            }).encode("utf-8")
            store.record_packet("udp", 43210, "192.168.168.10", 50005, area_msg)
            store.record_packet("udp", 43210, "192.168.168.10", 50006, route_msg)
            now_m = time.monotonic()
            self.assertEqual(len(store.get_tactical_overlays(now_monotonic=now_m)), 2)
            # Route expires after route_aging_sec=2s while Area (shape_aging_sec=10s) remains
            ov_5s = store.get_tactical_overlays(now_monotonic=now_m + 5.0)
            self.assertEqual(len(ov_5s), 1)
            self.assertEqual(ov_5s[0]["kind"], "Shape/Area")
            # Explicit AREA_DEL deletes immediately
            store.record_packet("udp", 43210, "192.168.168.10", 50007, json.dumps({
                "action": "AREA_DEL", "areaGuid": "dddddddd-1111-2222-3333-444444444444"
            }).encode("utf-8"))
            self.assertEqual(len(store.get_tactical_overlays(now_monotonic=now_m + 5.0)), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
