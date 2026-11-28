"""Network, serial, and Wayren/MIMS port discovery helpers for macOS/Linux."""

from __future__ import annotations

import glob
import socket
import subprocess
from typing import Dict, List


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
