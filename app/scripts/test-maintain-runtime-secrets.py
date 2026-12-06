"""Offline tests: no real Secret Manager commands are ever run."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("maintenance", Path(__file__).with_name("maintain-runtime-secrets.py"))
maintenance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(maintenance)


class MaintenanceTest(unittest.TestCase):
    def invoke(self, mode, versions="", approval="", delay="604800s"):
        written = []
        rows = {
            1: {"state": "DISABLED"},
            2: {"state": "ENABLED"},
            3: {"state": "ENABLED"},
            4: {"state": "ENABLED"},
        }

        def fake(*args):
            if args[:2] == ("secrets", "describe"):
                return json.dumps({"versionDestroyTtl": delay})
            action = args[2]
            if action == "list":
                return json.dumps([{
                    "name": f"projects/x/secrets/GEMINI_API_KEY/versions/{i}",
                    "createTime": "2024-01-01T00:00:00Z", **v,
                } for i, v in rows.items()])
            i = int(args[3])
            if action == "describe":
                return json.dumps(rows[i])
            written.append((action, i))
            rows[i]["state"] = "DISABLED"
            if action == "destroy":
                rows[i]["scheduledDestroyTime"] = "2027-01-01T00:00:00Z"
            return ""

        argv = ["script", "inventoryos-effd5", "GEMINI_API_KEY", mode, f"--versions={versions}"]
        with patch.object(maintenance, "cloud", fake), patch("sys.argv", argv), patch.dict(os.environ, {"CLEANUP_APPROVAL": approval}), contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            try:
                maintenance.main()
            except SystemExit as e:
                return (e.code, written)
        return (0, written)

    def approve(self, mode, ids):
        return f"{mode.upper()} inventoryos-effd5 GEMINI_API_KEY {ids}"

    def test_plan_is_read_only(self):
        self.assertEqual(self.invoke("plan"), (0, []))

    def test_disable_explicit_old_version(self):
        self.assertEqual(self.invoke("disable", "2", self.approve("disable", "2")), (0, [("disable", 2)]))

    def test_cannot_disable_latest_or_enabled_rollback(self):
        for i in ("4", "3"):
            self.assertEqual(self.invoke("disable", i, self.approve("disable", i)), (2, []))

    def test_requires_explicit_approval_and_exact_numbers(self):
        self.assertEqual(self.invoke("destroy", "1", ""), (2, []))
        self.assertEqual(self.invoke("destroy", "latest", self.approve("destroy", "latest")), (2, []))

    def test_destroy_requires_disabled_version_and_recovery_delay(self):
        self.assertEqual(self.invoke("destroy", "2", self.approve("destroy", "2")), (2, []))
        self.assertEqual(self.invoke("destroy", "1", self.approve("destroy", "1"), "0s"), (2, []))
        self.assertEqual(self.invoke("destroy", "1", self.approve("destroy", "1")), (0, [("destroy", 1)]))


if __name__ == "__main__":
    unittest.main()
