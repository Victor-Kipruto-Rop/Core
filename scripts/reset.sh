#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

printf 'This removes containers and persistent database/object-storage volumes. Type RESET to continue: '
read -r confirmation
if [[ "$confirmation" != "RESET" ]]; then
  printf 'Reset cancelled.\n'
  exit 0
fi

docker compose --profile infrastructure --profile full down -v
printf 'Development resources reset.\n'
