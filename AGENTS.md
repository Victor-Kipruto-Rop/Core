# AGENTS.md

## Project vision

Build a secure, modular, multi-tenant DataOps and RAG platform from Phase 01 foundations. Implement only the scope of the active phase.

## Architecture

- Existing architecture diagrams and ADRs are primary architectural sources.
- `apps/api` owns the FastAPI application.
- `apps/dashboard` owns the Next.js application.
- `packages/shared` contains reusable Python utilities.
- `packages/schemas` contains shared API schemas.
- `services/` and `connectors/` are future boundaries, not implemented microservices.

## Required before changes

1. Inspect the repository and preserve existing user modifications and Git history.
2. Read relevant flowcharts and architecture decisions.
3. Read the active phase specification and acceptance criteria.
4. Preserve working functionality and avoid recreating functioning components.
5. Update implementation status and architecture documentation.

## Package management

- Use `uv` and `uv.lock` for Python.
- Use `pnpm` and `pnpm-lock.yaml` for JavaScript.
- Pin dependencies and do not add packages without a consumer.
- Run workspace packages through their declared entry points.

## Development commands

Use `make help` for supported automation. Core direct commands are `uv sync --locked --all-packages`, `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run pyright`, `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `docker compose config`.

## Coding standards

- Python: explicit public types, Ruff formatting, Pyright and focused pytest tests.
- TypeScript: strict mode, ESLint, Prettier and no ignored compiler errors.
- Keep modules small and boundaries clear.
- Do not use `any` or suppress errors except with a documented necessity.
- Do not hardcode secrets or log request payloads.

## Testing and verification

Implement automated tests for changed behavior. Run the smallest relevant verification command, then the applicable broader suite. Integration tests must use real isolated infrastructure and must report unavailable dependencies explicitly.

## Security

- Never commit real secrets or private keys.
- Keep backend credentials out of frontend environment variables.
- Bind local infrastructure to localhost.
- Preserve non-root container users and internal network isolation.
- Authentication, RBAC, tenant isolation, credential encryption and audit logging are future work unless the active phase explicitly implements them.

## Documentation

- Record significant technical decisions in ADRs.
- Update Mermaid sources and Markdown previews.
- Update implementation tracker and phase completion reports.
- Document blockers and exact verification evidence.

## Database and API conventions

- Use migrations for database schema changes.
- API paths use versioned `/api/v1` namespaces for future domain APIs.
- Keep health and version endpoints stable.
- Standard API errors include a machine-readable error type and correlation ID.

## Frontend conventions

- Connect UI functionality to real backend APIs.
- Centralize API and environment configuration.
- Keep loading, error and retry states real and accessible.
- Phase 04 owns full navigation and reusable dashboard components.

## Logging and observability

- JSON logs outside development, human-readable logs locally.
- UTC timestamps and correlation IDs are required.
- Redact secrets and do not log payloads by default.
- Do not claim OpenTelemetry, Loki or dashboards exist until implemented.

## Multi-tenancy

Do not design fake tenant behavior in Phase 01. Preserve explicit service boundaries and plan tenant isolation without implementing domain data models.

## Phase execution rules

1. Avoid implementing unrelated future phases.
2. Do not use mock implementations in production paths.
3. Execute available verification commands.
4. Never claim unverified functionality is complete.
5. Report unresolved blockers precisely.
6. Ordinary reset operations must preserve persistent volumes.
7. Require explicit confirmation for volume or resource deletion.

## Definition of done

Implementation is complete only after code is persistent, relevant tests pass, quality checks pass where tooling is available, documentation reflects actual behavior and verification evidence is recorded.
