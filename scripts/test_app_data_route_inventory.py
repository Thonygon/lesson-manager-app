import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check_app_data_route_inventory as inventory


class AppDataRouteInventoryTest(unittest.TestCase):
    def test_new_route_and_missing_category_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            api = root / "api"
            api.mkdir()
            (api / "known+api.ts").write_text("export const POST = () => null")
            manifest = root / "inventory.json"
            manifest.write_text(json.dumps({"routes": [{"path": "known+api.ts", "access": "authenticated", "categories": ["account"], "destinations": ["supabase"]}]}))
            with patch.object(inventory, "API_DIR", api), patch.object(inventory, "INVENTORY", manifest):
                self.assertEqual(inventory.check(), [])
                (api / "new+api.ts").write_text("export const POST = () => null")
                self.assertIn("Uninventoried Expo API route: new+api.ts", inventory.check())
                nested = api / "nested"
                nested.mkdir()
                (nested / "private+api.ts").write_text("export const POST = () => null")
                self.assertIn("Uninventoried Expo API route: nested/private+api.ts", inventory.check())
                manifest.write_text(json.dumps({"routes": [{"path": "known+api.ts", "access": "authenticated", "categories": [], "destinations": ["supabase"]}]}))
                self.assertIn("Missing data categories: known+api.ts", inventory.check())


if __name__ == "__main__":
    unittest.main()
