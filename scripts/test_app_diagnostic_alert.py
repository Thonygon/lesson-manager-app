import unittest
from urllib.error import HTTPError
from datetime import datetime, timezone
from email.message import Message
from unittest.mock import patch

from check_app_diagnostic_alert import count_recent_errors


class Reply:
    def __init__(self, count):
        self.headers = Message()
        self.headers["Content-Range"] = f"*/{count}"

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class DiagnosticAlertTests(unittest.TestCase):
    def test_counts_only_recent_open_errors(self):
        def open_request(request, timeout):
            self.assertEqual(timeout, 10)
            self.assertEqual(request.get_method(), "HEAD")
            self.assertEqual(request.get_header("Prefer"), "count=exact")
            self.assertIn("status=eq.open", request.full_url)
            self.assertIn("severity=eq.error", request.full_url)
            self.assertIn("last_seen_at=gte.", request.full_url)
            self.assertEqual(request.get_header("Authorization"), "Bearer secret")
            return Reply(4)
        self.assertEqual(count_recent_errors("https://project.supabase.co", "secret", now=datetime(2026, 11, 29, tzinfo=timezone.utc), opener=open_request), 4)

    @patch("check_app_diagnostic_alert.time.sleep")
    def test_retries_timeout_and_gateway_error(self, sleep):
        def gateway_error(code):
            return HTTPError("https://project.supabase.co", code, "test error", {}, None)

        with patch("urllib.request.urlopen", side_effect=[TimeoutError(), gateway_error(522), Reply(0)]) as opener:
            self.assertEqual(count_recent_errors("https://project.supabase.co", "secret", opener=opener), 0)
        self.assertEqual(sleep.call_count, 2)
        self.assertEqual(opener.call_count, 3)

    @patch("check_app_diagnostic_alert.time.sleep")
    def test_does_not_retry_authentication_error(self, sleep):
        error = HTTPError("https://project.supabase.co", 401, "unauthorized", {}, None)
        with patch("urllib.request.urlopen", side_effect=error) as opener:
            with self.assertRaises(HTTPError):
                count_recent_errors("https://project.supabase.co", "secret", opener=opener)
        opener.assert_called_once()
        sleep.assert_not_called()

    def test_rejects_unapproved_url_before_sending_key(self):
        with self.assertRaises(ValueError):
            count_recent_errors("https://project.supabase.co.evil.test", "secret", opener=lambda *_: self.fail("network called"))


if __name__ == "__main__":
    unittest.main()
