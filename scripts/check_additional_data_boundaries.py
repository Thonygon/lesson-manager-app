"""Fail CI when a server data boundary is added without updating its inventory.

This is a technical call-site inventory, not a legal basis or a network allowlist.
It intentionally records dynamic calls rather than pretending their destinations
are known from source inspection alone.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "docs/ADDITIONAL_DATA_BOUNDARIES.json"

SCOPES = {
    "streamlit_storage": ("streamlit", ("*.py",), re.compile(r"\.storage\.(?:from_|get_bucket|create_bucket)\(\s*([^,)\n]+)")),
    "expo_server_http": ("expo/src/server", ("*.ts",), re.compile(r"\bfetch\(\s*([^,\n]+)")),
    "streamlit_http": ("streamlit", ("*.py",), re.compile(r"\b(?:urlopen|urllib\.request\.urlopen|_requests\.(?:get|post|put|delete|request)|requests\.(?:get|post|put|delete|request))\(\s*([^,\n]+)")),
    "cross_surface_rpc": ("", ("*.ts", "*.tsx", "*.py"), re.compile(r"\.rpc\(\s*([^,)\n]+)")),
}


def observed(scope: str, root: Path = ROOT) -> Counter[str]:
    directory, globs, pattern = SCOPES[scope]
    base = root / directory
    files = (p for glob in globs for p in base.rglob(glob))
    found: Counter[str] = Counter()
    for path in files:
        relative = path.relative_to(root).as_posix()
        if any(part in {"node_modules", "tests", "__pycache__", "scripts"} for part in path.parts):
            continue
        if scope == "cross_surface_rpc" and not (relative.startswith("expo/src/") or relative.startswith("streamlit/")):
            continue
        source = path.read_text(encoding="utf-8")
        for match in pattern.finditer(source):
            argument = " ".join(match.group(1).strip().split())
            # The expression remains visible for review. A new variable call
            # or a changed target changes the inventory fingerprint.
            found[f"{relative}|{argument}"] += 1
    return found


def check(root: Path = ROOT, inventory: Path = INVENTORY) -> list[str]:
    rows = json.loads(inventory.read_text(encoding="utf-8"))["scopes"]
    errors: list[str] = []
    for scope in SCOPES:
        entries = rows.get(scope, [])
        expected: Counter[str] = Counter()
        for entry in entries:
            if not entry.get("purpose") or not entry.get("destination") or not entry.get("review_status"):
                errors.append(f"Incomplete {scope} entry: {entry.get('call')}")
            expected[entry["call"]] += int(entry.get("count", 1))
        actual = observed(scope, root)
        for call, count in (actual - expected).items():
            errors.append(f"Uninventoried {scope} call ({count}): {call}")
        for call, count in (expected - actual).items():
            errors.append(f"Stale {scope} entry ({count}): {call}")
    return errors


if __name__ == "__main__":
    findings = check()
    if findings:
        raise SystemExit("\n".join(findings))
    print("Additional data-boundary inventory check passed.")
