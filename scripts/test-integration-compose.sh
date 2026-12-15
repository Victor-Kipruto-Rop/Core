#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
site_packages="$repo_root/.venv/lib/python3.12/site-packages"

if [[ ! -d "$site_packages/pytest" ]]; then
  echo "Project pytest dependencies are missing; run 'uv sync' first." >&2
  exit 1
fi

docker compose --profile full run --rm --no-deps \
  --volume "$repo_root:/workspace" \
  --volume /dev/null:/workspace/.env:ro \
  --env APP_ENV=testing \
  --env REQUIRE_INFRASTRUCTURE=1 \
  --env PYTHONDONTWRITEBYTECODE=1 \
  --env PYTHONPATH=/workspace/apps/api/src:/workspace/packages/shared/src:/workspace/packages/schemas/src:/workspace/packages/authentication/src:/workspace/.venv/lib/python3.12/site-packages \
  --env MYSQL_HOST=mysql \
  --env MONGODB_HOST=mongodb \
  api python -m pytest \
  -o addopts= -p no:cacheprovider -rs /workspace/tests/integration -m integration
