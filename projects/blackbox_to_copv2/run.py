#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Blackbox (Wayren HUB / MIMS Ranger) -> COPv2 Bridge CLI & Server."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))

from config.settings import (
    SERVER_HOST,
    SERVER_PORT,
    TCP_PORTS,
    UDP_MULTICAST_GROUPS,
    UDP_PORTS,
)
from src.listeners.network_probe import discover_local_ips, discover_serial_ports, probe_tcp_ports


def cmd_probe(host: str | None = None) -> None:
    print("=" * 72)
    print("[PROBE] MacBook Network & Device Probe (Blackbox -> COPv2)")
    print("=" * 72)
    ips = discover_local_ips()
    print("[NET] Local LAN IPs on this MacBook:")
    for item in ips:
        print(f"   * {item['interface']:<10} -> {item['ip']}")
    if not ips:
        print("   * (no non-loopback IPv4 found)")

    serials = discover_serial_ports()
    print(f"\n[USB] Serial Ports: {', '.join(serials) if serials else 'none detected'}")

    print("\n[PORTS] Default Receiver Ports:")
    print(f"   * UDP Ports       : {UDP_PORTS} (Multicast: {UDP_MULTICAST_GROUPS})")
    print(f"   * TCP Ports       : {TCP_PORTS}")
    print(f"   * HTTP / SSE Port : {SERVER_PORT} (/api/v1/tracking/events & /api/blackbox/ingest)")

    if host:
        ports = [80, 443, 5000, 8000, 8080, 8087, 8088, 8089, 9000, 14000, 14555, 50051]
        print(f"\n[SCAN] Probing TCP ports on {host} ...")
        for res in probe_tcp_ports(host, ports):
            if res["open"]:
                print(f"   [OPEN] {host}:{res['port']}")
    print("=" * 72)


def cmd_server(host: str = SERVER_HOST, port: int = SERVER_PORT) -> None:
    import uvicorn
    from src.api import create_app

    cmd_probe()
    print(f"[SERVER] Starting Blackbox -> COPv2 Bridge at http://localhost:{port}/")
    print(f"[SSE]    COPv2 SSE Stream : http://localhost:{port}/api/v1/tracking/events")
    print(f"[INGEST] Raw HTTP Ingest  : http://localhost:{port}/api/blackbox/ingest")
    app = create_app(enable_listeners=True)
    uvicorn.run(app, host=host, port=port, log_level="info")


def cmd_simulate(fmt: str = "cot_xml", port: int = 6969) -> None:
    from src.services.simulator import build_sample_cot_xml, build_sample_nmea, send_test_udp_packet

    payload = build_sample_nmea() if fmt == "nmea" else build_sample_cot_xml()
    sent = send_test_udp_packet(payload, host="127.0.0.1", port=port)
    print(f"[SIM] Sent {sent} bytes ({fmt}) -> 127.0.0.1:{port}")


def cmd_watch(hide_sync: bool = False) -> None:
    """Zero-dependency live CLI listener & decoder (runs continuously until Ctrl+C)."""
    import json
    import threading
    import time
    from datetime import datetime
    from src.listeners.stream_listeners import StreamListenerManager
    from src.parsers.packet_parser import WayrenFragmentAssembler, parse_payload

    cmd_probe()
    assembler = WayrenFragmentAssembler()
    lock = threading.Lock()
    state = {"seq": 0, "tracks": 0, "syncs": 0}

    def on_packet(transport: str, listen_port: int, remote_ip: str, remote_port: int, data: bytes) -> None:
        with lock:
            state["seq"] += 1
            seq = state["seq"]
            now_str = datetime.now().strftime("%H:%M:%S")
            parsed = parse_payload(data, source_hint=remote_ip, wayren_assembler=assembler)

            if parsed.fmt == "wayren_sync_ctrl":
                state["syncs"] += 1
                if not hide_sync:
                    print(
                        f"[{now_str}] #{seq:04d} | {transport.upper()}:{listen_port} <- {remote_ip}:{remote_port} "
                        f"({len(data)}B) | [HEARTBEAT] Wayren Sync Beacon (total_sync={state['syncs']})",
                        flush=True,
                    )
                return

            if parsed.tracks:
                state["tracks"] += len(parsed.tracks)

            preview = (parsed.text_preview or "").replace("\u00b0", " deg")
            print("-" * 76, flush=True)
            print(
                f"[{now_str}] #{seq:04d} | {transport.upper()}:{listen_port} <- {remote_ip}:{remote_port} "
                f"({len(data)}B) | FORMAT={parsed.fmt}",
                flush=True,
            )
            print(f"  SUMMARY : {preview}", flush=True)

            for trk in parsed.tracks:
                print(
                    f"  UNIT    : callsign={trk.callsign} | GPS=({trk.latitude:.6f}, {trk.longitude:.6f}) "
                    f"| alt={trk.altitude_m}m | spd={trk.speed_kph} | hdg={trk.heading_deg} | acc={trk.accuracy_m}m",
                    flush=True,
                )

            extra = parsed.extra if isinstance(parsed.extra, dict) else {}
            if extra.get("mims_event"):
                print(f"  EVENT   : {json.dumps(extra['mims_event'], ensure_ascii=False)}", flush=True)
            if extra.get("file_transfer"):
                ft = {k: v for k, v in extra["file_transfer"].items() if k != "data_bytes"}
                print(f"  FILE    : {json.dumps(ft, ensure_ascii=False)}", flush=True)
            if extra.get("original") is not None:
                print(f"  DATA    : {json.dumps(extra['original'], ensure_ascii=False)}", flush=True)

    mgr = StreamListenerManager(
        udp_ports=list(UDP_PORTS),
        multicast_groups=list(UDP_MULTICAST_GROUPS),
        tcp_ports=list(TCP_PORTS),
        on_packet=on_packet,
    )
    bindings = mgr.start()
    print("[WATCH] Live Blackbox/MIMS Decoder started (Pure Python, no extra dependencies)")
    for b in bindings:
        print(f"   * {b['protocol']}:{b['port']} -> {b['status']} {b.get('multicast_groups', '')}")
    print("[WATCH] Waiting for live packets ... Press Ctrl+C to stop.\n", flush=True)

    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print(
            f"\n[STOP] Stopped by user. Total packets={state['seq']}, "
            f"Decoded tracks={state['tracks']}, Sync beacons={state['syncs']}"
        )
    finally:
        mgr.stop()


def interactive_menu() -> None:
    while True:
        print("\n" + "=" * 72)
        print("[MENU] Blackbox (Wayren HUB / MIMS Ranger) -> COPv2 Bridge")
        print("=" * 72)
        print("  [1] เปิด Bridge Server + Live Web Inspector (Port 8097 + UDP/TCP)")
        print("  [2] สแกน IP / USB Serial / พอร์ตบนเครื่องนี้")
        print("  [3] ยิงแพ็กเก็ตทดสอบ CoT XML เข้า UDP:6969")
        print("  [4] ดักฟังและแสดงข้อมูลสดบน Terminal แบบต่อเนื่อง (--watch)")
        print("  [0] ออกจากโปรแกรม")
        choice = input("เลือกเมนู (0-4): ").strip()
        if choice == "0":
            break
        if choice == "1":
            cmd_server()
        elif choice == "2":
            target = input("ใส่ IP เครื่อง Wayren/MIMS ที่จะสแกน (หรือ Enter ข้าม): ").strip() or None
            cmd_probe(target)
        elif choice == "3":
            cmd_simulate()
        elif choice == "4":
            cmd_watch()


def main() -> None:
    parser = argparse.ArgumentParser(description="Blackbox -> COPv2 Bridge CLI")
    parser.add_argument("--server", action="store_true", help="Start FastAPI + UDP/TCP Bridge Server")
    parser.add_argument("--watch", action="store_true", help="Stream decoded Blackbox/MIMS packets live in terminal")
    parser.add_argument("--hide-sync", action="store_true", help="Hide periodic Wayren sync beacons in --watch mode")
    parser.add_argument("--host", default=SERVER_HOST)
    parser.add_argument("--port", type=int, default=SERVER_PORT)
    parser.add_argument("--probe", nargs="?", const="", help="Inspect local IPs/serials (optional LAN target IP)")
    parser.add_argument("--simulate", choices=["cot_xml", "nmea"], help="Send a test UDP packet to local listener")
    parser.add_argument("--udp-port", type=int, default=6969)
    args = parser.parse_args()

    if args.server:
        cmd_server(host=args.host, port=args.port)
    elif args.watch:
        cmd_watch(hide_sync=args.hide_sync)
    elif args.probe is not None:
        cmd_probe(args.probe or None)
    elif args.simulate:
        cmd_simulate(fmt=args.simulate, port=args.udp_port)
    else:
        interactive_menu()


if __name__ == "__main__":
    main()
