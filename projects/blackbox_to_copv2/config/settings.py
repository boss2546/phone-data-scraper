import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
CAPTURES_DIR = DATA_DIR / "captures"
EXPORTS_DIR = DATA_DIR / "exports"
WEB_DIR = BASE_DIR / "web"

CAPTURES_DIR.mkdir(parents=True, exist_ok=True)
EXPORTS_DIR.mkdir(parents=True, exist_ok=True)

def _parse_int_list(env_name: str, default: str) -> list[int]:
    raw = os.getenv(env_name, default)
    ports = []
    for part in raw.split(","):
        part = part.strip()
        if part.isdigit():
            ports.append(int(part))
    return ports

def _parse_str_list(env_name: str, default: str) -> list[str]:
    raw = os.getenv(env_name, default)
    return [item.strip() for item in raw.split(",") if item.strip()]

# FastAPI + SSE Server (port 8097 by default, avoids 8003/8096/5085)
SERVER_HOST = os.getenv("BLACKBOX_SERVER_HOST", "0.0.0.0")
SERVER_PORT = int(os.getenv("BLACKBOX_SERVER_PORT", "8097"))

# Blackbox / Wayren / MIMS Ranger Receiver Ports
# 43211 = MIMS Ranger v2.11.0 real CoT-Multicast port (observed on SM-G766B Settings)
# 43210 = MIMS Ranger OPMAN default Multicast port
# 14000 = Wayren Companion UDP Network Group default (from Wayren HUB manual)
# 6969  = Standard CoT / ATAK SA Multicast UDP port
UDP_PORTS = _parse_int_list("BLACKBOX_UDP_PORTS", "43211,43210,14000,6969")
UDP_MULTICAST_GROUPS = _parse_str_list(
    "BLACKBOX_MULTICAST_GROUPS",
    "239.255.225.160,239.255.225.150,239.255.255.150,225.10.67.39,239.2.3.1",
)
# 14001 = Wayren/Raw TCP receiver, 8088 = CoT TCP receiver, 43594 = MIMS TCP File Transfer (ICD 4.1)
TCP_PORTS = _parse_int_list("BLACKBOX_TCP_PORTS", "14001,8088,43594")

# COPv2 Downstream Target Settings
COPV2_INGEST_URL = os.getenv(
    "COPV2_INGEST_URL",
    "http://localhost:8096/api/v1/tracking/positions",
)
COPV2_INGEST_API_KEY = os.getenv("COPV2_INGEST_API_KEY", "")
COPV2_DEFAULT_MISSION_ID = os.getenv("COPV2_MISSION_ID", "")
COPV2_FORWARD_ENABLED = os.getenv("COPV2_FORWARD_ENABLED", "false").lower() in ("1", "true", "yes")
