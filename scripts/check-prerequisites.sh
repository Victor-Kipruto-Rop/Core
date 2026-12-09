#!/usr/bin/env bash
set -euo pipefail

missing=0
for command_name in python3 uv node pnpm docker curl git; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    printf 'Missing prerequisite: %s\n' "$command_name" >&2
    missing=1
  fi
done

if command -v docker >/dev/null 2>&1; then
  docker compose version >/dev/null 2>&1 || {
    printf 'Docker Compose v2 is required\n' >&2
    missing=1
  }
fi

exit "$missing"
