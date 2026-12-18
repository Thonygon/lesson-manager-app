"""Ensure a new or changed boundary cannot silently pass the inventory gate."""

import json
import tempfile
import unittest
from pathlib import Path

from check_additional_data_boundaries import SCOPES, check, check_tables, observed


class BoundaryInventoryTests(unittest.TestCase):
    def test_repository_inventory_matches_current_calls(self):
        self.assertEqual(check(), [])
        self.assertEqual(check_tables(), [])

    def test_new_calls_and_changed_targets_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = {
                "streamlit/helpers/store.py": "sb.storage.from_('private-images')\n",
                "streamlit/helpers/http.py": "requests.post('https://example.invalid/endpoint')\n",
                "expo/src/server/http.ts": "fetch('https://example.invalid/endpoint')\n",
                "expo/src/app/api/generate+api.ts": "fetch(`${base.replace(/\\/$/, '')}/rest/v1/old`, { method: 'POST' })\n",
                "expo/src/server/rpc.ts": "db.rpc('classio_fixture')\n",
            }
            for name, content in files.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(content, encoding="utf-8")
            scopes = {}
            for scope in SCOPES:
                scopes[scope] = [
                    {"call": call, "count": count, "purpose": "fixture", "destination": "fixture", "review_status": "fixture"}
                    for call, count in observed(scope, root).items()
                ]
            inventory = root / "inventory.json"
            inventory.write_text(json.dumps({"scopes": scopes}), encoding="utf-8")
            self.assertEqual(check(root, inventory), [])
            path = root / "expo/src/server/http.ts"
            path.write_text("fetch('https://another.invalid/endpoint')\n", encoding="utf-8")
            errors = check(root, inventory)
            self.assertTrue(any("Uninventoried expo_server_http" in error for error in errors))
            self.assertTrue(any("Stale expo_server_http" in error for error in errors))
            route = root / "expo/src/app/api/generate+api.ts"
            route.write_text("fetch(`${base.replace(/\\/$/, '')}/rest/v1/new`, { method: 'POST' })\n", encoding="utf-8")
            self.assertTrue(any("/rest/v1/new" in error for error in check(root, inventory)))


    def test_server_table_inventory_detects_changed_relations(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            name = "expo/src/app/api/demo+api.ts"
            route = root / name
            route.parent.mkdir(parents=True)
            route.write_text("db.from('profiles'); Array.from(rows); db.storage.from('files');")
            inventory = root / "tables.json"
            inventory.write_text(json.dumps({"modules": {name: ["'profiles'"]}}))
            self.assertEqual(check_tables(root, inventory), [])
            route.write_text("db.from(dynamicRelation)")
            self.assertEqual(check_tables(root, inventory), [
                f"Uninventoried Expo server table: {name}|dynamicRelation",
                f"Stale Expo server table: {name}|'profiles'",
            ])


if __name__ == "__main__":
    unittest.main()
