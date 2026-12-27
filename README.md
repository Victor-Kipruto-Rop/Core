<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/dashboard/public/branding/core-logo-white.svg">
    <source media="(prefers-color-scheme: light)" srcset="apps/dashboard/public/branding/core-logo-black.svg">
    <img src="apps/dashboard/public/branding/core-logo-black.svg" alt="Core logo" width="88">
  </picture>

  # Core — Unified Data Platform

  **Connect data. Build reliable pipelines. Turn trusted data into intelligence.**

  Core is a modular, workspace-scoped DataOps and retrieval-augmented generation
  (RAG) platform for data engineers, analytics teams and developers.
  It brings ingestion, orchestration, data quality, governance, observability
  and knowledge retrieval into one console.

  [How it works](#how-core-works) · [Visual walkthrough](#visual-walkthrough) · [Capabilities](#capabilities) · [Quick start](#quick-start) · [Architecture](#technical-architecture) · [Release readiness](#release-readiness)
</div>

> **Release status:** pre-production pilot candidate. Substantial backend and UI
> functionality has been implemented and exercised in isolated local environments.
> Remote staging, complete Docker/CI verification, provider acceptance and
> production release approval remain open. The public demo mode is a simulation,
> not a hosted service or proof of production availability.

![Core workspace overview displaying sources, pipelines, datasets, activity and audit records from the actual local browser demo](docs/frontend/screenshots/readme/01-demo-overview.png)

*Workspace overview in Core's interactive demonstration. Data and actions in
`/demo` are simulated and stored in the browser, not a real customer workspace.*

## How Core works

Core is intended to make the journey from a raw record or document to a usable,
traceable output easier to operate and audit. The two main workflows have
different execution paths but share identity, workspace authorization,
credentials, persisted metadata and operational visibility.

```mermaid
flowchart TD
    U["User signs in and selects workspace"] --> A["Workspace authorization and optional onboarding"]
    A --> S["Data sources: files, APIs, databases, object storage"]
    A --> K["Knowledge base: approved documents"]

    S --> X["Discover schema, bounded preview, extract"]
    X --> B["Private raw objects / Bronze manifests"]
    B --> P["Publish and execute versioned pipeline"]
    P --> T["Transform and validate records"]
    T -->|Valid| D["Publish dataset version"]
    T -->|Invalid| Q["Quarantine and review"]
    D --> C["Catalog, lineage and authorized export"]

    K --> I["Extract text, chunk and embed"]
    I --> V["Workspace-scoped vector index"]
    V --> H["Hybrid retrieval and permission checks"]
    H -->|Sufficient evidence| R["Answer with citations if model is authorized"]
    H -->|No acceptable evidence| N["Abstain"]

    P --> O["Runs, logs, alerts and audit evidence"]
    Q --> O
    R --> O
```

**Data engineering:** configure a source with workspace-scoped credentials,
test or preview supported input, extract into a private raw store, run an
immutable published pipeline, validate outputs and quarantine invalid records.
Approved data can be published as a versioned dataset, catalogued and exported
through an authorized target.

**Knowledge retrieval:** upload supported documents to a knowledge base,
index chunks, retrieve evidence under the caller's workspace permissions, and
optionally generate a cited answer. AI setup is optional: non-model-dependent
work remains usable without a generation provider.

## Visual walkthrough

### 1. Secure workspace entry

![Core sign-in, dark desktop: single-column form, no enclosing card](docs/frontend/screenshots/readme/auth-login-desktop-dark.png)

Core delegates credential validation, email verification, authenticator MFA
and password recovery to Keycloak. The dashboard uses an opaque server-side
session; workspace permissions are enforced by the backend. The same
single-column authentication design covers registration and recovery
([mobile registration preview](docs/frontend/screenshots/readme/auth-registration-mobile-light.png)).

### 2. Configure a source and design a pipeline

![Core source wizard configured with a synthetic orders endpoint, clearly labelled browser-only demonstration metadata](docs/frontend/screenshots/readme/02-source-wizard.png)

Discover source capabilities, configure and preview input, then create a pipeline
definition using the available task catalog. A published pipeline version
remains immutable; a later draft can be reviewed independently.

![Visual pipeline builder and a sample Orders to analytics pipeline in simulation mode](docs/frontend/screenshots/readme/04-pipeline-builder.png)

### 3. Inspect execution and data assets

![Simulated pipeline run records in Core](docs/frontend/screenshots/readme/05-pipeline-runs.png)

Review runs and failures, inspect data asset metadata and lineage, and surface
operational events. The screenshots above exercise the actual interactive
browser demo, using independent example interactions rather than a linked
live ingestion run. The real API and worker execution paths require the
authenticated platform.

[Full step-by-step demo gallery](docs/frontend/README_WALKTHROUGH.md) ·
[Local orchestration implementation and evidence](docs/implementation/PHASE_06_ORCHESTRATION.md)

### 4. Retrieve evidence and generate a cited answer

![Historical authenticated local acceptance: completed answer about a synthetic violet waiver date and its cited source](screenshots/phase13-real-ollama-cited-answer-complete.png)

This earlier authenticated local test used disposable synthetic documents,
MinIO upload, Ollama embeddings, Qdrant indexing and a local Ollama answer
model. The answer points to its document version and chunk. It is recorded
in the [Phase 12 indexing report](docs/implementation/PHASE_12_TEST_REPORT.md)
and [Phase 13 RAG report](docs/implementation/PHASE_13_TEST_REPORT.md).
The older dashboard navigation shown is historical; it is not a screenshot
of the latest draft.

## Capabilities

| Module | Implemented scope | Evidence / boundary |
| --- | --- | --- |
| Identity and workspace | OIDC/PKCE, email verification, MFA, recovery, standalone onboarding, invitations, roles and credential access | Local synthetic authentication and authorization tests; remote staging open |
| Ingestion | REST, GraphQL, files, PostgreSQL, MySQL, MongoDB, S3-compatible storage, RSS, inbound webhooks, Google Drive adapter | Capability-specific preview/extraction; MySQL/MongoDB Docker checks and live Drive/S3/R2 acceptance remain open |
| Orchestration | Versioned DAGs, Celery dispatch, Dagster execution, scheduling, retries and run history | Prior single-host local execution evidence; current pilot worker and scheduler verification pending |
| Processing and quality | Typed transformations, validation rules, valid/quarantine outputs and persisted run records | [Phase 07 processing](docs/implementation/PHASE_07_PROCESSING.md) |
| Data management | Dataset versions, catalog, glossary, quality, lineage, storage connection and export workflows | Backend-backed paths and local tests; coordinated staging paths pending |
| Knowledge and AI | Documents, embedding and vector index management, hybrid retrieval, citations, conversations, evaluations and optional workspace-owned AI keys | Local Ollama/Qdrant acceptance; external Claude, Gemini and OpenAI API projects require separate authorization and verification |
| Operations | Logs, traces, service health, alerts, notifications and audit workflows | Local API/UI coverage; deployed monitoring, failure/retry and load acceptance pending |

Storage sources, platform-managed raw persistence and explicit workspace-bucket
exports are distinct operations. Selecting a workspace default storage
connection does not redirect Bronze ingestion writes. The AI API credential
path is not consumer ChatGPT/Codex, Claude or Gemini subscription linking.
[Workspace AI setup](docs/runbooks/workspace-ai-provider.md) explains the
authorization and billing boundaries.

## Quick start

### Explore the browser-only demo

With Node.js 22.14+ and the repository-pinned pnpm 10.27.0 installed:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000/demo](http://localhost:3000/demo). No Docker,
provider account, login or real credentials are required to explore the
browser-only demo. Example actions do not execute real connectors, pipelines
or AI requests.

### Run the local platform

For real local development use Linux, macOS or WSL2 with Python 3.12–3.14,
`uv`, Node.js 22.14+, pnpm 10.27.0, Docker Engine and Docker Compose v2.
Use an isolated development environment, not a production server.

```bash
cp .env.example .env
make bootstrap
make up
make db-upgrade
make dev
```

Follow [local development](docs/runbooks/local-development.md) and
[environment configuration](docs/runbooks/environment-configuration.md) for
complete identity, storage, worker and credential settings.
Run the additional worker/scheduler and monitoring services as documented
for your chosen topology. Use `make down` to stop the Compose services;
ordinary shutdown preserves named volumes. Never commit `.env` or real credentials.

| Local service | Default address |
| --- | --- |
| Dashboard | http://localhost:3000 |
| API / OpenAPI | http://localhost:8000 / http://localhost:8000/docs |
| Keycloak | http://localhost:8080 |
| PostgreSQL | localhost:5432 |
| Redis | localhost:6379 |
| MinIO API / Console | http://localhost:9000 / http://localhost:9001 |
| Qdrant | http://localhost:6333 |

Infrastructure ports bind to loopback by default. The selected Compose profile
and environment determine which services run.

## Technical architecture

| Layer | Technology |
| --- | --- |
| Web console | Next.js, React, TypeScript, Tailwind CSS, React Flow |
| API and contracts | Python, FastAPI, Pydantic, shared workspace packages |
| Identity | Keycloak, OIDC with PKCE; server-side Redis sessions |
| Metadata and persistence | PostgreSQL, Alembic |
| Processing and scheduling | Celery workers and Beat, Dagster, Polars, DuckDB |
| Storage and retrieval | MinIO / S3-compatible raw store, Qdrant, local/provider models |
| Observability | OpenTelemetry, Prometheus, Grafana, Loki, Tempo, Alertmanager |
| Packaging | uv, pnpm, Docker Compose |

See the [architecture decisions](docs/architecture/decisions/),
[pipeline execution diagrams](flowcharts/03-pipeline-execution.md),
[system architecture](flowcharts/01-system-architecture.md) and
[full flowchart catalog](flowcharts/README.md) for implementation boundaries.
Multi-host dispatch and deployment must be validated for the selected topology;
the above technologies do not imply that production services are running.

<details>
<summary>Repository structure</summary>

```text
apps/api/          FastAPI application and backend modules
apps/dashboard/    Next.js application and browser demo
packages/          Shared Python and UI packages
infrastructure/    Service and identity configuration
connectors/        Connector boundaries
services/          Service boundaries
migrations/        Alembic migrations
flowcharts/        Mermaid architecture and flow diagrams
docs/              Architecture, test reports and runbooks
scripts/           Development and release verification automation
```

</details>

## Release readiness

Current pilot work is tracked in [release candidate #55](https://github.com/Victor-Kipruto-Rop/Core/pull/55)
and [release issues #56–65](https://github.com/Victor-Kipruto-Rop/Core/issues).
The [authentication redesign #66](https://github.com/Victor-Kipruto-Rop/Core/pull/66)
was integrated into the pilot candidate at `6fb690a4a4fd797bfbb2349686b1a68db0551e09`;
main remains unmerged. The current candidate requires its own release evidence.

- **Local regression evidence:** 608 backend tests passed with 72.04% coverage
  on the earlier candidate `9616ba5cc89374a9e39ff8903a0ea8d4d3392b2e`.
  Four infrastructure checks passed separately; five Docker fixture tests
  remain to be executed. See [#56](https://github.com/Victor-Kipruto-Rop/Core/issues/56).
- **Remaining gates:** exact container builds and scans, hosted verification,
  isolated staging identity/permissions, authorized providers, worker/scheduler
  execution, performance, coordinated backup/restore and release approval.
- **Design evidence:** auth branch passed 244 dashboard tests (two skipped),
  linting, type checking, production build and local browser layout checks.
  The merge tree matches that reviewed branch; this does not replace the
  exact-candidate full Docker, hosted and staging checks.

```bash
make lint
make format
make typecheck
make test
make test-integration
make test-e2e
pnpm build
docker compose config
```

`make health` checks local process/dependency health. A green liveness result
does not establish database or other dependencies are ready. Review
[release gate](docs/runbooks/RELEASE_GATE.md), [service health](docs/runbooks/service-health.md)
and [backup and restore](docs/runbooks/BACKUP_AND_RESTORE.md) before deployment.

## Documentation and governance

- [Implementation roadmap and test reports](docs/implementation/README.md)
- [Frontend development, architecture and accessibility](docs/frontend/README.md)
- [Operator runbooks](docs/runbooks/README.md)
- [Troubleshooting](docs/runbooks/troubleshooting.md)
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Agent instructions](AGENTS.md) · [Changelog](CHANGELOG.md)
- [Brand guide](docs/branding/README.md)

No software license has been selected. Licensing remains undecided until
explicitly adopted.
