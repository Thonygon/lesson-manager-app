"""Isolated API contract checks; no Supabase connection or real records."""

import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient

from python_api.app import actor_token, app, classio_allowed_origins


class RecommendationBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.clear()
        self.client.close()

    def test_model_requires_bearer(self):
        response = self.client.get("/v1/models/resource-affinity")
        self.assertEqual(response.status_code, 401)

    def test_browser_preflight_accepts_both_classio_app_origins(self):
        for origin in ("https://classio.expo.app", "https://app.masterclassio.com"):
            with self.subTest(origin=origin):
                response = self.client.options("/v1/models/resource-affinity", headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "GET",
                    "Access-Control-Request-Headers": "authorization",
                })
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers.get("access-control-allow-origin"), origin)

    def test_browser_preflight_rejects_unlisted_origin(self):
        response = self.client.options("/v1/models/resource-affinity", headers={
            "Origin": "https://not-classio.invalid",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        })
        self.assertNotEqual(response.status_code, 200)

    def test_render_extra_origins_do_not_replace_classio_domains(self):
        self.assertEqual(classio_allowed_origins("https://preview.example.org, https://bad.invalid/path, *"), [
            "https://app.masterclassio.com", "https://classio.expo.app", "https://preview.example.org",
        ])

    def test_model_unavailable_fails_closed(self):
        app.dependency_overrides[actor_token] = lambda: ("synthetic-owner", "synthetic-token")
        with patch("python_api.app._ensure_affinity_bundle", new=AsyncMock(side_effect=HTTPException(503, "No approved run"))):
            response = self.client.get("/v1/models/resource-affinity")
        self.assertEqual(response.status_code, 503)

    def test_batch_rejects_unbounded_candidate_list(self):
        app.dependency_overrides[actor_token] = lambda: ("synthetic-owner", "synthetic-token")
        candidate = {"kind": "plan", "resource_id": 1, "context": {}}
        response = self.client.post("/v1/resource-affinity/score-batch", json={"candidates": [candidate] * 101})
        self.assertEqual(response.status_code, 422)

    def test_private_resource_owned_by_another_user_is_hidden(self):
        app.dependency_overrides[actor_token] = lambda: ("synthetic-owner", "synthetic-token")
        fake_response = type("Response", (), {"status_code": 200, "json": lambda self: [
            {"id": 1, "user_id": "different-synthetic-owner", "is_public": False, "status": "active"}
        ]})()
        fake_client = AsyncMock()
        fake_client.__aenter__.return_value.get.return_value = fake_response
        with patch("python_api.app._ensure_affinity_bundle", new=AsyncMock(return_value={})), \
             patch("python_api.app._settings", return_value=("https://synthetic.invalid", "synthetic-key")), \
             patch("python_api.app.httpx.AsyncClient", return_value=fake_client):
            response = self.client.post("/v1/resource-affinity/score", json={
                "kind": "plan", "resource_id": 1, "context": {},
            })
        self.assertEqual(response.status_code, 404)

    def test_oral_presentations_participate_in_affinity_without_fetching_recordings(self):
        app.dependency_overrides[actor_token] = lambda: ("synthetic-owner", "synthetic-token")
        row = {"id": 19, "user_id": "synthetic-owner", "status": "active", "exercise_type": "role_play"}
        fake_response = type("Response", (), {"status_code": 200, "json": lambda self: [row]})()
        fake_client = AsyncMock()
        fake_client.__aenter__.return_value.get.return_value = fake_response
        with patch("python_api.app._ensure_affinity_bundle", new=AsyncMock()), \
             patch("python_api.app._settings", return_value=("https://synthetic.invalid", "synthetic-key")), \
             patch("python_api.app.httpx.AsyncClient", return_value=fake_client), \
             patch("python_api.app.load_resource_affinity_index", return_value={"run_id": "fixture"}), \
             patch("python_api.app.resource_affinity_score", return_value=(0.7, {"available": True, "matched": True})) as score:
            response = self.client.post("/v1/resource-affinity/score-batch", json={
                "candidates": [{"kind": "oral_presentation", "resource_id": 19, "context": {"topic": "Directions"}}],
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["scores"], [{"score": 0.7, "matched": True}])
        call = fake_client.__aenter__.return_value.get.await_args
        self.assertTrue(call.args[0].endswith("/oral_presentations"))
        self.assertNotIn("oral_data", call.kwargs["params"]["select"])
        score.assert_called_once_with(row, "oral_presentation", {"topic": "Directions"})

    def test_oral_wrong_topic_enters_supervised_training_as_negative(self):
        from helpers import teacher_recommendation_ml as training

        rejection = {
            "resource_kind": "oral_presentation", "resource_record_id": "19",
            "learning_program_topic_id": 4, "event_type": "wrong_topic",
            "recommendation_bucket": "review", "created_at": "2026-12-01",
        }
        with (
            patch.object(training, "_load_teacher_recommendation_events", return_value=[]),
            patch.object(training, "_load_teacher_material_activity_rows", return_value=[]),
            patch.object(training, "load_teacher_topic_negatives", return_value=[rejection]),
            patch.object(training, "topic_resource_alignment_features", return_value={}),
        ):
            samples = training.build_teacher_recommendation_samples({}, teacher_id="teacher-fixture")
        self.assertEqual(len(samples), 1)
        self.assertEqual(samples[0]["target"], 0)
        self.assertEqual(samples[0]["label"], 0)
        self.assertEqual(samples[0]["features"]["kind_oral_presentation"], 1)
        self.assertEqual(samples[0]["source"], "teacher_wrong_topic")

    def test_student_score_rejects_invalid_target(self):
        app.dependency_overrides[actor_token] = lambda: ("synthetic-owner", "synthetic-token")
        response = self.client.post("/v1/student-recommendations/score", json={
            "samples": [{"features": {"x": 1}, "target": 2}], "candidates": [{"x": 1}],
        })
        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
