#!/usr/bin/env bash
set -euo pipefail

# Local Compose bootstrap only. Production database provisioning belongs to the operator.
dagster_db="${DAGSTER_POSTGRES_DB:-data_platform_dagster}"
core_db="${POSTGRES_DB:-data_platform}"
if [[ ! "$dagster_db" =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]]; then
  echo "DAGSTER_POSTGRES_DB must be a PostgreSQL database identifier" >&2
  exit 1
fi
if [[ "$dagster_db" == "$core_db" ]]; then
  echo "Dagster and Core must use separate databases" >&2
  exit 1
fi

docker compose exec -T postgres sh -ec '
  database="$1"
  if [ "$database" = "$POSTGRES_DB" ]; then
    echo "Dagster and Core must use separate databases" >&2
    exit 1
  fi
  existing="$(psql -U "$POSTGRES_USER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '\''$database'\''")"
  if [ "$existing" != "1" ]; then
    createdb -U "$POSTGRES_USER" "$database"
  fi
' sh "$dagster_db"
