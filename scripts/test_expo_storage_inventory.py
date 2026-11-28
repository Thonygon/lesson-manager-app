import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check_expo_storage_inventory as inventory


class StorageInventoryTests(unittest.TestCase):
    def test_new_bucket_and_dynamic_bucket_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory)
            (source / "storage.ts").write_text("client.storage.from('new-private-bucket'); client.storage.from(variable);", encoding="utf-8")
            with patch.object(inventory, "SOURCE", source), patch.object(inventory, "ROOT", source):
                findings = inventory.check()
        self.assertTrue(any("Uninventoried Expo Storage bucket: new-private-bucket" in value for value in findings))
        self.assertTrue(any("Unresolved Storage bucket" in value for value in findings))

    def test_current_inventory_passes(self):
        self.assertEqual(inventory.check(), [])


if __name__ == "__main__":
    unittest.main()
