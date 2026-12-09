#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

uv sync --locked --all-packages
pnpm install --frozen-lockfile
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  uv run pre-commit install
else
  printf 'Git metadata is unavailable; pre-commit hook installation was skipped.\n' >&2
fi

printf 'Phase 01 dependencies installed.\n'
