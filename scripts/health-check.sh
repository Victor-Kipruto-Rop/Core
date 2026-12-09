#!/usr/bin/env bash
set -euo pipefail

api_port="${API_PORT:-8000}"
dashboard_port="${DASHBOARD_PORT:-3000}"

curl --fail --silent --show-error "http://127.0.0.1:${api_port}/health"
printf '\n'
curl --fail --silent --show-error "http://127.0.0.1:${api_port}/health/live"
printf '\n'
curl --fail --silent --show-error "http://127.0.0.1:${api_port}/health/ready"
printf '\n'
curl --fail --silent --show-error "http://127.0.0.1:${api_port}/api/v1/version"
printf '\n'
curl --fail --silent --show-error "http://127.0.0.1:${dashboard_port}/" >/dev/null
printf 'Dashboard reachable on port %s\n' "$dashboard_port"
