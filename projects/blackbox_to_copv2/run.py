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
from src.services.simulator import build_sample_cot_xml, build_sample_nmea, send_test_udp_packet


def cmd_probe(host: str | None = None) -> None:
    print("=" * 72)
    print("🔍 MacBook Network & Device Probe (Blackbox -> COPv2)")
    print("=" * 72)
    ips = discover_local_ips()
    print("📡 Local LAN IPs on this MacBook:")
    for item in ips:
        print(f"   • {item['interface']:<10} -> {item['ip']}")
    if not ips:
        print("   • (no non-loopback IPv4 found)")

    serials = discover_serial_ports()
    print(f"\n🔌 USB / Serial Ports: {', '.join(serials) if serials else 'none detected'}")

    print("\n🎧 Default Receiver Ports:")
    print(f"   • UDP Ports       : {UDP_PORTS} (Multicast: {UDP_MULTICAST_GROUPS})")
    print(f"   • TCP Ports       : {TCP_PORTS}")
    print(f"   • HTTP / SSE Port : {SERVER_PORT} (/api/v1/tracking/events & /api/blackbox/ingest)")

    if host:
        ports = [80, 443, 5000, 8000, 8080, 8087, 8088, 8089, 9000, 14000, 14555, 50051]
        print(f"\n🔎 Probing TCP ports on {host} ...")
        for res in probe_tcp_ports(host, ports):
            if res["open"]:
                print(f"   ✅ OPEN: {host}:{res['port']}")
    print("=" * 72)


def cmd_server(host: str = SERVER_HOST, port: int = SERVER_PORT) -> None:
    import uvicorn
    from src.api import create_app

    cmd_probe()
    print(f"🚀 Starting Blackbox -> COPv2 Bridge at http://localhost:{port}/")
    print(f"📡 COPv2 SSE Stream : http://localhost:{port}/api/v1/tracking/events")
    print(f"📥 Raw HTTP Ingest  : http://localhost:{port}/api/blackbox/ingest")
    app = create_app(enable_listeners=True)
    uvicorn.run(app, host=host, port=port, log_level="info")


def cmd_simulate(fmt: str = "cot_xml", port: int = 6969) -> None:
    payload = build_sample_nmea() if fmt == "nmea" else build_sample_cot_xml()
    sent = send_test_udp_packet(payload, host="127.0.0.1", port=port)
    print(f"📤 Sent {sent} bytes ({fmt}) -> 127.0.0.1:{port}")


def interactive_menu() -> None:
    while True:
        print("\n" + "=" * 72)
        print("📡 Blackbox (Wayren HUB / MIMS Ranger) -> COPv2 Bridge")
        print("=" * 72)
        print("  [1] 🚀 เปิด Bridge Server + Live Web Inspector (Port 8097 + UDP/TCP)")
        print("  [2] 🔍 สแกน IP / USB Serial / พอร์ตบนเครื่องนี้")
        print("  [3] 🧪 ยิงแพ็กเก็ตทดสอบ CoT XML เข้า UDP:6969")
        print("  [0] ออกจากโปรแกรม")
        choice = input("👉 เลือกเมนู (0-3): ").strip()
        if choice == "0":
            break
        if choice == "1":
            cmd_server()
        elif choice == "2":
            target = input("🔎 ใส่ IP เครื่อง Wayren/MIMS ที่จะสแกน (หรือ Enter ข้าม): ").strip() or None
            cmd_probe(target)
        elif choice == "3":
            cmd_simulate()


def main() -> None:
    parser = argparse.ArgumentParser(description="Blackbox -> COPv2 Bridge CLI")
    parser.add_argument("--server", action="store_true", help="Start FastAPI + UDP/TCP Bridge Server")
    parser.add_argument("--host", default=SERVER_HOST)
    parser.add_argument("--port", type=int, default=SERVER_PORT)
    parser.add_argument("--probe", nargs="?", const="", help="Inspect MacBook IPs/serials (optional LAN target IP)")
    parser.add_argument("--simulate", choices=["cot_xml", "nmea"], help="Send a test UDP packet to local listener")
    parser.add_argument("--udp-port", type=int, default=6969)
    args = parser.parse_args()

    if args.server:
        cmd_server(host=args.host, port=args.port)
    elif args.probe is not None:
        cmd_probe(args.probe or None)
    elif args.simulate:
        cmd_simulate(fmt=args.simulate, port=args.udp_port)
    else:
        interactive_menu()


if __name__ == "__main__":
    main()
