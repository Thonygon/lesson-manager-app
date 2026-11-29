"""Require an inventory entry for every Supabase Storage bucket used by Expo."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "expo/src"
INVENTORY = ROOT / "docs/EXPO_STORAGE_BUCKET_INVENTORY.json"
CALL = re.compile(r"\.storage\.from\(\s*([^,)]+)\s*\)")
CONST = re.compile(r"\b(?:export\s+)?const\s+(\w+)\s*=\s*['\"]([^'\"]+)['\"]")
LITERAL = re.compile(r"^['\"]([^'\"]+)['\"]$")


def check() -> list[str]:
    rows = json.loads(INVENTORY.read_text(encoding="utf-8"))["buckets"]
    names = [row["name"] for row in rows]
    errors = []
    if len(names) != len(set(names)):
        errors.append("Duplicate bucket inventory entry")
    for row in rows:
        if row.get("visibility") not in {"public", "private"} or not all(row.get(key) for key in ("data", "subject", "retention")):
            errors.append(f"Incomplete bucket inventory entry: {row.get('name')}")
    used = set()
    for path in SOURCE.rglob("*.ts*"):
        content = path.read_text(encoding="utf-8")
        constants = dict(CONST.findall(content))
        for match in CALL.finditer(content):
            expression = match.group(1).strip()
            literal = LITERAL.fullmatch(expression)
            name = literal.group(1) if literal else constants.get(expression)
            if not name:
                errors.append(f"Unresolved Storage bucket at {path.relative_to(ROOT)}")
            else:
                used.add(name)
    errors += [f"Uninventoried Expo Storage bucket: {name}" for name in sorted(used - set(names))]
    errors += [f"Inventory bucket unused by Expo: {name}" for name in sorted(set(names) - used)]
    return errors


if __name__ == "__main__":
    findings = check()
    if findings:
        raise SystemExit("\n".join(findings))
    print("Expo Storage bucket inventory check passed.")
