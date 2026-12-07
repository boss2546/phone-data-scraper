"""Network, serial, and Wayren/MIMS port discovery helpers for macOS/Linux."""

from __future__ import annotations

import glob
import ipaddress
import re
import socket
import subprocess
from typing import Any, Dict, List

_ARP_LINE_RE = re.compile(
    r"\((?P<ip>\d+\.\d+\.\d+\.\d+)\)\s+at\s+(?P<mac>[0-9a-f:]+)\s+on\s+(?P<iface>\S+)",
    re.IGNORECASE,
)
_IP_NEIGH_RE = re.compile(
    r"^(?P<ip>\d+\.\d+\.\d+\.\d+)\s+dev\s+(?P<iface>\S+)\s+lladdr\s+(?P<mac>[0-9a-f:]+)",
    re.IGNORECASE,
)
_IP_ADDR_RE = re.compile(
    r"^\d+:\s+(?P<iface>[^\s:@]+)(?:@\S+)?\s+inet\s+(?P<cidr>\d+\.\d+\.\d+\.\d+/\d+)",
)


def _normalize_mac(mac: str) -> str:
    parts = [p.zfill(2).lower() for p in mac.split(":") if p]
    return ":".join(parts)


def _parse_netmask(token: str) -> str:
    raw = (token or "").strip()
    if raw.startswith("0x") and len(raw) == 10:
        try:
            return str(ipaddress.IPv4Address(int(raw, 16)))
        except ValueError:
            return "255.255.255.0"
    try:
        return str(ipaddress.IPv4Address(raw))
    except ValueError:
        return "255.255.255.0"


def discover_wayren_lan_peers() -> List[Dict[str, object]]:
    """Inspect OS ARP/neighbor table for remote Wayren HUB Ethernet peers (macOS & Linux)."""
    peers: List[Dict[str, object]] = []
    seen: set[tuple[str, str]] = set()
    local_ip_set = {item.get("ip") for item in discover_local_ips() if item.get("ip")}

    def _add_peer(ip: str, mac_raw: str, iface: str) -> None:
        if ip in local_ip_set:
            return
        mac_norm = _normalize_mac(mac_raw)
        if mac_norm in ("", "(incomplete)", "ff:ff:ff:ff:ff:ff"):
            return
        if (ip, iface) in seen:
            return
        is_wayren = mac_norm.startswith("f8:2b:e6")
        if is_wayren or ip.startswith(("192.168.99.", "192.168.168.", "192.168.200.")):
            seen.add((ip, iface))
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

    try:
        out_neigh = subprocess.check_output(["ip", "-4", "neigh", "show"], text=True, stderr=subprocess.DEVNULL, timeout=1.5)
        for line in out_neigh.splitlines():
            m = _IP_NEIGH_RE.search(line.strip())
            if m and " PERMANENT" not in line.upper():
                _add_peer(m.group("ip"), m.group("mac"), m.group("iface"))
    except Exception:
        pass

    try:
        out = subprocess.check_output(["arp", "-a"], text=True, stderr=subprocess.DEVNULL, timeout=1.5)
        for line in out.splitlines():
            m = _ARP_LINE_RE.search(line)
            if m and " permanent " not in f" {line} ":
                _add_peer(m.group("ip"), m.group("mac"), m.group("iface"))
    except Exception:
        pass

    return peers


def discover_local_ips() -> List[Dict[str, str]]:
    """Return non-loopback IPv4 addresses bound to this host's interfaces (Linux & macOS)."""
    interfaces: List[Dict[str, str]] = []
    seen_ips: set[tuple[str, str]] = set()

    # 1. Linux iproute2 (`ip -4 -o addr show`)
    try:
        out_ip = subprocess.check_output(["ip", "-4", "-o", "addr", "show"], text=True, stderr=subprocess.DEVNULL, timeout=2.0)
        for line in out_ip.splitlines():
            m = _IP_ADDR_RE.search(line.strip())
            if not m:
                continue
            iface = m.group("iface")
            cidr = m.group("cidr")
            try:
                ip_iface = ipaddress.IPv4Interface(cidr)
            except ValueError:
                continue
            ip_str = str(ip_iface.ip)
            if ip_str.startswith("127.") or (iface, ip_str) in seen_ips:
                continue
            seen_ips.add((iface, ip_str))
            interfaces.append(
                {
                    "interface": iface,
                    "ip": ip_str,
                    "netmask": str(ip_iface.netmask),
                    "subnet": str(ip_iface.network),
                }
            )
    except Exception:
        pass

    # 2. macOS / BSD / net-tools `ifconfig`
    if not interfaces:
        try:
            out = subprocess.check_output(["ifconfig"], text=True, stderr=subprocess.DEVNULL, timeout=3)
            current_iface = ""
            for line in out.splitlines():
                if line and not line[0].isspace() and ":" in line:
                    current_iface = line.split(":", 1)[0].strip()
                elif line.lstrip().startswith("inet "):
                    parts = line.strip().split()
                    if len(parts) >= 2:
                        ip = parts[1].replace("addr:", "")
                        if not ip.startswith("127.") and (current_iface, ip) not in seen_ips:
                            mask = "255.255.255.0"
                            if "netmask" in parts:
                                idx = parts.index("netmask")
                                if idx + 1 < len(parts):
                                    mask = _parse_netmask(parts[idx + 1])
                            try:
                                net = str(ipaddress.IPv4Network((ip, mask), strict=False))
                            except ValueError:
                                net = ""
                            seen_ips.add((current_iface, ip))
                            interfaces.append(
                                {
                                    "interface": current_iface,
                                    "ip": ip,
                                    "netmask": mask,
                                    "subnet": net,
                                }
                            )
        except Exception:
            pass

    if not interfaces:
        try:
            host_ip = socket.gethostbyname(socket.gethostname())
            if host_ip and not host_ip.startswith("127."):
                interfaces.append({"interface": "default", "ip": host_ip, "netmask": "255.255.255.0", "subnet": ""})
        except OSError:
            pass
    return interfaces


def discover_network_diagnostics() -> Dict[str, Any]:
    """Detect active NICs, overlapping subnets (e.g. Wi-Fi + USB LAN collision), and default route."""
    interfaces = discover_local_ips()
    overlaps: List[Dict[str, str]] = []
    by_subnet: Dict[str, List[Dict[str, str]]] = {}
    for item in interfaces:
        sub = item.get("subnet") or ""
        if sub:
            by_subnet.setdefault(sub, []).append(item)
    for sub, members in by_subnet.items():
        if len(members) > 1:
            desc = ", ".join(f"{m['interface']} ({m['ip']})" for m in members)
            overlaps.append(
                {
                    "subnet": sub,
                    "interfaces": ", ".join(m["interface"] for m in members),
                    "warning": f"Subnet overlap on {sub}: {desc} - OS may route Wayren UDP/TCP via the higher-priority interface.",
                }
            )

    default_route: Dict[str, str] = {}
    try:
        out_r = subprocess.check_output(["ip", "-4", "route", "show", "default"], text=True, stderr=subprocess.DEVNULL, timeout=1.5)
        for line in out_r.splitlines():
            parts = line.split()
            if "via" in parts:
                idx = parts.index("via")
                if idx + 1 < len(parts):
                    default_route["gateway"] = parts[idx + 1]
            if "dev" in parts:
                idx = parts.index("dev")
                if idx + 1 < len(parts):
                    default_route["interface"] = parts[idx + 1]
            if default_route:
                break
    except Exception:
        pass

    if not default_route:
        try:
            out = subprocess.check_output(["route", "-n", "get", "default"], text=True, stderr=subprocess.DEVNULL, timeout=1.5)
            for line in out.splitlines():
                line_s = line.strip()
                if line_s.startswith("gateway:"):
                    default_route["gateway"] = line_s.split(":", 1)[1].strip()
                elif line_s.startswith("interface:"):
                    default_route["interface"] = line_s.split(":", 1)[1].strip()
        except Exception:
            pass

    return {
        "interfaces": interfaces,
        "subnet_overlaps": overlaps,
        "default_route": default_route,
        "wayren_peers": discover_wayren_lan_peers(),
    }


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
