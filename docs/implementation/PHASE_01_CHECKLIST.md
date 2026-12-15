# Phase 01 Repository Checklist

**Status: IN_PROGRESS — local runtime and recovery gates pass; remote CI, container vulnerability scanning, authenticated browser acceptance, accessibility, and performance gates remain open.**

Every item uses `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED`, or `VERIFIED`. Only `VERIFIED` counts toward completion.

## Repository and monorepo

| Requirement | Status | Evidence |
|---|---|---|
| Git repository and origin configured | VERIFIED | `git status --short --branch` reports `main...origin/main`; origin points to `Victor-Kipruto-Rop/Core`. |
| Core naming and `.gitignore`/`.gitattributes`/`.editorconfig` | VERIFIED | Repository root contains the governance and editor configuration files. |
| uv/pnpm monorepos and shared packages | VERIFIED | Root and workspace manifests plus `uv.lock` and `pnpm-lock.yaml` are present. |
| Package boundaries and future-phase boundaries documented | VERIFIED | [AGENTS.md](/home/kipruto/Desktop/projects/data-platform/AGENTS.md), [ADR-001](/home/kipruto/Desktop/projects/data-platform/docs/architecture/decisions/ADR-001-monorepo-architecture.md), and [monorepo flowchart](/home/kipruto/Desktop/projects/data-platform/flowcharts/06-monorepo-architecture.md). |

## Python and backend

| Requirement | Status | Evidence |
|---|---|---|
| Python 3.12 workspace | VERIFIED | Python 3.12.16; `uv sync --locked --all-packages` passed. |
| FastAPI application and versioned routes | VERIFIED | Live API on port 8000; `/health`, `/health/live`, `/health/ready`, `/api/v1/version`, and OpenAPI are reachable. |
| Health/readiness implementation | VERIFIED | Live readiness returned PostgreSQL, Redis, MinIO and Qdrant healthy. |
| Logging, correlation IDs and standard errors | VERIFIED | ASGI and live request evidence plus source implementation. |
| Backend quality suite | VERIFIED | On 2026-12-14, `uv run pytest` passed 607 tests with 25 explicit host-infrastructure skips and reached 70.16% coverage against the 70% threshold. The separate Compose integration suite passed 8/8. Repository Ruff check, format check, and Pyright passed; Pyright reported zero diagnostics. |

## Frontend

| Requirement | Status | Evidence |
|---|---|---|
| Next.js/TypeScript application | VERIFIED | Next.js 15.5.29 production build passed and generated 19 static/dynamic routes. |
| Shared UI and API integration | VERIFIED | On 2026-12-14, the full Vitest suite passed 162/162 across 38 files after the readiness panel and bounded async query waits were added. Lint and typecheck passed. |
| Loading, error, retry and responsive foundations | VERIFIED | Dashboard unit tests and live dashboard root reached HTTP 200. |

## Infrastructure

| Requirement | Status | Evidence |
|---|---|---|
| PostgreSQL live | VERIFIED | Core container healthy; live readiness probe passed. |
| Redis live | VERIFIED | Core container healthy; live readiness probe passed. |
| MinIO live | VERIFIED | Core container healthy; live readiness probe passed; integration storage operations passed. |
| Qdrant live | VERIFIED | Core container healthy; live readiness probe passed; isolated collection operations passed. |
| Docker networking and localhost bindings | VERIFIED | `docker compose config -q` passed; infrastructure publishes only loopback ports. |
| Persistent named volumes | VERIFIED | Compose exposes named PostgreSQL, Redis, MinIO and Qdrant volumes; live containers are running. |
| Dependency recovery | VERIFIED | PostgreSQL fault/recovery previously produced readiness 503 to 200; Redis, MinIO, and Qdrant sentinels survived service restarts; API readiness recovered after 38.3s and dashboard returned HTTP 200 after 2.8s. |

## Environment and automation

| Requirement | Status | Evidence |
|---|---|---|
| `.env.example` and typed configuration | VERIFIED | Environment template exists; settings validation and startup tests pass. |
| Development defaults and production rejection | VERIFIED | Settings tests and startup code reject insecure production configuration. |
| Make/bootstrap/install/health/build automation | VERIFIED | `make health`, lock sync/install, integration, build and pre-commit commands executed successfully. |
| Pre-commit hooks | VERIFIED | All configured hooks passed across all files. |
| Secret/private-key checks | VERIFIED | Pre-commit checks passed. The current-tree Gitleaks 8.30.1 scan reviewed 357,084,786 bytes and reported 20 redacted candidates: six in the ignored root `.env` (including two OpenAI-key-pattern matches), source/test matches, and generated `.next` artifacts including two private-key-pattern matches. Source/test matches were reviewed as runtime error text and synthetic test signing secrets; no committed credential was confirmed. No secret values were copied into evidence. |

## CI and quality gates

| Requirement | Status | Evidence |
|---|---|---|
| CI workflow present | VERIFIED | `.github/workflows/ci.yml` and security workflow are present and Compose-valid. |
| Dependency caching and frozen installs | IMPLEMENTED | Workflow contains setup/cache and frozen install steps. |
| Remote CI execution | BLOCKED | The 2026-12-14 CI, Security, and Docker Build runs on `e22907a` each show a GitHub annotation that the job was not started because the account is locked due to a billing issue. No pull-request runs exist. |
| Docker image build | VERIFIED | A prior local `docker compose --profile full build api dashboard keycloak` completed successfully. A fresh repeat is pending: the dashboard dependency layer timed out fetching `@img/sharp-linux-x64` from npm. |

## Documentation and architecture

| Requirement | Status | Evidence |
|---|---|---|
| Architecture and ADRs | VERIFIED | Existing architecture sources and ADR-001 onward are present. |
| Mermaid sources/previews | VERIFIED | Mermaid CLI 12.2.0 parsed and rendered all 78 `.mmd` diagrams to nonempty SVGs. A parity check confirmed all 78 Markdown previews match their sources. One sequence-diagram punctuation error and one preview-spacing mismatch were corrected and revalidated. |
| Master roadmap and tracker | VERIFIED | Roadmap and implementation tracker are present and updated. |
| Phase 01 test report and completion report | VERIFIED | Current test report and completion report record the latest verification results and remaining blockers. |

## Live browser and API acceptance

| Requirement | Status | Evidence |
|---|---|---|
| Public frontend desktop/mobile smoke | VERIFIED | Real Chromium page at 1440x900 and 390x844; no horizontal overflow. First keyboard focus lands on "Skip to content." |
| Browser-to-API connectivity | VERIFIED | From `http://localhost:3000`, browser fetch to `http://localhost:8000/health/ready` returned HTTP 200 and all four dependencies healthy. Using `127.0.0.1` for the frontend origin is not in the configured CORS allowlist. |
| Live OpenAPI documentation | VERIFIED | Swagger UI loaded at `/docs` in the browser. |
| Authenticated workspace/dashboard acceptance | IN_PROGRESS | A disposable local Keycloak account completed real OIDC session issuance, workspace creation, owner onboarding, and navigation to the authenticated overview on 2026-12-14. Chromium desktop/mobile views had no horizontal overflow and passed Axe WCAG 2 A/AA and 2.1 AA scans. Authenticated loading/error/retry and screen-reader workflows still need acceptance. The test account and workspace remain for authorized cleanup. |
| Degraded-readiness UI/screenshots | BLOCKED | The files named `phase01-degraded-*` show the normal unauthenticated sign-in page; the mobile degraded image is byte-identical to the healthy image. They are not valid degraded-state evidence. |
| Full keyboard and screen-reader acceptance | IN_PROGRESS | Three focused Chromium E2E checks passed: accessible sign-in, mobile workspace navigation with axe, and keyboard command search. Full keyboard workflows and spoken announcements remain untested. |

## Security, performance, and repository policy gates

| Requirement | Status | Evidence |
|---|---|---|
| Production JavaScript dependency audit | VERIFIED | `pnpm audit --prod`: no known vulnerabilities. |
| Python dependency vulnerability audit | VERIFIED | After updating Dagster and its plugins to 1.13.1/0.29.1, filelock to 4.2.1, FastAPI/Starlette to 0.133.0/1.3.1, and compatible LiteLLM/Boto3 pins, `uvx --from pip-audit==2.10.1 pip-audit --path .venv --format json` reported no known vulnerabilities. `uv lock --check` and `uv sync --locked --all-packages` passed. |
| Container vulnerability scan | BLOCKED | Trivy 0.67.2 again failed to download its vulnerability database: the 148.14 MiB database request to `mirror.gcr.io` timed out after five minutes. No API or dashboard image report was produced. |
| Performance baseline | IN_PROGRESS | The test report records 20-sample API health/readiness/dashboard latency, per-service direct probe p50/p95 values, host capacity, container usage, image build/startup timing, and individual restart recovery. A four-sample resource check found the shared host busy (39–52% CPU idle, run queue 3–15, and service CPU spikes), so it is not a valid idle baseline. |
| Pull-request validation and branch protection | BLOCKED | No PR workflow runs exist; GitHub reports `main` is not protected. The current commit has no successful remote check evidence. |

## Current acceptance tally

| Metric | Result |
|---|---|
| Mandatory checklist items verified | 35 of 43 |
| Verified completion | 81.4% |
| Remaining non-verified items | 8: 3 in progress, 1 implemented but not verified, and 4 blocked |

## Final lock

Phase 01 remains incomplete until every mandatory item is `VERIFIED`, remote CI and branch policy are accepted, the container vulnerability scan succeeds, and the remaining authenticated browser, accessibility, and controlled idle-performance evidence is complete. The Python coverage gate and Mermaid parsing/rendering/source-preview checks are verified.
