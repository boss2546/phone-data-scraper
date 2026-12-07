"""Unit and packaging tests for `projects/reach_rea_suite`."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

SUITE_DIR = Path(__file__).resolve().parent.parent
if str(SUITE_DIR) not in sys.path:
    sys.path.insert(0, str(SUITE_DIR))

from src.suite import ReachReaSuite

ALLOWED_PLUGIN_KEYS = {
    "name",
    "description",
    "logo",
    "suggestedPrompts",
    "displayName",
    "version",
    "author",
    "homepage",
    "repository",
    "disabled",
}


class TestReachReaSuite(unittest.TestCase):
    def setUp(self) -> None:
        self.suite = ReachReaSuite()

    def test_plugin_and_mcp_manifests_valid(self) -> None:
        plugin_meta = json.loads((SUITE_DIR / "plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(plugin_meta["name"], "reach-rea-suite")
        self.assertTrue(set(plugin_meta.keys()).issubset(ALLOWED_PLUGIN_KEYS))
        self.assertLessEqual(len(plugin_meta.get("suggestedPrompts", [])), 3)

        mcp_meta = json.loads((SUITE_DIR / "mcp_config.json").read_text(encoding="utf-8"))
        self.assertIn("reach-rea-suite-rea", mcp_meta["mcpServers"])

    def test_all_bundled_skills_and_references_present(self) -> None:
        skills_root = SUITE_DIR / "skills"
        for name in ("reach-rea-suite", "agent-reach-ops", "reverse-engineer-anything"):
            self.assertTrue((skills_root / name / "SKILL.md").is_file(), f"Missing SKILL.md for {name}")

        ar_refs = list((skills_root / "agent-reach-ops" / "references").glob("*.md"))
        rea_refs = list((skills_root / "reverse-engineer-anything" / "references").glob("*.md"))
        self.assertEqual(len(ar_refs), 2)
        self.assertEqual(len(rea_refs), 8)
        self.assertTrue((SUITE_DIR / "rules" / "AGENTS.md").is_file())

    def test_live_doctor_detects_agent_reach_and_rea(self) -> None:
        report = self.suite.doctor()
        self.assertTrue(report["ok"], f"Doctor failed: {report}")
        self.assertTrue(report["agent_reach"]["ok"])
        self.assertTrue(report["rea"]["ok"])
        self.assertTrue(report["agent_reach"]["version"])
        self.assertTrue(report["rea"]["version"])

    def test_pack_creates_complete_portable_zip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_zip = Path(tmp) / "bundle.zip"
            created = self.suite.pack(output_path=out_zip)
            self.assertTrue(created.is_file())
            with zipfile.ZipFile(created, "r") as zf:
                names = set(zf.namelist())
                for expected in (
                    "reach-rea-suite/plugin.json",
                    "reach-rea-suite/mcp_config.json",
                    "reach-rea-suite/install.sh",
                    "reach-rea-suite/run.py",
                    "reach-rea-suite/src/suite.py",
                    "reach-rea-suite/rules/AGENTS.md",
                    "reach-rea-suite/skills/reach-rea-suite/SKILL.md",
                    "reach-rea-suite/skills/agent-reach-ops/SKILL.md",
                    "reach-rea-suite/skills/reverse-engineer-anything/SKILL.md",
                ):
                    self.assertIn(expected, names)


if __name__ == "__main__":
    unittest.main()
