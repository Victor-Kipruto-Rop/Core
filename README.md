# Core: The Unified Data Platform

From data to intelligence.

Phase 01 provides the repository, development, application and infrastructure foundation for a modular DataOps and RAG platform.

## Architecture

- **Frontend:** Next.js App Router, React, TypeScript and Tailwind CSS.
- **Backend:** FastAPI with Pydantic settings and shared Python workspace packages.
- **Local data:** PostgreSQL, Redis, MinIO and Qdrant.
- **Package management:** `uv` for Python and `pnpm` for JavaScript.
- **Infrastructure:** Docker Compose with isolated internal and frontend networks.
- **Future boundaries:** Dagster, Airbyte, dlt, Celery, Polars, DuckDB, observability and Kubernetes remain planned.

See the [dashboard frontend guides](docs/frontend/README.md),
[architecture decisions](docs/architecture/decisions/), [flowcharts](flowcharts/README.md)
and [implementation roadmap](docs/implementation/README.md). See the
[Core brand guide](docs/branding/README.md) for identity, generated assets,
compatibility boundaries and the external rollout checklist.

## Repository layout

```text
apps/api                 FastAPI application
apps/dashboard           Next.js workspace dashboard
apps/marketing           Next.js public marketing site
packages/shared          Shared Python utilities
packages/schemas         Shared API schemas
packages/ui              Shared CSS design tokens consumed by the dashboard
infrastructure/          Infrastructure boundaries
services/                Future service boundaries
connectors/              Future connector boundaries
docs/                    Architecture, runbooks and implementation plans
flowcharts/              Mermaid source and rendered previews
scripts/                 Reproducible development automation
```

## Requirements

- Linux, macOS or WSL2
- Python 3.12–3.14
- `uv 0.9+`
- Node.js 22+
- pnpm 10+
- Docker Engine and Docker Compose v2

Install a supported Python and Node.js release, then install [uv](https://docs.astral.sh/uv/getting-started/installation/), [pnpm](https://pnpm.io/installation/) and [Docker Engine with Compose](https://docs.docker.com/engine/install/) for your operating system. On Linux and macOS, the official uv and pinned pnpm installers are:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION=10.27.0 sh -
```

Open a new shell and verify `python3 --version`, `uv --version`, `node --version`, `pnpm --version` and `docker compose version`. The project uses Python 3.12 for its local virtual environment when available; `uv sync` can install a compatible interpreter. Docker daemon access is required for the infrastructure commands.

## Quick start

```bash
cp .env.example .env
make bootstrap
make up
make dev
```

`make up` starts infrastructure through the `infrastructure` profile. `make dev` starts infrastructure and both applications from source.
`make bootstrap` installs pre-commit hooks when Git metadata is present. Stop the host-side development processes with Ctrl+C; use `make down` to stop containers without removing volumes.

## Service URLs

| Service                      | URL                        |
| ---------------------------- | -------------------------- |
| Dashboard                    | http://localhost:3000      |
| Marketing site (development) | http://localhost:3002      |
| API                          | http://localhost:8000      |
| OpenAPI                      | http://localhost:8000/docs |
| PostgreSQL                   | localhost:5432             |
| Redis                        | localhost:6379             |
| MinIO API                    | http://localhost:9000      |
| MinIO Console                | http://localhost:9001      |
| Qdrant                       | http://localhost:6333      |

Infrastructure ports bind to `127.0.0.1`. Override host ports with variables in `.env`.
The dashboard host port defaults to 3000 and can be changed with `DASHBOARD_PORT`.

## Commands

```bash
make help
make install
make health
make lint
make format
make typecheck
make test
make test-unit
make test-integration
make test-e2e
make build
make check
make clean
```

Direct equivalents:

```bash
uv sync --locked --all-packages
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run pyright

pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
docker compose config
```

## Environment

Copy `.env.example` to `.env` and change credentials. Development defaults are intentional local-only defaults. Production startup rejects insecure PostgreSQL and object-storage secrets and requires debug mode to be disabled. Do not commit `.env` or real credentials.

## Verification

```bash
curl --fail http://localhost:8000/health
curl --fail http://localhost:8000/health/live
curl --fail http://localhost:8000/health/ready
curl --fail http://localhost:8000/api/v1/version
docker compose ps
```

The readiness endpoint checks real PostgreSQL, Redis, MinIO and Qdrant connectivity. The liveness endpoint reports process health without downstream dependency checks.
Readiness returns HTTP 503 and dependency details when a service is unavailable. The dashboard displays that degraded state and offers a retry action.

## Troubleshooting

See [local development](docs/runbooks/local-development.md), [environment configuration](docs/runbooks/environment-configuration.md), [service health](docs/runbooks/service-health.md), [troubleshooting](docs/runbooks/troubleshooting.md), [dashboard](docs/runbooks/dashboard.md) and [development reset](docs/runbooks/development-reset.md).

## Repository governance

- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Agent instructions](AGENTS.md)
- [Changelog](CHANGELOG.md)

No software license has been selected. The license remains undecided until explicitly adopted.
