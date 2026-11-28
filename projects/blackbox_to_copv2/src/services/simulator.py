"""Explicit manual test-packet builders and UDP sender (for pre-hardware pipe verification)."""

from __future__ import annotations

import socket
from datetime import datetime, timedelta, timezone


def build_sample_cot_xml(
    uid: str = "WAYREN-HUB-OGGBLAFBOHIDIKDJ",
    callsign: str = "RANGER-ALPHA-01",
    lat: float = 13.7563,
    lon: float = 100.5018,
    alt_m: float = 18.5,
    speed_mps: float = 4.2,
    course: float = 95.0,
) -> bytes:
    """Build a valid Cursor-on-Target (CoT 2.0) XML payload matching MIMS Ranger output."""
    now = datetime.now(timezone.utc)
    stale = now + timedelta(minutes=2)
    t_str = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    s_str = stale.strftime("%Y-%m-%dT%H:%M:%SZ")
    xml = (
        f'<event version="2.0" uid="{uid}" type="a-f-G-U-C" how="m-g" '
        f'time="{t_str}" start="{t_str}" stale="{s_str}">'
        f'<point lat="{lat:.6f}" lon="{lon:.6f}" hae="{alt_m:.1f}" ce="5.0" le="10.0"/>'
        f'<detail><contact callsign="{callsign}"/>'
        f'<track course="{course:.1f}" speed="{speed_mps:.2f}"/>'
        f'<remarks>MIMS Ranger / Wayren HUB Test CoT</remarks></detail>'
        f"</event>"
    )
    return xml.encode("utf-8")


def build_sample_nmea() -> bytes:
    """Build a valid NMEA-0183 $GPRMC sentence (Bangkok area) with XOR checksum."""
    body = "GPRMC,063000.00,A,1345.3780,N,10030.1080,E,012.5,090.0,261126,,,A"
    cksum = 0
    for ch in body:
        cksum ^= ord(ch)
    return f"${body}*{cksum:02X}\r\n".encode("ascii")


def send_test_udp_packet(payload: bytes, host: str = "127.0.0.1", port: int = 6969) -> int:
    """Send a real UDP datagram to the local Blackbox listener."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        return sock.sendto(payload, (host, port))
    finally:
        sock.close()
