"""Fail CI when an Expo API route lacks an explicit processing inventory row."""

import json
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "docs/APP_DATA_ROUTE_INVENTORY.json"
API_DIR = ROOT / "expo/src/app/api"
ACCESS = {"admin", "authenticated", "authenticated-or-guest", "oauth-callback", "public"}
DESTINATIONS = {"supabase", "approved-ai-provider", "google-calendar", "youtube"}


def check() -> list[str]:
    data = json.loads(INVENTORY.read_text(encoding="utf-8"))
    errors: list[str] = []
    rows = data.get("routes", [])
    indexed: dict[str, dict] = {}
    for row in rows:
        path = row.get("path", "")
        if path in indexed:
            errors.append(f"Duplicate API inventory entry: {path}")
        indexed[path] = row
        parts = PurePosixPath(path).parts
        if not path.endswith("+api.ts") or not parts or path.startswith("/") or any(part in (".", "..") for part in parts):
            errors.append(f"Invalid API route path: {path}")
        if row.get("access") not in ACCESS:
            errors.append(f"Invalid access classification: {path}")
        if not row.get("categories") or not all(isinstance(x, str) and x.strip() for x in row["categories"]):
            errors.append(f"Missing data categories: {path}")
        if not row.get("destinations") or not set(row["destinations"]) <= DESTINATIONS:
            errors.append(f"Invalid destinations: {path}")
    actual = {path.relative_to(API_DIR).as_posix() for path in API_DIR.rglob("*+api.ts")}
    errors += [f"Uninventoried Expo API route: {path}" for path in sorted(actual - indexed.keys())]
    errors += [f"Inventory route no longer exists: {path}" for path in sorted(indexed.keys() - actual)]
    return errors


if __name__ == "__main__":
    findings = check()
    if findings:
        raise SystemExit("\n".join(findings))
    print("Expo API data-route inventory check passed.")
