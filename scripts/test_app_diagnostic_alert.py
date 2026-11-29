import unittest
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
            self.assertIn("status=eq.open", request.full_url)
            self.assertIn("severity=eq.error", request.full_url)
            self.assertIn("last_seen_at=gte.", request.full_url)
            self.assertEqual(request.get_header("Authorization"), "Bearer secret")
            return Reply(4)
        self.assertEqual(count_recent_errors("https://project.supabase.co", "secret", now=datetime(2026, 11, 29, tzinfo=timezone.utc), opener=open_request), 4)

    def test_rejects_unapproved_url_before_sending_key(self):
        with self.assertRaises(ValueError):
            count_recent_errors("https://project.supabase.co.evil.test", "secret", opener=lambda *_: self.fail("network called"))


if __name__ == "__main__":
    unittest.main()
