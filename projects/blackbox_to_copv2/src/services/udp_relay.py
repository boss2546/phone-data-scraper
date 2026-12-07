"""Two-way UDP relay bridging Blackbox LAN (en6) and Wi-Fi peer (en0) on port 14000."""

from __future__ import annotations

import logging
import socket
import threading
import time
from typing import Any, Dict, Optional

logger = logging.getLogger("blackbox_to_copv2.udp_relay")


class LanWifiUdpRelay:
    """Forwards UDP datagrams bidirectionally between Peer A (LAN) and Peer B (Wi-Fi)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.enabled: bool = False
        self.port: int = 14000
        self.peer_a_ip: str = "192.168.99.10"
        self.iface_a_ip: str = "192.168.99.1"
        self.peer_b_ip: str = "172.20.10.3"
        self.iface_b_ip: str = "172.20.10.4"
        self.mcast_group: str = "225.10.67.39"
        self.send_multicast: bool = False
        self._sock_a: Optional[socket.socket] = None
        self._sock_b: Optional[socket.socket] = None
        self._a_to_b_pkts: int = 0
        self._b_to_a_pkts: int = 0
        self._a_to_b_bytes: int = 0
        self._b_to_a_bytes: int = 0
        self._last_relay_at: Optional[float] = None
        self._last_error: Optional[str] = None

    def _close_sockets_locked(self) -> None:
        for attr in ("_sock_a", "_sock_b"):
            sock = getattr(self, attr)
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
                setattr(self, attr, None)

    def _make_out_socket(self, iface_ip: str) -> socket.socket:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        if iface_ip:
            sock.bind((iface_ip, 0))
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(iface_ip))
            except OSError:
                pass
        try:
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_LOOP, 0)
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 5)
        except OSError:
            pass
        return sock

    def configure(
        self,
        *,
        enabled: Optional[bool] = None,
        peer_a_ip: Optional[str] = None,
        iface_a_ip: Optional[str] = None,
        peer_b_ip: Optional[str] = None,
        iface_b_ip: Optional[str] = None,
        port: Optional[int] = None,
        mcast_group: Optional[str] = None,
        send_multicast: Optional[bool] = None,
    ) -> Dict[str, Any]:
        """Update relay settings and rebuild outbound sockets safely."""
        with self._lock:
            if peer_a_ip is not None and peer_a_ip.strip():
                self.peer_a_ip = peer_a_ip.strip()
            if iface_a_ip is not None:
                self.iface_a_ip = iface_a_ip.strip()
            if peer_b_ip is not None and peer_b_ip.strip():
                self.peer_b_ip = peer_b_ip.strip()
            if iface_b_ip is not None:
                self.iface_b_ip = iface_b_ip.strip()
            if port is not None and 1 <= int(port) <= 65535:
                self.port = int(port)
            if mcast_group is not None:
                self.mcast_group = mcast_group.strip()
            if send_multicast is not None:
                self.send_multicast = bool(send_multicast)
            if enabled is not None:
                self.enabled = bool(enabled)

            self._close_sockets_locked()
            self._last_error = None
            if self.enabled:
                try:
                    self._sock_a = self._make_out_socket(self.iface_a_ip)
                    self._sock_b = self._make_out_socket(self.iface_b_ip)
                except OSError as exc:
                    self._last_error = str(exc)
                    logger.warning("Relay socket setup failed: %s", exc)
                    self._close_sockets_locked()
                    self.enabled = False
            return self.get_status_locked()

    def _send_via_locked(self, sock: socket.socket, targets: list[tuple[str, int]], raw_bytes: bytes, direction: str) -> None:
        for addr in targets:
            sock.sendto(raw_bytes, addr)
        self._last_relay_at = time.time()
        self._last_error = None
        if direction == "a_to_b":
            self._a_to_b_pkts += 1
            self._a_to_b_bytes += len(raw_bytes)
        else:
            self._b_to_a_pkts += 1
            self._b_to_a_bytes += len(raw_bytes)

    def maybe_relay(self, listen_port: int, remote_ip: str, raw_bytes: bytes) -> None:
        """Forward UDP packet between configured Peer A and Peer B without loopback."""
        if not raw_bytes:
            return
        with self._lock:
            if not self.enabled or listen_port != self.port:
                return
            if remote_ip == self.peer_a_ip and self._sock_b is not None:
                sock, dst_ip, direction = self._sock_b, self.peer_b_ip, "a_to_b"
            elif remote_ip == self.peer_b_ip and self._sock_a is not None:
                sock, dst_ip, direction = self._sock_a, self.peer_a_ip, "b_to_a"
            else:
                return

            targets = [(dst_ip, self.port)]
            if self.send_multicast and self.mcast_group:
                targets.append((self.mcast_group, self.port))

            try:
                self._send_via_locked(sock, targets, raw_bytes, direction)
            except OSError as exc:
                # Interface IP may have just recovered after a cable/Wi-Fi reset; rebuild outbound socket once
                iface_ip = self.iface_b_ip if direction == "a_to_b" else self.iface_a_ip
                try:
                    fresh = self._make_out_socket(iface_ip)
                except OSError as mk_exc:
                    self._last_error = str(mk_exc or exc)
                    return
                try:
                    sock.close()
                except OSError:
                    pass
                if direction == "a_to_b":
                    self._sock_b = fresh
                else:
                    self._sock_a = fresh
                try:
                    self._send_via_locked(fresh, targets, raw_bytes, direction)
                except OSError as retry_exc:
                    self._last_error = str(retry_exc)

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return self.get_status_locked()

    def get_status_locked(self) -> Dict[str, Any]:
        return {
            "enabled": self.enabled,
            "port": self.port,
            "peer_a_ip": self.peer_a_ip,
            "iface_a_ip": self.iface_a_ip,
            "peer_b_ip": self.peer_b_ip,
            "iface_b_ip": self.iface_b_ip,
            "mcast_group": self.mcast_group,
            "send_multicast": self.send_multicast,
            "a_to_b_pkts": self._a_to_b_pkts,
            "b_to_a_pkts": self._b_to_a_pkts,
            "a_to_b_bytes": self._a_to_b_bytes,
            "b_to_a_bytes": self._b_to_a_bytes,
            "last_relay_at": self._last_relay_at,
            "last_error": self._last_error,
        }

    def close(self) -> None:
        with self._lock:
            self._close_sockets_locked()
            self.enabled = False
