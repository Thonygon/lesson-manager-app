import unittest
from datetime import datetime, timezone
from io import BytesIO
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from urllib.request import Request

import check_public_domains as health


class FakeResponse:
    def __init__(self, status, url):
        self.status = status
        self.url = url

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class FakeDnsResponse(BytesIO):
    pass


class FakeSecurityResponse(BytesIO):
    def __init__(self, body, url, content_type="text/plain"):
        super().__init__(body.encode())
        self.status = 200
        self.url = url
        self.headers = {"Content-Type": content_type}

    def geturl(self):
        return self.url


class PublicDomainHealthTest(unittest.TestCase):
    @staticmethod
    def open_request(request, timeout):
        assert isinstance(request, Request)
        assert request.get_header("User-agent") == health.USER_AGENT
        return FakeResponse(200, request.full_url)

    def test_expected_response(self):
        health.check_url("https://app.masterclassio.com/sign-in", 200, resolve=lambda *args, **kwargs: [(1,)], open_url=self.open_request)

    def test_admin_route_requires_authentication(self):
        self.assertIn(("https://app.masterclassio.com/api/admin-workspace?section=accounts", 401), health.CHECKS)
        def denied(request, timeout):
            assert request.get_header("Authorization") is None
            return FakeResponse(401, request.full_url)
        health.check_url(health.CHECKS[-1][0], 401, resolve=lambda *args, **kwargs: [(1,)], open_url=denied)

    def test_exam_probe_with_empty_catalogue_still_confirms_database_access(self):
        self.assertIn((health.PUBLIC_EXAM_PROBE, 200), health.CHECKS)
        nonces = set()

        def fetch(request, timeout):
            query = parse_qs(urlparse(request.full_url).query)
            self.assertEqual(query["page"], ["1"])
            self.assertEqual(query["limit"], ["1"])
            self.assertEqual(request.get_header("Cache-control"), "no-cache")
            self.assertIsNone(request.get_header("Authorization"))
            self.assertEqual(timeout, 8)
            nonces.add(query["health"][0])
            return FakeSecurityResponse('{"page":1,"hasMore":false,"exams":[]}', request.full_url, "application/json")

        for _ in range(2):
            health.check_url(health.PUBLIC_EXAM_PROBE, 200, resolve=lambda *_args, **_kwargs: [(1,)], open_url=fetch)
        self.assertEqual(len(nonces), 2)

    def test_exam_probe_rejects_bad_payload_or_unavailable_database(self):
        def verify(fetch):
            health.check_url(health.PUBLIC_EXAM_PROBE, 200, resolve=lambda *_args, **_kwargs: [(1,)], open_url=fetch)

        with self.assertRaisesRegex(RuntimeError, "must return JSON"):
            verify(lambda request, timeout: FakeSecurityResponse("<html>Sign in</html>", request.full_url, "text/html"))
        with self.assertRaisesRegex(RuntimeError, "unexpected preview"):
            verify(lambda request, timeout: FakeSecurityResponse('{"error":"database unavailable"}', request.full_url, "application/json"))
        with self.assertRaisesRegex(RuntimeError, "HTTP 200, got 502"):
            verify(lambda request, timeout: FakeResponse(502, request.full_url))
        with self.assertRaisesRegex(RuntimeError, "exceeds 64 KiB"):
            verify(lambda request, timeout: FakeSecurityResponse(" " * 65537, request.full_url, "application/json"))

    def test_wrong_status_fails(self):
        with self.assertRaisesRegex(RuntimeError, "expected HTTP 404"):
            health.check_url("https://masterclassio.com/missing", 404, resolve=lambda *args, **kwargs: [(1,)], open_url=self.open_request)

    def test_redirect_away_from_custom_domain_fails(self):
        with self.assertRaisesRegex(RuntimeError, "unexpected redirect"):
            health.check_url("https://app.masterclassio.com/sign-in", 200, resolve=lambda *args, **kwargs: [(1,)], open_url=lambda request, timeout: FakeResponse(200, "https://classio.expo.app/sign-in"))

    def test_public_dns_accepts_resolved_answers(self):
        requests = []

        def open_dns(request, timeout):
            requests.append(request.full_url)
            return FakeDnsResponse(b'{"Status":0,"Answer":[{"type":5,"data":"origin.expo.app."}]}')

        answers = health.check_public_dns("app.masterclassio.com", open_url=open_dns)
        self.assertEqual(len(answers), 2)
        self.assertEqual(len(requests), 2)

    def test_public_dns_rejects_nxdomain(self):
        with self.assertRaisesRegex(RuntimeError, "DNS status 3"):
            health.check_public_dns("masterclassio.com", open_url=lambda request, timeout: FakeDnsResponse(b'{"Status":3}'))

    def test_health_retries_transient_dns_failure(self):
        calls = []

        def sometimes_unavailable(host):
            calls.append(host)
            if len(calls) == 1:
                raise TimeoutError("resolver temporarily unavailable")
            return ["resolved"]

        with patch.object(health, "DNS_HOSTS", ("masterclassio.com",)), patch.object(health, "CHECKS", ()), patch.object(health, "SECURITY_TXT_HOSTS", ()), patch.object(health, "check_public_dns", side_effect=sometimes_unavailable), patch.object(health.time, "sleep") as sleep:
            self.assertEqual(health.main(), 0)
        self.assertEqual(len(calls), 2)
        sleep.assert_called_once_with(3)

    def test_security_contact_and_expiry(self):
        url = "https://masterclassio.com/.well-known/security.txt"
        body = f"Contact: mailto:security@example.org\nExpires: 2027-11-06T00:00:00Z\nCanonical: {url}\n"
        health.check_security_txt("masterclassio.com", open_url=lambda *_args, **_kwargs: FakeSecurityResponse(body, url), now=datetime(2026, 11, 6, tzinfo=timezone.utc))

    def test_security_txt_rejects_html_and_expiry(self):
        url = "https://masterclassio.com/.well-known/security.txt"
        body = f"Contact: mailto:security@example.org\nExpires: 2026-11-20T00:00:00Z\nCanonical: {url}\n"
        with self.assertRaisesRegex(RuntimeError, "text/plain"):
            health.check_security_txt("masterclassio.com", open_url=lambda *_args, **_kwargs: FakeSecurityResponse(body, url, "text/html"))
        with self.assertRaisesRegex(RuntimeError, "within 30 days"):
            health.check_security_txt("masterclassio.com", open_url=lambda *_args, **_kwargs: FakeSecurityResponse(body, url), now=datetime(2026, 11, 6, tzinfo=timezone.utc))


if __name__ == "__main__":
    unittest.main()
