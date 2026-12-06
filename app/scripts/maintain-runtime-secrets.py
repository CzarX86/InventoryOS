"""Manual Secret Manager maintenance, never called by a deploy."""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone

PROJECTS = {"inventoryos-effd5", "inventory-os-app"}
SECRETS = {"PLATFORM_OWNER_EMAIL", "PLATFORM_ADMIN_EMAIL", "PLATFORM_WORKSPACE_ID", "GEMINI_API_KEY"}


def cloud(*args):
    return subprocess.check_output(["gcloud", *args, "--quiet"], text=True)


def candidates(rows, now):
    # Keep the latest version regardless of state, the two newest enabled
    # versions, and anything created during the rollback observation period.
    if not rows:
        return set()
    protect = {rows[0][0], *[i for i, v in rows if v["state"] == "ENABLED"][:2]}
    return {
        i for i, v in rows
        if i not in protect and v["state"] in {"ENABLED", "DISABLED"}
        and not v.get("scheduledDestroyTime")
        and datetime.fromisoformat(v["createTime"].replace("Z", "+00:00"))
        <= now - timedelta(days=14)
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("project", choices=sorted(PROJECTS))
    p.add_argument("secret", choices=sorted(SECRETS))
    p.add_argument("mode", choices=["plan", "disable", "destroy"])
    p.add_argument("--versions", default="")
    a = p.parse_args()
    options = (f"--secret={a.secret}", f"--project={a.project}")

    def inventory():
        data = json.loads(cloud("secrets", "versions", "list", *options, "--format=json"))
        return sorted(((int(v["name"].rsplit("/", 1)[-1]), v) for v in data), reverse=True, key=lambda row: row[0])

    def read_policy():
        parent = json.loads(cloud("secrets", "describe", a.secret, f"--project={a.project}", "--format=json"))
        delay = re.fullmatch(r"(\d+)(?:\.\d+)?s", parent.get("versionDestroyTtl", ""))
        return int(delay[1]) if delay else 0

    def permitted(rows):
        return candidates(rows, datetime.now(timezone.utc))

    rows = inventory()
    if a.mode == "plan":
        print("Versions eligible by age/retention only. Review all bindings and rollback revisions before applying.")
        eligibility = permitted(rows)
        for i, v in rows:
            print(i, v["state"], v["createTime"],
                  "scheduled" if v.get("scheduledDestroyTime") else ("review" if i in eligibility else "keep"))
        return

    if not re.fullmatch(r"[1-9][0-9]*(?:,[1-9][0-9]*)*", a.versions):
        p.error("Provide exact version numbers as V1,V2; aliases and ranges are forbidden.")
    selected = [int(i) for i in a.versions.split(",")]
    if len(set(selected)) != len(selected) or len(selected) > 25:
        p.error("Select 1 to 25 distinct versions per run.")
    signature = f"{a.mode.upper()} {a.project} {a.secret} {a.versions}"
    if os.environ.get("CLEANUP_APPROVAL") != signature:
        p.error(f"Review current and rollback bindings (including other projects) and confirm exactly: {signature}")

    def check(current, remaining):
        states = {i: v["state"] for i, v in current}
        required = "DISABLED" if a.mode == "destroy" else "ENABLED"
        if not current or current[0][1]["state"] != "ENABLED":
            p.error("The latest version must be enabled before maintenance.")
        safe = permitted(current)
        if any(i not in safe or states.get(i) != required for i in remaining):
            p.error(f"Selected versions must be eligible and {required}. Re-run plan.")
        if a.mode == "destroy" and read_policy() < 7 * 86400:
            p.error("Destruction requires an existing recovery delay of at least seven days on this secret.")

    check(rows, selected)
    for index, i in enumerate(selected):
        check(inventory(), selected[index:])
        cloud("secrets", "versions", a.mode, str(i), *options)
        updated = json.loads(cloud("secrets", "versions", "describe", str(i), *options, "--format=json"))
        if updated.get("state") != "DISABLED" or (a.mode == "destroy" and not updated.get("scheduledDestroyTime")):
            p.error(f"Could not verify the requested state for version {i}. Stop and inspect.")
        print(f"{a.secret} v{i}: {'destruction scheduled' if a.mode == 'destroy' else 'disabled'}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"Maintenance stopped: {type(error).__name__}. Check permissions or metadata and run plan again.")
