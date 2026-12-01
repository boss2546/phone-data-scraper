"""Non-blocking UDP (Unicast + Multicast) and TCP raw packet receivers."""

from __future__ import annotations

import logging
import socket
import struct
import threading
from typing import Callable, Dict, List

from src.listeners.network_probe import discover_local_ips

logger = logging.getLogger("blackbox_to_copv2.listeners")

PacketHandler = Callable[[str, int, str, int, bytes], None]


def _set_reuse(sock: socket.socket) -> None:
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    if hasattr(socket, "SO_REUSEPORT"):
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
        except OSError:
            pass


class StreamListenerManager:
    """Manages background UDP (unicast + multicast) and TCP packet listeners."""

    def __init__(
        self,
        udp_ports: List[int],
        multicast_groups: List[str],
        tcp_ports: List[int],
        on_packet: PacketHandler,
    ) -> None:
        self.udp_ports = list(udp_ports)
        self.multicast_groups = list(multicast_groups)
        self.tcp_ports = list(tcp_ports)
        self.on_packet = on_packet
        self._stop_event = threading.Event()
        self._sockets: List[socket.socket] = []
        self._udp_sockets: List[socket.socket] = []
        self._joined_ifaces: set[tuple[int, str, str]] = set()
        self._threads: List[threading.Thread] = []
        self.active_bindings: List[Dict[str, object]] = []

    def start(self) -> List[Dict[str, object]]:
        """Start all configured UDP and TCP listeners in daemon threads."""
        self._stop_event.clear()
        self.active_bindings = []
        self._udp_sockets = []
        self._joined_ifaces = set()

        for port in self.udp_ports:
            self._start_udp(port)
        for port in self.tcp_ports:
            self._start_tcp(port)

        if self._udp_sockets and self.multicast_groups:
            mcast_th = threading.Thread(target=self._multicast_refresh_loop, daemon=True)
            mcast_th.start()
            self._threads.append(mcast_th)

        return self.active_bindings

    def stop(self) -> None:
        """Close sockets and signal listener threads to stop."""
        self._stop_event.set()
        for sock in list(self._sockets):
            try:
                sock.close()
            except OSError:
                pass
        self._sockets.clear()
        for th in self._threads:
            th.join(timeout=1.0)
        self._threads.clear()

    def _start_udp(self, port: int) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
        _set_reuse(sock)
        try:
            sock.bind(("0.0.0.0", port))
        except OSError as exc:
            logger.warning("Cannot bind UDP port %s: %s", port, exc)
            sock.close()
            self.active_bindings.append({"protocol": "UDP", "port": port, "status": f"error: {exc}"})
            return

        joined_groups: List[str] = []
        iface_ips = [item["ip"] for item in discover_local_ips() if item.get("ip")]
        for group in self.multicast_groups:
            joined_any = False
            # Join explicitly on every local IPv4 interface so macOS receives on both Wi-Fi & USB LAN.
            for if_ip in iface_ips:
                try:
                    mreq = socket.inet_aton(group) + socket.inet_aton(if_ip)
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
                    self._joined_ifaces.add((id(sock), group, if_ip))
                    joined_any = True
                except OSError as exc:
                    logger.debug("Multicast join failed (%s on %s iface %s): %s", group, port, if_ip, exc)
            if not joined_any:
                try:
                    mreq = struct.pack("4sl", socket.inet_aton(group), socket.INADDR_ANY)
                    sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
                    joined_any = True
                except OSError as exc:
                    logger.debug("Multicast join failed (%s on %s): %s", group, port, exc)
            if joined_any:
                joined_groups.append(group)

        sock.settimeout(0.5)
        self._sockets.append(sock)
        self._udp_sockets.append(sock)
        bound_port = sock.getsockname()[1]
        self.active_bindings.append(
            {"protocol": "UDP", "port": bound_port, "multicast_groups": joined_groups, "status": "listening"}
        )

        th = threading.Thread(target=self._udp_loop, args=(sock, bound_port), daemon=True)
        th.start()
        self._threads.append(th)

    def _multicast_refresh_loop(self) -> None:
        """Periodically join multicast groups on newly attached or re-plugged USB/LAN interfaces."""
        while not self._stop_event.wait(3.0):
            try:
                iface_ips = {item["ip"] for item in discover_local_ips() if item.get("ip")}
                # Drop departed IPs so re-plugging the same adapter (e.g. 192.168.99.1) re-joins IGMP cleanly.
                self._joined_ifaces = {k for k in self._joined_ifaces if k[2] in iface_ips}
                for sock in list(self._udp_sockets):
                    for group in self.multicast_groups:
                        for if_ip in iface_ips:
                            key = (id(sock), group, if_ip)
                            if key in self._joined_ifaces:
                                continue
                            try:
                                mreq = socket.inet_aton(group) + socket.inet_aton(if_ip)
                                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, mreq)
                                self._joined_ifaces.add(key)
                                logger.info("Joined multicast %s on new interface %s", group, if_ip)
                            except OSError:
                                pass
            except Exception as exc:
                logger.warning("Multicast refresh error: %s", exc)

    def _udp_loop(self, sock: socket.socket, listen_port: int) -> None:
        while not self._stop_event.is_set():
            try:
                data, addr = sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                break
            if data:
                try:
                    self.on_packet("udp", listen_port, addr[0], addr[1], data)
                except Exception as exc:
                    logger.exception("Error handling UDP packet on port %s: %s", listen_port, exc)

    def _start_tcp(self, port: int) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        _set_reuse(sock)
        try:
            sock.bind(("0.0.0.0", port))
            sock.listen(16)
        except OSError as exc:
            logger.warning("Cannot bind TCP port %s: %s", port, exc)
            sock.close()
            self.active_bindings.append({"protocol": "TCP", "port": port, "status": f"error: {exc}"})
            return

        sock.settimeout(0.5)
        self._sockets.append(sock)
        bound_port = sock.getsockname()[1]
        self.active_bindings.append({"protocol": "TCP", "port": bound_port, "status": "listening"})

        th = threading.Thread(target=self._tcp_accept_loop, args=(sock, bound_port), daemon=True)
        th.start()
        self._threads.append(th)

    def _tcp_accept_loop(self, server_sock: socket.socket, listen_port: int) -> None:
        while not self._stop_event.is_set():
            try:
                conn, addr = server_sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            self._sockets.append(conn)
            client_th = threading.Thread(
                target=self._tcp_client_loop,
                args=(conn, listen_port, addr[0], addr[1]),
                daemon=True,
            )
            client_th.start()
            self._threads.append(client_th)

    def _tcp_client_loop(self, conn: socket.socket, listen_port: int, remote_ip: str, remote_port: int) -> None:
        conn.settimeout(0.5)
        buf = bytearray()
        is_binary_file_port = listen_port in (43594, 14001)
        try:
            while not self._stop_event.is_set():
                try:
                    chunk = conn.recv(65536)
                except socket.timeout:
                    if buf and not is_binary_file_port:
                        self._emit_packet("tcp", listen_port, remote_ip, remote_port, bytes(buf))
                        buf.clear()
                    continue
                if not chunk:
                    break
                buf.extend(chunk)
                # Keep binary file transfers (e.g. MIMS TCP:43594) whole until EOF; flush text/XML promptly.
                if not is_binary_file_port and (b"\n" in buf or b"</event>" in buf):
                    self._emit_packet("tcp", listen_port, remote_ip, remote_port, bytes(buf))
                    buf.clear()
        except OSError:
            pass
        finally:
            if buf:
                self._emit_packet("tcp", listen_port, remote_ip, remote_port, bytes(buf))
            try:
                conn.close()
            except OSError:
                pass

    def _emit_packet(self, transport: str, listen_port: int, remote_ip: str, remote_port: int, data: bytes) -> None:
        try:
            self.on_packet(transport, listen_port, remote_ip, remote_port, data)
        except Exception as exc:
            logger.exception("Error handling %s packet on port %s: %s", transport.upper(), listen_port, exc)
