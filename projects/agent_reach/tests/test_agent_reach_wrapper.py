"""Unit and smoke tests for `projects/agent_reach` wrapper."""

from __future__ import annotations

import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from config.settings import resolve_agent_reach_bin
from src.runner import AgentReachRunner


class TestAgentReachWrapper(unittest.TestCase):
    def test_resolve_bin_env_override(self) -> None:
        fake_bin = Path(__file__).resolve()
        with mock.patch.dict(os.environ, {"AGENT_REACH_BIN": str(fake_bin)}):
            self.assertEqual(resolve_agent_reach_bin(), str(fake_bin))

    def test_runner_parses_structured_success(self) -> None:
        payload = {
            "schema_version": 1,
            "ok": True,
            "action": "version",
            "result": {"version": "1.6.1", "install_method": "uv"},
            "error": None,
        }
        fake_proc = mock.Mock(returncode=0, stdout=json.dumps(payload), stderr="")
        runner = AgentReachRunner(bin_path="/usr/local/bin/agent-reach")
        with mock.patch("subprocess.run", return_value=fake_proc) as run_mock:
            res = runner.version()

        self.assertTrue(res["success"])
        self.assertEqual(res["data"]["result"]["version"], "1.6.1")
        self.assertIsNone(res["error_code"])
        run_mock.assert_called_once()

    def test_runner_parses_structured_errors(self) -> None:
        for code in ("NEED_LOGIN", "RATE_LIMITED", "BAD_INPUT"):
            payload = {
                "schema_version": 1,
                "ok": False,
                "action": "read",
                "result": None,
                "error": {
                    "code": code,
                    "message": f"Simulated {code}",
                    "hint": f"Handle {code}",
                },
            }
            fake_proc = mock.Mock(returncode=1, stdout=json.dumps(payload), stderr="")
            runner = AgentReachRunner(bin_path="/usr/local/bin/agent-reach")
            with mock.patch("subprocess.run", return_value=fake_proc):
                res = runner.read("https://example.com")

            self.assertFalse(res["success"])
            self.assertEqual(res["error_code"], code)
            self.assertEqual(res["error_message"], f"Simulated {code}")
            self.assertEqual(res["error_hint"], f"Handle {code}")

    def test_live_installed_version_smoke(self) -> None:
        runner = AgentReachRunner()
        self.assertTrue(runner.is_available(), "agent-reach binary should be installed")
        res = runner.version()
        self.assertTrue(res["success"], f"Expected version command to succeed: {res}")
        self.assertTrue(res["data"]["ok"])
        self.assertTrue(res["data"]["result"]["version"])


if __name__ == "__main__":
    unittest.main()
