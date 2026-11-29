"""Keep the initial SQL catalog and live backfill aligned with plan defaults."""

import ast
import json
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]


class WordExportPlanDefaultsTest(unittest.TestCase):
    def test_standard_plan_word_limits_match_all_sources(self):
        source = ast.parse((ROOT / "services/subscription_service.py").read_text())
        plan_assignment = next(node for node in source.body if isinstance(node, ast.Assign)
                               and any(isinstance(target, ast.Name) and target.id == "DEFAULT_PLANS" for target in node.targets))
        defaults = {plan["id"]: plan for plan in ast.literal_eval(plan_assignment.value)}

        seed = (ROOT / "database/migrations.sql").read_text()
        seed_rows = re.findall(r"\('([a-z_]+)',\s*'[^']+',\s*(?:\d+|null),\s*'[^']+',\s*'({[^']+})',\s*'({[^']+})',\s*true\)", seed)
        seeded = {plan_id: (json.loads(features), json.loads(limits)) for plan_id, features, limits in seed_rows}

        migration = (ROOT / "migrations/backfill_word_export_plan_defaults.sql").read_text()
        backfill = {plan_id: int(limit) for plan_id, limit in re.findall(r"\('([a-z_]+)',\s*(\d+)\)", migration)}

        self.assertEqual(set(defaults), set(seeded))
        self.assertEqual(set(defaults), set(backfill))
        for plan_id, plan in defaults.items():
            features, limits = seeded[plan_id]
            self.assertEqual(features["word_export"], plan["features_json"]["word_export"])
            self.assertEqual(limits["word_exports"], plan["limits_json"]["word_exports"])
            self.assertEqual(backfill[plan_id], limits["word_exports"])


if __name__ == "__main__":
    unittest.main()
