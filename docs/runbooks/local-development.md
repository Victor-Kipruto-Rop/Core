# Local development

## Prerequisites

Install Python 3.12+, uv, Node.js 22+, pnpm 10+, Docker Engine and Docker Compose v2. Verify with `make help` or `scripts/check-prerequisites.sh`.

## Start

```bash
cp .env.example .env
make bootstrap
make up
make dev
```

The API is available at `http://localhost:8000` and the dashboard at
`http://localhost:${DASHBOARD_PORT:-3000}`. `make up` starts infrastructure
only. The running dashboard's browser-visible origin must be allowed by the
Keycloak dashboard client; the checked-in development realm allows ports 3000
and 3001.

The dashboard API proxy runs server-side. In Docker Compose it connects to
`http://api:8000` using the internal service network; host-based development
uses `http://localhost:8000`. Do not expose access tokens or put API credentials
in `NEXT_PUBLIC_*` variables.

## Containers and logs

```bash
make ps
make logs
docker compose --profile full ps
```

## Stop

```bash
make down
```

Ordinary shutdown preserves named volumes.
