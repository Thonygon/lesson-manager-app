"""Signal a burst of distinct open application errors without exporting event contents."""

import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

WINDOW_MINUTES = 15
ERROR_THRESHOLD = 3


def count_recent_errors(base: str, key: str, *, now=None, opener=urllib.request.urlopen) -> int:
    host = urllib.parse.urlsplit(base)
    if host.scheme != "https" or not host.hostname or not host.hostname.endswith(".supabase.co") or host.username or host.password or host.port:
        raise ValueError("Invalid Supabase URL")
    if not key:
        raise ValueError("Missing Supabase service key")
    current = now or datetime.now(timezone.utc)
    cutoff = (current - timedelta(minutes=WINDOW_MINUTES)).isoformat().replace("+00:00", "Z")
    query = urllib.parse.urlencode({"select": "id", "status": "eq.open", "severity": "eq.error", "last_seen_at": f"gte.{cutoff}", "limit": "1"})
    url = f"{base.rstrip('/')}/rest/v1/application_diagnostic_events?{query}"
    request = urllib.request.Request(url, method="HEAD", headers={"Prefer": "count=exact"})
    request.add_unredirected_header("apikey", key)
    request.add_unredirected_header("Authorization", f"Bearer {key}")
    for attempt in range(3):
        try:
            with opener(request, timeout=10) as response:
                content_range = response.headers.get("Content-Range", "")
                total = content_range.rsplit("/", 1)[-1]
                if not total.isdigit():
                    raise ValueError("Diagnostic count unavailable")
                return int(total)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code not in (408, 429) and not 500 <= error.code < 600:
                raise
            if attempt == 2:
                raise
            time.sleep(attempt + 1)
    raise RuntimeError("Diagnostic query failed")


if __name__ == "__main__":
    try:
        count = count_recent_errors(os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""))
        print(f"Open application errors seen in the last {WINDOW_MINUTES} minutes: {count}; threshold: {ERROR_THRESHOLD}.")
        sys.exit(1 if count >= ERROR_THRESHOLD else 0)
    except Exception as error:
        if isinstance(error, urllib.error.HTTPError):
            reason = f"HTTP {error.code}"
        elif isinstance(error, ValueError):
            reason = str(error)
        else:
            reason = type(error).__name__
        print(f"Application diagnostics unavailable: {reason}.", file=sys.stderr)
        sys.exit(2)
