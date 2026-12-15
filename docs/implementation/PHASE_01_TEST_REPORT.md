# Phase 01 Test Report

**Status: IN_PROGRESS — local stack, recovery, integration, Python quality/coverage, frontend, and Mermaid gates pass; remote CI, container vulnerability scanning, authenticated failure/retry, screen-reader, degraded-state, and controlled idle-performance evidence remain open.**

## Current audit — 2026-12-14

Later local acceptance: the default `uv run pytest` run passed **607 tests**, reported **25 explicit host-infrastructure skips**, and reached **70.16% coverage**, above the required 70%. The separate real Compose integration suite passed **8/8**. `pnpm test` passed **162/162** tests across 38 files after the readiness panel, shared bounded async query wait, and storage hold test wait were added. Repository Ruff check and format, and the final Pyright rerun (zero diagnostics), passed. Three focused Chromium E2E checks passed for accessible sign-in, mobile workspace navigation/axe, and keyboard command search; the runner reused an already-running local server on port 3100, which returned HTTP 200. The earlier failures described below are retained as investigation history.

The final Pyright rerun passed with zero diagnostics, and `pnpm build` compiled and generated the production routes. A disposable local Keycloak account passed the real OIDC callback/session Chromium test. It then created a real workspace, completed owner onboarding, and reached the authenticated overview. Desktop 1440px and mobile 390px views had no horizontal overflow and passed Axe WCAG 2 A/AA and 2.1 AA checks; see `phase01-auth-healthy-desktop.png` and `phase01-auth-healthy-mobile.png` in the frontend screenshots directory. The synthetic account and workspace remain in the local stack because project rules require explicit confirmation before deletion. The new overview readiness panel has three focused tests covering healthy, degraded, and request-error retry states. This does not yet establish live degraded readiness, authenticated failure/retry, or screen-reader acceptance.

Direct dependency probes from the API container each passed 20/20 calls: PostgreSQL p50/p95 199.88/314.08 ms; Redis 10.31/15.33 ms; MinIO 46.17/70.84 ms; Qdrant 65.21/113.21 ms. Three earlier `docker stats --no-stream` samples taken five seconds apart showed roughly 350 MiB API, 66 MiB dashboard, 59 MiB PostgreSQL, 18 MiB Redis, 62 MiB MinIO, and 31 MiB Qdrant memory after the probes. A later four-sample attempt on the shared host still showed 39–52% CPU idle, a run queue of 3–15, and service CPU spikes (API 132.15%, dashboard 39.20%); it is not a controlled idle baseline. Host memory at that time showed 4.45 GB available of 13.74 GB and 6.35 GB swap in use.

Mermaid CLI 12.2.0 parsed and rendered all 78 repository `.mmd` files to nonempty temporary SVGs. A parity check verified that all 78 Markdown preview blocks match their sources. Gitleaks 8.30.1 scanned 357,084,786 bytes of the current tree and reported 20 redacted candidates: six in the ignored root `.env`, source/test matches, and generated `.next` artifacts including two private-key-pattern matches. The previously reviewed source/test matches were runtime error text and synthetic test signing secrets; no committed credential was confirmed. No secret values were copied into evidence. Trivy 0.67.2 again timed out downloading its 148.14 MiB database from `mirror.gcr.io` after five minutes, and produced no image reports.

The following paragraphs are an earlier investigation snapshot and are superseded by the current audit above. At that time, a full Python run had been stopped early and the frontend suite had one transient storage-holds failure; subsequent full Python and frontend runs passed as recorded above.

GitHub's 2026-12-14 CI, Security, and Docker Build runs on `e22907a` each annotate that the job did not start because the account is locked due to a billing issue. The branch-protection API returns `Branch not protected` for `main`; no PR runs exist. The current Trivy container scan still has no image result because its database download timed out. The Phase 01 checklist is now 35/43 verified. Mermaid parsing, rendering, and source/preview consistency are verified, so they are not open gates.

## Verified baseline

| Check | Result |
|---|---|
| Locked Python dependencies | `uv sync --locked --all-packages` passed. |
| Locked JavaScript dependencies | `pnpm install --frozen-lockfile` passed. |
| Python lint | `uv run ruff check .` passed. |
| Python format | `uv run ruff format --check .` passed. |
| Python typecheck | `uv run pyright` passed with zero diagnostics. |
| Python suite | Latest: `uv run pytest` passed 607 tests, skipped 25 host-infrastructure tests, and measured 70.16% coverage. Earlier 550-test/65.83% results are historical and superseded. |
| Frontend lint | `pnpm lint` passed. |
| Frontend typecheck | `pnpm typecheck` passed. |
| Frontend unit tests | Latest: 162 passed across 38 files. |
| Production frontend build | Next.js 15.5.29 compiled, generated 19 routes and passed. |
| Patched Python runtime deployment | API, worker, and scheduler images rebuilt and deployed with the updated locked dependencies. The running API reports HTTP 200 from `/health/ready`, `/api/v1/version`, and `/openapi.json`; API and worker images contain Dagster 1.13.1, FastAPI 0.133.0, filelock 4.2.1, and Starlette 1.3.1. |
| Mermaid validation | Mermaid CLI 12.2.0 parsed and rendered all 78 repository `.mmd` sources to nonempty SVGs; all 78 Markdown preview blocks match their source files. |
| Docker Compose | `docker compose config -q` passed. |
| Live health | `/health`, `/health/live`, `/health/ready` and `/api/v1/version` returned successful responses. |
| Live readiness dependencies | PostgreSQL, Redis, MinIO and Qdrant were healthy. |
| Live latency sample | 20 requests after redeploy: health p50/p95 9.85/12.90 ms; readiness 214.30/300.58 ms (one 1,559.81 ms outlier); version 11.55/19.90 ms; dashboard 13.97/30.59 ms. |
| Compose integration | 8 passed. |
| Pre-commit | trailing whitespace, EOF, YAML/JSON/TOML, private-key, merge-conflict, Ruff, frontend lint and frontend format passed. |
| Container build | `docker compose --profile full build api dashboard keycloak` rebuilt and exported API, dashboard and Keycloak images successfully in 794.67 seconds; the dashboard production compile step took 629.8 seconds. |

## Live infrastructure evidence

- API: `data-platform-api-1` was running and healthy on `127.0.0.1:8000`.
- Dashboard: `data-platform-dashboard-1` was running on `127.0.0.1:3000`.
- PostgreSQL 16, Redis 7, MinIO, Qdrant, Keycloak, Mailpit, Ollama and named volumes were visible through Compose.
- `make health` reported Core API health and all four foundation dependencies ready.

## Fresh live acceptance — 2026-12-13

- The full Compose profile completed a graceful `stop --timeout 30` and `up -d --wait` without deleting volumes. The start phase took 201.5 seconds; all services returned to running/healthy status and `/health/ready` returned HTTP 200.
- On 2026-12-14, the API, worker, and scheduler were recreated from images built with the patched Python dependency lock; the API returned ready with PostgreSQL, Redis, MinIO, and Qdrant healthy, and `/api/v1/version` and `/openapi.json` returned HTTP 200.
- PostgreSQL counts were unchanged across the full restart: `alembic_version=1`, `workspaces=12`, `rag_runs=6`. A Redis sentinel also survived the full restart and was removed afterward.
- Dedicated Redis, MinIO, and Qdrant sentinels survived their individual container restarts. MinIO's temporary bucket/object and Qdrant's temporary collection/point were deleted after verification. Qdrant was initially unavailable after restart and recovered within 2.1 seconds.
- API container restart recovered `/health/ready` in 38.3 seconds; dashboard restart returned HTTP 200 in 2.8 seconds.
- Freshly built API/dashboard images were deployed with a forced recreate in 89.8 seconds. The first immediate dashboard request reset while the new process was starting; a retry returned HTTP 200 0.3 seconds later. The API was ready and all dependencies healthy.
- Real-browser smoke on `http://localhost:3000` at 1440x900 and 390x844 had no horizontal overflow. The first Tab focus reached "Skip to content." A browser fetch to `http://localhost:8000/health/ready` returned HTTP 200 with PostgreSQL, Redis, MinIO, and Qdrant healthy. `/docs` loaded the live Swagger UI.
- The browser remained unauthenticated: the page resolved to sign-in and the session request returned 401. Thus authenticated workspace pages and their loading/error/retry workflows were not verified.
- The `phase01-degraded-*` screenshots are not valid degraded-state evidence: they show the regular sign-in page, and the mobile degraded image is byte-identical to the healthy image.
- Environment: Ubuntu 26.04.1 LTS, 8 CPUs, Docker-reported memory 13,740,650,496 bytes (12.8 GiB). A live container sample reported API 384.2 MiB, dashboard 57.36 MiB, PostgreSQL 31.88 MiB, Redis 12.59 MiB, MinIO 76.58 MiB, and Qdrant 99.87 MiB. CPU percentages were momentary samples, not an idle baseline.
- Docker daemon storage sample: images 23.51 GB, containers 175.7 MB, volumes 6.455 GB, build cache 87.26 GB. These are daemon-wide figures.

## Security scan results

| Scan | Result |
|---|---|
| Production JavaScript dependencies | `pnpm audit --prod`: no known vulnerabilities. |
| Installed Python packages | Before remediation, `pip-audit 2.10.1` found 51 rows (46 unique package/advisory pairs). Updated Dagster and its plugins to 1.13.1/0.29.1, filelock to 4.2.1, FastAPI/Starlette to 0.133.0/1.3.1, and compatible LiteLLM/Boto3 pins. The post-update `uvx --from pip-audit==2.10.1 pip-audit --path .venv --format json` result was `{"dependencies":[],"fixes":[]}`; no known vulnerabilities remain in the audited Python environment. |
| Container images | Trivy 0.67.2 again timed out downloading its 148.14 MiB vulnerability database from `mirror.gcr.io` after five minutes; no API/dashboard image reports are available. |
| Current-tree secrets | Gitleaks 8.30.1 scanned 357,084,786 bytes and reported 20 redacted candidates, including six in ignored root `.env` entries and matches in source/test and generated dashboard artifacts. Source/test matches were reviewed as runtime error text and synthetic test signing secrets; no committed credential was confirmed. No secret values were copied into evidence. |

## Remote CI and repository policy

- Manual dispatch is present in CI, Security, and Docker Build workflows.
- Fresh runs for commit `e22907a` (CI `49155518658`, Security `49155518507`, Docker Build `49155518730`) failed in approximately two seconds before runner assignment or job steps. Runner names were empty; GitHub log retrieval returned 404.
- No pull-request workflow runs exist. The GitHub API reports `main` is not protected. The current branch commit therefore has no successful remote CI or branch-protection evidence.

## Remaining evidence

- Obtain a successful container vulnerability scan; Trivy has not yet produced an image result.
- Obtain successful remote CI/security/Docker runs, PR validation, and configured branch protection.
- Complete authenticated failure/retry workflows, a real degraded-state UI capture, and full keyboard/screen-reader checks.
- Finish a controlled idle CPU/memory sample and performance-threshold evidence; the shared host remained busy during the latest attempt.

## Acceptance tally

The checklist currently has 35 of 43 mandatory items verified: **81.4%**. The phase remains locked because all mandatory items must be verified.

Phase 01 remains **NOT ACCEPTED**. Local stack and persistence checks are now directly verified, but unresolved security-scan, remote-policy, authenticated browser, accessibility, and documentation-validation gates prevent completion.
