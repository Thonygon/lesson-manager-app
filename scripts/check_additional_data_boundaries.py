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
    "streamlit_storage": (("streamlit",), ("*.py",), re.compile(r"\.storage\.(?:from_|get_bucket|create_bucket)\s*\(")),
    "expo_server_http": (("expo/src/server", "expo/src/app/api"), ("*.ts",), re.compile(r"\bfetch\s*\(")),
    "streamlit_http": (("streamlit",), ("*.py",), re.compile(r"\b(?:urlopen|urllib\.request\.urlopen|_requests\.(?:get|post|put|delete|request)|requests\.(?:get|post|put|delete|request))\s*\(")),
    "cross_surface_rpc": (("expo/src", "streamlit"), ("*.ts", "*.tsx", "*.py"), re.compile(r"\.rpc\s*\(")),
}


def first_argument(source: str, start: int) -> str:
    """Read to the first top-level comma or closing parenthesis.

    Parenthesized calls, arrays, objects, and quoted/template strings can all
    contain commas. A line-based regex would silently discard URL suffixes.
    """
    stack: list[str] = []
    quote = ""
    escaped = False
    closing = {"(": ")", "[": "]", "{": "}"}
    for index in range(start, len(source)):
        char = source[index]
        if quote:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = ""
            continue
        if char in "'\"`":
            quote = char
        elif char in closing:
            stack.append(closing[char])
        elif stack and char == stack[-1]:
            stack.pop()
        elif not stack and char in ",)":
            return " ".join(source[start:index].strip().split())
    return ""


def observed(scope: str, root: Path = ROOT) -> Counter[str]:
    directories, globs, pattern = SCOPES[scope]
    files = (p for directory in directories for glob in globs for p in (root / directory).rglob(glob))
    found: Counter[str] = Counter()
    for path in files:
        relative = path.relative_to(root).as_posix()
        if any(part in {"node_modules", "tests", "__pycache__", "scripts"} for part in path.parts):
            continue
        source = path.read_text(encoding="utf-8")
        for match in pattern.finditer(source):
            argument = first_argument(source, match.end())
            if not argument:
                continue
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
