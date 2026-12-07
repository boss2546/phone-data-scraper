"""Unified runtime, healthcheck, sync, and packaging manager for Reach + REA Suite."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import zipfile
from pathlib import Path
from typing import Any

SUITE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = SUITE_DIR / "data"
PLUGIN_NAME = "reach-rea-suite"
DEFAULT_PLUGIN_DIR = Path.home() / ".gemini" / "config" / "plugins" / PLUGIN_NAME
DEFAULT_GLOBAL_SKILLS_DIR = Path.home() / ".agents" / "skills"
DEFAULT_GEMINI_CONFIG_SKILLS_DIR = Path.home() / ".gemini" / "config" / "skills"
DEFAULT_GEMINI_SKILLS_DIR = Path.home() / ".gemini" / "skills"


def _parse_semver(name: str) -> tuple[int, int, int] | None:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", name.strip())
    if not match:
        return None
    return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


def _is_rea7_compatible(ver: tuple[int, int, int]) -> bool:
    major, minor, patch = ver
    return (
        major > 26
        or (major == 26 and (minor, patch) >= (12, 1))
        or (major == 24 and (minor, patch) >= (22, 1))
        or (major == 22 and (minor, patch) >= (23, 4))
    )


def find_compatible_node_bin() -> str | None:
    """Return the highest NVM Node.js bin dir compatible with REA v7+."""
    nvm_dir = Path.home() / ".nvm" / "versions" / "node"
    if not nvm_dir.is_dir():
        return None

    candidates: list[tuple[tuple[int, int, int], Path]] = []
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


class ReachReaSuite:
    """Unified wrapper & distributor for Agent Reach + REA."""

    def __init__(self, suite_dir: Path | None = None) -> None:
        self.suite_dir = (suite_dir or SUITE_DIR).resolve()

    def build_env(self) -> dict[str, str]:
        env = os.environ.copy()
        extra_bins: list[str] = []

        node_bin = find_compatible_node_bin()
        if node_bin:
            extra_bins.append(node_bin)

        local_bin = str(Path.home() / ".local" / "bin")
        if Path(local_bin).is_dir():
            extra_bins.append(local_bin)

        current_parts = env.get("PATH", "").split(os.pathsep) if env.get("PATH") else []
        merged: list[str] = []
        for p in [*extra_bins, *current_parts]:
            if p and p not in merged:
                merged.append(p)
        env["PATH"] = os.pathsep.join(merged)
        return env

    def resolve_agent_reach(self, env: dict[str, str] | None = None) -> str | None:
        env = env or self.build_env()
        found = shutil.which("agent-reach", path=env.get("PATH", ""))
        if found:
            return found
        cand = Path.home() / ".local" / "bin" / "agent-reach"
        return str(cand) if cand.is_file() else None

    def resolve_rea(self, env: dict[str, str] | None = None) -> list[str]:
        env = env or self.build_env()
        found = shutil.which("rea", path=env.get("PATH", ""))
        if found:
            return [found]
        return ["npx", "-y", "rea-agents"]

    def doctor(self) -> dict[str, Any]:
        env = self.build_env()
        reach_bin = self.resolve_agent_reach(env)
        rea_cmd = self.resolve_rea(env)

        reach_info: dict[str, Any] = {"installed": bool(reach_bin), "path": reach_bin, "version": None, "ok": False}
        if reach_bin:
            proc = subprocess.run([reach_bin, "version"], env=env, capture_output=True, text=True, check=False)
            if proc.returncode == 0:
                try:
                    parsed = json.loads(proc.stdout.strip())
                    reach_info["ok"] = bool(parsed.get("ok"))
                    reach_info["version"] = (parsed.get("result") or {}).get("version")
                except json.JSONDecodeError:
                    reach_info["version"] = proc.stdout.strip()

        node_path = shutil.which("node", path=env.get("PATH", ""))
        node_ver = None
        if node_path:
            np = subprocess.run([node_path, "-v"], env=env, capture_output=True, text=True, check=False)
            if np.returncode == 0:
                node_ver = np.stdout.strip()

        uv_path = shutil.which("uv", path=env.get("PATH", ""))
        uv_ver = None
        if uv_path:
            up = subprocess.run([uv_path, "--version"], env=env, capture_output=True, text=True, check=False)
            if up.returncode == 0:
                uv_ver = up.stdout.strip()

        rea_info: dict[str, Any] = {
            "installed": rea_cmd[0] != "npx",
            "command": rea_cmd,
            "version": None,
            "ok": False,
        }
        if rea_cmd[0] != "npx":
            rp = subprocess.run([*rea_cmd, "--version"], env=env, capture_output=True, text=True, check=False)
            if rp.returncode == 0:
                rea_info["ok"] = True
                rea_info["version"] = rp.stdout.strip()

        plugin_dir = DEFAULT_PLUGIN_DIR
        skills_dir = self.suite_dir / "skills"
        bundle_skills = sorted(d.name for d in skills_dir.iterdir() if d.is_dir()) if skills_dir.is_dir() else []

        return {
            "suite": PLUGIN_NAME,
            "ok": bool(reach_info["ok"] and rea_info["ok"]),
            "agent_reach": reach_info,
            "rea": rea_info,
            "runtimes": {
                "node": node_ver,
                "uv": uv_ver,
            },
            "plugin": {
                "path": str(plugin_dir),
                "installed": (plugin_dir / "plugin.json").is_file(),
            },
            "bundle_skills": bundle_skills,
        }

    def run_reach(self, args: list[str]) -> int:
        env = self.build_env()
        reach_bin = self.resolve_agent_reach(env)
        if not reach_bin:
            print("❌ ไม่พบคำสั่ง `agent-reach` — รัน ./install.sh เพื่อติดตั้ง", flush=True)
            return 1
        proc = subprocess.run([reach_bin, *args], env=env, check=False)
        return proc.returncode

    def run_rea(self, args: list[str]) -> int:
        env = self.build_env()
        rea_cmd = self.resolve_rea(env)
        proc = subprocess.run([*rea_cmd, *args], env=env, check=False)
        return proc.returncode

    def sync_plugin(
        self,
        target_plugin_dir: Path | None = None,
        target_project_dir: Path | None = None,
    ) -> dict[str, Any]:
        """Install/sync plugin bundle to Antigravity plugins, global skills, and optional project."""
        plugin_dst = (target_plugin_dir or DEFAULT_PLUGIN_DIR).resolve()
        plugin_dst.mkdir(parents=True, exist_ok=True)

        for fname in ("plugin.json", "README.md", "mcp_config.json"):
            src = self.suite_dir / fname
            if src.is_file():
                shutil.copy2(src, plugin_dst / fname)

        for dname in ("rules", "skills"):
            src_dir = self.suite_dir / dname
            dst_dir = plugin_dst / dname
            if dst_dir.exists():
                shutil.rmtree(dst_dir)
            if src_dir.is_dir():
                shutil.copytree(src_dir, dst_dir)

        synced_skills: list[str] = []
        src_skills = self.suite_dir / "skills"
        if src_skills.is_dir():
            for skill_folder in sorted(p for p in src_skills.iterdir() if p.is_dir()):
                if skill_folder.name == "reach-rea-suite":
                    for base in (DEFAULT_GLOBAL_SKILLS_DIR, DEFAULT_GEMINI_CONFIG_SKILLS_DIR):
                        base.mkdir(parents=True, exist_ok=True)
                        dst = base / skill_folder.name
                        if dst.exists():
                            shutil.rmtree(dst)
                        shutil.copytree(skill_folder, dst)
                    DEFAULT_GEMINI_SKILLS_DIR.mkdir(parents=True, exist_ok=True)
                    link_path = DEFAULT_GEMINI_SKILLS_DIR / skill_folder.name
                    target_path = DEFAULT_GLOBAL_SKILLS_DIR / skill_folder.name
                    if link_path.is_symlink() or link_path.exists():
                        if link_path.is_dir() and not link_path.is_symlink():
                            shutil.rmtree(link_path)
                        else:
                            link_path.unlink()
                    link_path.symlink_to(target_path)

                if target_project_dir:
                    proj_skills = Path(target_project_dir).resolve() / ".agents" / "skills"
                    proj_skills.mkdir(parents=True, exist_ok=True)
                    dst = proj_skills / skill_folder.name
                    if dst.exists():
                        shutil.rmtree(dst)
                    shutil.copytree(skill_folder, dst)

                synced_skills.append(skill_folder.name)

        return {
            "plugin_dir": str(plugin_dst),
            "skills": synced_skills,
            "target_project_dir": str(Path(target_project_dir).resolve()) if target_project_dir else None,
        }

    def pack(self, output_path: Path | None = None) -> Path:
        """Create a self-contained portable zip of reach_rea_suite."""
        plugin_meta = json.loads((self.suite_dir / "plugin.json").read_text(encoding="utf-8"))
        version = plugin_meta.get("version", "1.0.0")
        out = output_path or (DATA_DIR / f"{PLUGIN_NAME}-v{version}.zip")
        out.parent.mkdir(parents=True, exist_ok=True)

        skip_parts = {"__pycache__", ".pytest_cache", "data", ".DS_Store"}
        with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for item in sorted(self.suite_dir.rglob("*")):
                if item.is_dir():
                    continue
                rel = item.relative_to(self.suite_dir)
                if any(part in skip_parts for part in rel.parts):
                    continue
                zf.write(item, arcname=f"{PLUGIN_NAME}/{rel.as_posix()}")
        return out
