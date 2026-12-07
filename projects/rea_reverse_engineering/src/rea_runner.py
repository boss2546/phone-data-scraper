#!/usr/bin/env python3
"""
REA Runner — Python Automation & Analysis Wrapper for REA (Reverse Engineer Anything)
Powered by https://github.com/morluto/rea (rea-agents v7.0.0+)
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

MODULE_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = MODULE_DIR / "config" / "config.json"
RESULTS_DIR = MODULE_DIR / "data" / "results"
SAMPLES_DIR = MODULE_DIR / "data" / "samples"
LOCAL_REA_BIN = MODULE_DIR / "node_modules" / ".bin" / "rea"


def _parse_semver(name: str) -> Optional[Tuple[int, int, int]]:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", name.strip())
    if not match:
        return None
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _is_rea7_compatible(ver: Tuple[int, int, int]) -> bool:
    major, minor, patch = ver
    return (
        (major == 26 and (minor, patch) >= (12, 1))
        or (major > 26)
        or (major == 24 and (minor, patch) >= (22, 1))
        or (major == 22 and (minor, patch) >= (23, 4))
    )


def _find_preferred_node_bin() -> Optional[str]:
    """Find the highest compatible NVM Node.js bin directory for REA v7+."""
    nvm_dir = Path.home() / ".nvm" / "versions" / "node"
    if not nvm_dir.is_dir():
        return None

    candidates: List[Tuple[Tuple[int, int, int], Path]] = []
    for entry in nvm_dir.iterdir():
        if not entry.is_dir():
            continue
        ver = _parse_semver(entry.name)
        bin_dir = entry / "bin"
        if ver and (bin_dir / "node").is_file():
            candidates.append((ver, bin_dir))

    if not candidates:
        return None

    candidates.sort(key=lambda item: item[0], reverse=True)
    for ver, bin_dir in candidates:
        if _is_rea7_compatible(ver):
            return str(bin_dir)
    return str(candidates[0][1])


def _build_node_env() -> Dict[str, str]:
    env = os.environ.copy()
    preferred_bin = _find_preferred_node_bin()
    if preferred_bin:
        current_path = env.get("PATH", "")
        parts = current_path.split(os.pathsep) if current_path else []
        if preferred_bin not in parts:
            env["PATH"] = f"{preferred_bin}{os.pathsep}{current_path}" if current_path else preferred_bin
    return env


def _resolve_rea_bin(env: Dict[str, str]) -> Tuple[List[str], str]:
    """Resolve REA executable prioritizing global v7+ binary, then local, then npx."""
    global_rea = shutil.which("rea", path=env.get("PATH", ""))
    if global_rea:
        return [global_rea], "🚀 โหมด Global REA Binary"
    if LOCAL_REA_BIN.exists():
        return [str(LOCAL_REA_BIN)], "🚀 โหมด Local REA Binary"
    return ["npx", "-y", "rea-agents"], "🌐 โหมด Cloud NPX"


class ReaRunner:
    def __init__(self):
        self.config = self._load_config()
        self.results_dir = RESULTS_DIR
        self.results_dir.mkdir(parents=True, exist_ok=True)
        self.samples_dir = SAMPLES_DIR

    def _load_config(self) -> Dict[str, Any]:
        if CONFIG_PATH.exists():
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return {
            "rea_cli_runner": "global/local rea binary",
            "default_format": "json"
        }

    @staticmethod
    def check_environment() -> Tuple[bool, str]:
        """Check if Node.js and npx/rea are installed in the system."""
        env = _build_node_env()
        node_path = shutil.which("node", path=env.get("PATH", ""))

        if not node_path:
            return False, "❌ ไม่พบ Node.js หรือ npx ในระบบ กรุณาติดตั้ง Node.js (v22.23.4+/v24.22.1+) ก่อนใช้งาน"

        try:
            node_ver = subprocess.check_output([node_path, "-v"], text=True, env=env).strip()
            cmd_prefix, mode_str = _resolve_rea_bin(env)
            rea_ver = ""
            if cmd_prefix[0] != "npx":
                try:
                    rea_ver = " / rea " + subprocess.check_output([cmd_prefix[0], "--version"], text=True, env=env).strip()
                except Exception:
                    rea_ver = ""
            return True, f"✅ สิ่งแวดล้อมพร้อมใช้งาน (Node.js: {node_ver}{rea_ver}) [{mode_str}]"
        except Exception as e:
            return False, f"⚠️ เกิดข้อผิดพลาดขณะตรวจสอบ Node.js: {e}"

    def execute_rea(self, sub_command: str, args: Optional[List[str]] = None, output_format: str = "json", timeout: int = 45) -> Dict[str, Any]:
        """Execute a REA command via global binary, local binary, or npx."""
        args = args or []
        env = _build_node_env()
        cmd_prefix, _ = _resolve_rea_bin(env)
        cmd = [*cmd_prefix, sub_command, *args]

        if output_format and "--format" not in args:
            cmd.extend(["--format", output_format])

        start_time = time.time()
        try:
            res = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout,
                env=env
            )
            elapsed = round(time.time() - start_time, 2)
            stdout = res.stdout.strip()
            stderr = res.stderr.strip()

            parsed_data = None
            if stdout:
                try:
                    parsed_data = json.loads(stdout)
                except json.JSONDecodeError:
                    parsed_data = stdout

            return {
                "success": res.returncode == 0,
                "returncode": res.returncode,
                "elapsed_sec": elapsed,
                "command": " ".join(cmd),
                "data": parsed_data,
                "raw_stdout": stdout,
                "raw_stderr": stderr
            }
        except subprocess.TimeoutExpired:
            return {
                "success": False,
                "returncode": -1,
                "elapsed_sec": timeout,
                "command": " ".join(cmd),
                "data": None,
                "raw_stdout": "",
                "raw_stderr": f"Command timed out after {timeout} seconds"
            }
        except Exception as e:
            return {
                "success": False,
                "returncode": -1,
                "elapsed_sec": 0,
                "command": " ".join(cmd),
                "data": None,
                "raw_stdout": "",
                "raw_stderr": str(e)
            }

    def save_result(self, operation: str, result: Dict[str, Any]) -> Path:
        """Save analysis output to data/results/ as JSON."""
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        safe_op = operation.replace("-", "_").replace(" ", "_")
        filename = f"{timestamp}_{safe_op}.json"
        dest = self.results_dir / filename
        with open(dest, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        return dest

    def inspect_signature(self, binary_path: str) -> Dict[str, Any]:
        """Inspect digital signatures and certificates (Codesign / Mach-O / ELF)."""
        abs_path = str(Path(binary_path).resolve())
        res = self.execute_rea("inspect-signature", [abs_path])
        if res["success"]:
            self.save_result("inspect_signature", res)
        return res

    def list_architectures(self, binary_path: str) -> Dict[str, Any]:
        """List CPU architectures and Mach-O / ELF slices."""
        abs_path = str(Path(binary_path).resolve())
        res = self.execute_rea("list-architectures", [abs_path])
        if res["success"]:
            self.save_result("list_architectures", res)
        return res

    def inspect_plist(self, app_or_plist_path: str) -> Dict[str, Any]:
        """Inspect Apple Info.plist without launching external UI tools."""
        abs_path = str(Path(app_or_plist_path).resolve())
        res = self.execute_rea("inspect-plist", [abs_path])
        if res["success"]:
            self.save_result("inspect_plist", res)
        return res

    def trace_dylib(self, binary_path: str) -> Dict[str, Any]:
        """Trace dyld resolution and dynamic library linkages."""
        abs_path = str(Path(binary_path).resolve())
        res = self.execute_rea("trace-dylib-resolution", [abs_path])
        if res["success"]:
            self.save_result("trace_dylib_resolution", res)
        return res

    def inspect_har(self, har_path: str) -> Dict[str, Any]:
        """Inspect HTTP/API network transactions in a HAR file."""
        abs_path = str(Path(har_path).resolve())
        res = self.execute_rea("inspect-web-network-capture", [abs_path, "har"])
        if res["success"]:
            self.save_result("inspect_web_network_capture", res)
        return res

    def mcp_doctor(self) -> Dict[str, Any]:
        """Run REA MCP doctor diagnostics."""
        return self.execute_rea("mcp", ["doctor"], output_format="")

    def run_diagnostics(self) -> List[Dict[str, Any]]:
        """Run a full self-test suite covering core REA capabilities."""
        tests = []
        sample_har = str(self.samples_dir / "sample_api.har")
        sample_bin = "/bin/ls"
        sample_app = "/System/Applications/Calculator.app"

        # 1. Signature
        r1 = self.inspect_signature(sample_bin)
        tests.append({"name": "Signature Inspection (/bin/ls)", "pass": r1["success"], "details": r1.get("elapsed_sec")})

        # 2. Architectures
        r2 = self.list_architectures(sample_bin)
        tests.append({"name": "Architecture Slices (/bin/ls)", "pass": r2["success"], "details": r2.get("elapsed_sec")})

        # 3. Plist
        r3 = self.inspect_plist(sample_app)
        tests.append({"name": f"App Plist Inspection ({sample_app})", "pass": r3["success"], "details": r3.get("elapsed_sec")})

        # 4. Network HAR
        r4 = self.inspect_har(sample_har)
        tests.append({"name": "Web Network Capture (sample_api.har)", "pass": r4["success"], "details": r4.get("elapsed_sec")})

        # 5. MCP Doctor
        r5 = self.mcp_doctor()
        tests.append({"name": "MCP Server Doctor Status", "pass": r5["success"], "details": r5.get("elapsed_sec")})

        return tests
