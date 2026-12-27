#!/usr/bin/env bash
# Execute only in a fresh, dedicated non-production Docker VM.
set -euo pipefail
usage() {
  echo "Usage: $0 --isolated-vm <reviewed-commit-sha>" >&2
  echo "Requires a dedicated local Docker engine labeled core.environment=release-fixtures." >&2
}
[[ $# -eq 2 && "$1" == "--isolated-vm" && "$2" =~ ^[0-9a-f]{40}$ ]] || { usage; exit 2; }
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ "$(git rev-parse HEAD)" == "$2" ]] || { echo "Checkout does not match reviewed commit." >&2; exit 1; }
status="$(git status --porcelain)"
[[ -z "$status" ]] || { echo "Checkout must be clean." >&2; exit 1; }
[[ ! -e .env ]] || { echo "Use a fresh checkout without a .env file." >&2; exit 1; }
[[ "$(uname -s)" == Linux ]] || { echo "Use a dedicated Linux VM." >&2; exit 1; }
for name in docker python3 uv; do command -v "$name" >/dev/null || { echo "Missing $name." >&2; exit 1; }; done

# A dedicated daemon must be explicitly labeled and have no pre-existing containers or volumes.
# Do not honor Docker context/host, Compose environment, or cloud-provider credentials.
clean=(env -i "PATH=$PATH" "HOME=$HOME" "LANG=C.UTF-8")
docker=("${clean[@]}" docker --host unix:///var/run/docker.sock)
labels="$("${docker[@]}" info --format '{{json .Labels}}')"
python3 - "$labels" <<'PY'
import json, sys
if "core.environment=release-fixtures" not in (json.loads(sys.argv[1]) or []):
    raise SystemExit("Unconfirmed fixture engine")
PY
containers="$("${docker[@]}" ps -aq)"
volumes="$("${docker[@]}" volume ls -q)"
if [[ -n "$containers" || -n "$volumes" ]]; then
  echo "Fixture daemon is not empty. Refusing to modify an existing environment." >&2
  exit 1
fi

umask 077
work=$(mktemp -d)
project="core-fixture-$(python3 -c 'import secrets;print(secrets.token_hex(6))')"
envfile="$work/fixture.env"
python3 - "$envfile" <<'PY'
import pathlib, secrets, socket, sys
names = ("POSTGRES_PORT", "REDIS_PORT", "MYSQL_PORT", "MONGODB_PORT",
         "S3_PORT", "S3_CONSOLE_PORT", "QDRANT_PORT", "QDRANT_GRPC_PORT")
sockets = []
try:
    ports = {}
    for name in names:
        sock = socket.socket()
        sockets.append(sock)
        sock.bind(("127.0.0.1", 0))
        ports[name] = sock.getsockname()[1]
    password = lambda: secrets.token_hex(24)
    values = dict(ports, APP_ENV="testing", POSTGRES_DB="core_fixture",
                  POSTGRES_USER="core_fixture", POSTGRES_PASSWORD=password(),
                  MYSQL_DATABASE="core_fixture", MYSQL_USER="core_fixture",
                  MYSQL_PASSWORD=password(), MYSQL_ROOT_PASSWORD=password(),
                  MONGODB_DATABASE="core_fixture", MONGODB_USER="core_fixture",
                  MONGODB_PASSWORD=password(), S3_ACCESS_KEY="corefixture",
                  S3_SECRET_KEY=password(), S3_BUCKET="core-fixture",
                  DATABASE_POOL_SIZE=0)
    values.update(
        DATABASE_URL=f"postgresql+asyncpg://core_fixture:{values['POSTGRES_PASSWORD']}@127.0.0.1:{ports['POSTGRES_PORT']}/core_fixture",
        REDIS_URL=f"redis://127.0.0.1:{ports['REDIS_PORT']}/0",
        PHASE12_REDIS_URL=f"redis://127.0.0.1:{ports['REDIS_PORT']}/14",
        QDRANT_URL=f"http://127.0.0.1:{ports['QDRANT_PORT']}",
        S3_ENDPOINT_URL=f"http://127.0.0.1:{ports['S3_PORT']}",
        MYSQL_HOST="127.0.0.1", MONGODB_HOST="127.0.0.1",
        NO_PROXY="127.0.0.1,localhost,::1",
        REQUIRE_INFRASTRUCTURE=1, RUN_PHASE12_VECTOR_ACCEPTANCE=1,
        RUN_PHASE13_RAG_ACCEPTANCE=1, RUN_MONITORING_RBAC_ACCEPTANCE=1,
        RUN_CATALOG_RBAC_ACCEPTANCE=1,
    )
    values["PHASE14_TEST_DATABASE_URL"] = values["DATABASE_URL"].rsplit("/", 1)[0] + "/phase14_test"
    pathlib.Path(sys.argv[1]).write_text("".join(f"{k}={v}\n" for k, v in values.items()))
finally:
    for sock in sockets:
        sock.close()
PY
dc=("${docker[@]}" compose --project-name "$project" --env-file "$envfile" --file "$PWD/docker-compose.yml")
started=0
cleanup() {
  local result=$?
  if (( started )); then
    if ! "${dc[@]}" down; then
      echo "Could not stop fixture project $project; check it in the dedicated VM." >&2
      result=1
    fi
    echo "Named fixture volumes retained under project $project."
  fi
  rm -f "$envfile"
  rmdir "$work" 2>/dev/null || true
  exit "$result"
}
trap cleanup EXIT

# Host test process uses only generated local settings, never the caller's .env or secrets.
"${clean[@]}" uv sync --locked --all-packages
"${dc[@]}" config --quiet
started=1
"${dc[@]}" up -d --build --wait --wait-timeout 300 postgres redis mysql mongodb minio qdrant
# Phase14 acceptance requires a separate disposable database with this exact name.
"${dc[@]}" exec -T postgres createdb -U core_fixture phase14_test
run=("${clean[@]}" bash -c 'set -a; source "$1"; set +a; shift; exec "$@"' _ "$envfile")
"${run[@]}" uv run --locked alembic upgrade head
"${run[@]}" uv run --locked alembic check
"${run[@]}" bash -c 'export DATABASE_URL="$PHASE14_TEST_DATABASE_URL"; uv run --locked alembic upgrade head && uv run --locked alembic check'
"${run[@]}" uv run --locked pytest
echo "Fixture suite passed at reviewed commit $2."
echo "Hosted verification, image scans, and real staging checks are separate release gates."
