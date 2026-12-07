"""Subprocess runner and JSON response normalizer for the `agent-reach` CLI."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from config.settings import DEFAULT_TIMEOUT_SEC, EXPORTS_DIR, resolve_agent_reach_bin


class AgentReachRunner:
    """Thin wrapper around the installed `agent-reach` v1.6+ CLI."""

    def __init__(self, bin_path: str | None = None) -> None:
        self._bin_path = bin_path or resolve_agent_reach_bin()

    def is_available(self) -> bool:
        """Return True if the `agent-reach` executable was located."""
        return bool(self._bin_path)

    def binary_path(self) -> str:
        """Return the resolved path or raise FileNotFoundError with install hint."""
        if not self._bin_path:
            raise FileNotFoundError(
                "ไม่พบคำสั่ง `agent-reach` ในระบบ — ติดตั้งจาก GitHub Release ด้วย: "
                "uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip"
            )
        return self._bin_path

    def _build_env(self) -> dict[str, str]:
        env = os.environ.copy()
        local_bin = str(Path.home() / ".local" / "bin")
        current_path = env.get("PATH", "")
        if local_bin not in current_path.split(os.pathsep):
            env["PATH"] = f"{local_bin}{os.pathsep}{current_path}" if current_path else local_bin
        return env

    def run(
        self,
        args: list[str],
        timeout: int = DEFAULT_TIMEOUT_SEC,
        expect_json: bool = True,
    ) -> dict[str, Any]:
        """Execute `agent-reach <args>` and return a normalized result dict."""
        exe = self.binary_path()
        cmd = [exe, *args]
        started = time.monotonic()

        proc = subprocess.run(
            cmd,
            env=self._build_env(),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        elapsed = round(time.monotonic() - started, 3)
        stdout = (proc.stdout or "").strip()
        stderr = (proc.stderr or "").strip()

        parsed: dict[str, Any] | None = None
        if expect_json and stdout:
            try:
                candidate = json.loads(stdout)
                if isinstance(candidate, dict):
                    parsed = candidate
            except json.JSONDecodeError:
                parsed = None

        error_obj = parsed.get("error") if isinstance(parsed, dict) else None
        error_code = error_obj.get("code") if isinstance(error_obj, dict) else None
        error_message = error_obj.get("message") if isinstance(error_obj, dict) else None
        error_hint = error_obj.get("hint") if isinstance(error_obj, dict) else None

        if isinstance(parsed, dict) and "ok" in parsed:
            success = bool(parsed["ok"]) and proc.returncode == 0
        else:
            success = proc.returncode == 0

        return {
            "success": success,
            "returncode": proc.returncode,
            "elapsed_sec": elapsed,
            "command": cmd,
            "data": parsed,
            "error_code": error_code,
            "error_message": error_message,
            "error_hint": error_hint,
            "raw_stdout": stdout,
            "raw_stderr": stderr,
        }

    def version(self) -> dict[str, Any]:
        return self.run(["version"], expect_json=True)

    def channels(self) -> dict[str, Any]:
        return self.run(["channels"], expect_json=True)

    def doctor(self, text: bool = True) -> dict[str, Any]:
        args = ["doctor", "--text"] if text else ["doctor"]
        return self.run(args, expect_json=not text)

    def skill(self) -> dict[str, Any]:
        return self.run(["skill"], expect_json=True)

    def check(self, channel: str, text: bool = True) -> dict[str, Any]:
        args = ["check", channel]
        if text:
            args.append("--text")
        return self.run(args, expect_json=not text)

    def read(self, url: str, extra_args: list[str] | None = None) -> dict[str, Any]:
        args = ["read", url, *(extra_args or [])]
        return self.run(args, expect_json=True)

    def query(
        self,
        channel: str,
        action: str,
        extra_args: list[str] | None = None,
    ) -> dict[str, Any]:
        args = [channel, action, *(extra_args or [])]
        return self.run(args, expect_json=True)

    def save_export(self, name: str, payload: Any) -> Path:
        """Persist JSON output under projects/agent_reach/data/exports/."""
        EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in name).strip("_") or "export"
        target = EXPORTS_DIR / f"{stamp}_{safe_name}.json"
        target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        return target
