#!/bin/sh
set -eu

# Build a URL without logging credentials. Operators can supply a separate
# DAGSTER_POSTGRES_URL from a secret manager for a remote database.
dagster_url="$(/workspace/.venv/bin/python - <<'PY'
import os
from urllib.parse import parse_qs, quote, urlencode, urlsplit

url = os.environ.get("DAGSTER_POSTGRES_URL", "")
mode = os.environ.get("DAGSTER_POSTGRES_SSLMODE", "prefer")
if not url:
    core_db = os.environ["POSTGRES_DB"]
    dagster_db = os.environ["DAGSTER_POSTGRES_DB"]
    if core_db == dagster_db:
        raise SystemExit("Dagster and Core must use separate databases")
    user = quote(os.environ["POSTGRES_USER"], safe="")
    password = quote(os.environ["POSTGRES_PASSWORD"], safe="")
    host = os.environ["POSTGRES_HOST"]
    port = os.environ["POSTGRES_PORT"]
    url = f"postgresql://{user}:{password}@{host}:{port}/{dagster_db}?{urlencode({'sslmode': mode})}"
parsed = urlsplit(url)
if parsed.path.lstrip("/") != os.environ["DAGSTER_POSTGRES_DB"]:
    raise SystemExit("Dagster URL must use DAGSTER_POSTGRES_DB")
if parsed.path.lstrip("/") == os.environ["POSTGRES_DB"]:
    raise SystemExit("Dagster and Core must use separate databases")
selected_mode = parse_qs(parsed.query).get("sslmode", ["prefer"])[0]
if os.environ.get("APP_ENV") == "production" and selected_mode not in {
    "require", "verify-ca", "verify-full"
}:
    raise SystemExit("Distributed production requires Dagster PostgreSQL TLS")
print(url, end="")
PY
)"
export DAGSTER_POSTGRES_URL="$dagster_url"

exec "$@"
