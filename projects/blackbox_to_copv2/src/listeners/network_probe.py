"""Network, serial, and Wayren/MIMS port discovery helpers for macOS/Linux."""

from __future__ import annotations

import glob
import re
import socket
import subprocess
from typing import Dict, List

_ARP_LINE_RE = re.compile(
    r"\((?P<ip>\d+\.\d+\.\d+\.\d+)\)\s+at\s+(?P<mac>[0-9a-f:]+)\s+on\s+(?P<iface>\S+)",
    re.IGNORECASE,
)


def _normalize_mac(mac: str) -> str:
    parts = [p.zfill(2).lower() for p in mac.split(":") if p]
    return ":".join(parts)


def discover_wayren_lan_peers() -> List[Dict[str, object]]:
    """Inspect OS ARP table for remote Wayren HUB Ethernet peers (excluding this host's own IPs)."""
    peers: List[Dict[str, object]] = []
    local_ip_set = {item.get("ip") for item in discover_local_ips() if item.get("ip")}
    try:
        out = subprocess.check_output(["arp", "-a"], text=True, timeout=1.5)
    except Exception:
        return peers

    for line in out.splitlines():
        m = _ARP_LINE_RE.search(line)
        if not m:
            continue
        ip = m.group("ip")
        if ip in local_ip_set or " permanent " in f" {line} ":
            continue
        mac_norm = _normalize_mac(m.group("mac"))
        iface = m.group("iface")
        if mac_norm in ("(incomplete)", "ff:ff:ff:ff:ff:ff"):
            continue
        is_wayren = mac_norm.startswith("f8:2b:e6")
        if is_wayren or ip.startswith("192.168.99."):
            hub_serial = mac_norm.replace(":", "").upper() if is_wayren else ""
            peers.append(
                {
                    "ip": ip,
                    "mac": mac_norm,
                    "iface": iface,
                    "hub_serial": hub_serial,
                    "is_wayren_hub": is_wayren,
                }
            )
    return peers


def discover_local_ips() -> List[Dict[str, str]]:
    """Return non-loopback IPv4 addresses bound to this laptop's interfaces."""
    interfaces: List[Dict[str, str]] = []
    try:
        out = subprocess.check_output(["ifconfig"], text=True, timeout=3)
        current_iface = ""
        for line in out.splitlines():
            if not line.startswith("\t") and ":" in line:
                current_iface = line.split(":", 1)[0].strip()
            elif "\tinet " in line:
                parts = line.strip().split()
                if len(parts) >= 2:
                    ip = parts[1]
                    if not ip.startswith("127."):
                        interfaces.append({"interface": current_iface, "ip": ip})
    except Exception:
        pass

    if not interfaces:
        try:
            host_ip = socket.gethostbyname(socket.gethostname())
            if host_ip and not host_ip.startswith("127."):
                interfaces.append({"interface": "default", "ip": host_ip})
        except OSError:
            pass
    return interfaces


def discover_serial_ports() -> List[str]:
    """List USB/serial device nodes visible on macOS/Linux (e.g. Wayren HUB USB/D0/D1)."""
    patterns = ["/dev/cu.usb*", "/dev/tty.usb*", "/dev/ttyUSB*", "/dev/ttyACM*"]
    found: List[str] = []
    for pattern in patterns:
        found.extend(sorted(glob.glob(pattern)))
    return found


def probe_tcp_ports(host: str, ports: List[int], timeout: float = 0.6) -> List[Dict[str, object]]:
    """Actively check whether TCP ports (e.g. Wayren Companion REST/gRPC/CoT) are open."""
    results: List[Dict[str, object]] = []
    for port in ports:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(timeout)
        try:
            code = sock.connect_ex((host, port))
            results.append({"host": host, "port": port, "open": code == 0})
        except OSError as exc:
            results.append({"host": host, "port": port, "open": False, "error": str(exc)})
        finally:
            sock.close()
    return results
