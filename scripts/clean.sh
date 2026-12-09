#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

rm -rf apps/dashboard/.next apps/dashboard/coverage coverage .pytest_cache .ruff_cache
find . -type d -name "__pycache__" -prune -exec rm -rf {} +
printf 'Generated build and test artifacts removed; persistent Docker volumes were preserved.\n'
