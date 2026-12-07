"""Configuration and binary path resolution for `projects/agent_reach`."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
EXPORTS_DIR = DATA_DIR / "exports"
AGENT_REACH_HOME = Path.home() / ".agent-reach"
DEFAULT_TIMEOUT_SEC = 120

EXPORTS_DIR.mkdir(parents=True, exist_ok=True)


def resolve_agent_reach_bin() -> str | None:
    """Resolve the `agent-reach` CLI binary across env override, PATH, and ~/.local/bin."""
    override = os.environ.get("AGENT_REACH_BIN", "").strip()
    if override and Path(override).is_file():
        return override

    found = shutil.which("agent-reach")
    if found:
        return found

    local_bin = Path.home() / ".local" / "bin" / "agent-reach"
    if local_bin.is_file():
        return str(local_bin)

    return None
