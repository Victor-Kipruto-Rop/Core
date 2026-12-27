# Phase 15 Test Report

**Status: IN_PROGRESS — baseline checks expose unmet coverage gates; Phase 15 acceptance is pending.**

## Security review

- A bounded, read-only review of the reviewed changes found no vulnerabilities.
- The review did not assess deployed runtime configuration, live provider/infrastructure boundaries, or the tagged repository `.env` and credentials.
- The initial `pnpm audit --prod` found **44 advisories**: **3 critical, 19 high, 20 moderate, 2 low**, involving Next.js, PostCSS, and Sharp. Next.js was upgraded to 15.5.29; transitive PostCSS 8.5.23 and Sharp 0.35.5 were pinned through pnpm overrides. The final `pnpm audit --prod` passed with **no known vulnerabilities**.
- Initial pinned `pip-audit==2.10.1` found **154 advisories in 11 Python packages**. After the first dependency updates, 51 rows remained. A subsequent compatible dependency update raised Dagster and its plugins to 1.13.1/0.29.1, filelock to 4.2.1, FastAPI/Starlette to 0.133.0/1.3.1, and LiteLLM/Boto3 to compatible pins. The final `uvx --from pip-audit==2.10.1 pip-audit --local` reported **no known vulnerabilities**; `uv lock --check` and `uv sync --locked --all-packages` passed. The API, worker, and scheduler images were rebuilt and deployed with these versions. The initial 51-row snapshot was independently severity-classified from OSV CVSS 3.1 vectors before remediation; no critical finding was identified.
- Local `syft`, `trivy`, `grype`, `bandit`, and `semgrep` executables are unavailable. Existing CI security workflows have not yet been executed as part of this phase.

## Repository baseline

- `make check` failed at the Python test target after Ruff, dashboard ESLint/Prettier, Python formatting, Pyright, and dashboard `tsc --noEmit --incremental false` passed. The first run exposed a formatting issue in the already modified dashboard `tsconfig.json`; it was formatted without removing its existing include entries before the final run.
- Python: **550 passed, 25 skipped, 2 warnings**. Coverage is **65.82%**, below the current 70% repository gate (pytest reports total 65.82%, fail-under 70%). It is also below the Phase 15 target of 85%. `make check` stops at this failure, so its `pnpm test` step did not run.
- Dashboard: the serial coverage run passed **159 tests across 37 test files**. Coverage measured **38.79% statements/lines, 64.92% branches, and 44.95% functions**, below the Phase 15 target. The initial parallel coverage run had 6 timing-sensitive failures; serial execution with an instrumentation timeout passed.
- Provider/authentication compatibility after Python upgrades: **17 tests passed** (`test_rag_providers.py` and `test_auth.py`), with one LiteLLM/Pydantic warning.
- Python lint passed Ruff; Python typecheck passed with 0 errors. Dashboard lint/typecheck passed. Next.js 15.5.29 production build compiled successfully and generated 19 static pages.
- `docker compose config -q` passed.
- Isolated infrastructure suite: **8 passed** (PostgreSQL/Redis/Qdrant/MinIO/MongoDB/MySQL plus shared Dagster/raw S3 tests).
- Browser acceptance run on a fresh port 3102 server: **72 passed, 12 failed, 36 skipped** across Chromium/Firefox. Failures were concentrated in real data-source dialog rendering, mobile Axe button-name violations, invitation/onboarding navigation, AI Playground comparison labels, and one Chromium pipeline cancellation flow. The suite also reported Firefox page crashes/Axe failures. Phase 15 browser acceptance is not complete.
- `docker compose config -q` passed without printing interpolated environment values.
- Prior Phase 14 evidence also has app-specific screen-reader and successful authorized external-provider acceptance open. Phase 15 does not assume those gates have passed.

## Outstanding evidence

- Security workflow and dependency/container/secret scan results.
- Backend/frontend coverage thresholds (65.82% and 38.79%, versus 85% and 80% targets).
- Performance/load measurements, failure recovery, backup restoration, and isolated infrastructure integration.
- Full accessibility acceptance and complete build/browser verification.

## Browser remediation follow-up — 2026-12-15

This follow-up ran on `main` at `e22907adc9c7b5338c7acc0ff2dddaf1a77da702` with a dirty worktree. Other worktree changes were present during verification, so these results are a dated local snapshot, not a release baseline.

- `make check` passed after formatting `tests/e2e/phase01-readiness-temp.spec.ts`: Ruff, Prettier, Pyright, TypeScript and dashboard lint passed; Python reported 607 passed / 25 skipped at 70.16% coverage; dashboard Vitest reported 164 passed. The later WP00 baseline in the Phase 01–16 remediation plan records a different worktree snapshot (614 passed / 25 skipped at 70.18%); do not merge the counts.
- The data-source dialog browser case initially failed because its fixture omitted the onboarding API response. The fixture now supplies the documented onboarding state; the focused Chromium and Firefox rerun passed 2/2.
- The visible `K` in the workspace command-search button was absent from its accessible name. The label now includes the visible shortcut. The focused Phase 14 model-comparison/Axe case passed in Chromium and Firefox (2/2); this is not full-platform accessibility acceptance.
- A six-case Chromium/Firefox rerun of invitation onboarding, AI Playground and model comparison passed the two model-comparison cases and failed four cases. Both invitation cases reached the onboarding URL but rendered a connection error. Both Playground cases progressed past the prior Axe failure but later timed out waiting for the comparison input after the page rendered a connection error. These browser flows remain open.
- Focused invitation entry unit tests passed 6/6, and dashboard lint, typecheck and selected-file Prettier checks passed. A direct-onboarding navigation experiment was reverted after the browser evidence identified malformed API fixtures as the route-crash cause.
- A subsequent full `pnpm test` run on the then-current worktree passed 167 tests in 39 files. The count differs from the earlier 164-test run because other workspace files changed between runs; it is a separate snapshot and does not replace the browser gate.
- A fresh isolated Next.js production build was started in `.next-phase15-audit` and interrupted before completion because other simultaneous builds and development servers were consuming host resources. This attempt is not build evidence; the separately recorded WP00 `make build` result remains a different snapshot.
- A later focused invitation browser run against the already-running dashboard container passed in Chromium and Firefox after the fixture supplied the real notification-page and raw readiness response shapes. The container image predates these worktree edits, so this result verifies the corrected browser fixture and existing container behavior. A current-source development-server rerun timed out under shared-host build contention; no current-source browser completion claim is made.
- The malformed successful responses exposed a route-crash path. The dashboard API client now rejects an invalid notification page or readiness dependency list with `INVALID_RESPONSE` so query error/retry UI can handle it. Focused API-client tests passed 24/24; dashboard lint, typecheck and selected-file Prettier checks passed. The subsequent full `pnpm test` run passed 169 tests across 39 files on the then-current worktree.
- The AI Playground browser fixture also returned a single model-comparison object for a GET collection endpoint. After separating GET `{ items: [...] }` from the POST result, the complete focused Playground fixture flow passed against current source in Chromium and Firefox (1/1 each, with a 120-second test bound on the busy shared host). This covers fixture-backed prompt, evaluation, comparison and streamed-answer UI behavior, not authorized external-provider acceptance.
- The isolated current-source Next.js production build completed with 19 static pages. Invitation onboarding passed against that build in focused Chromium and Firefox runs (1/1 each). The earlier current-source development-server Chromium timeout did not reproduce in production mode.
- The full 126-case Chromium/Firefox run against that production build finished **83 passed, 5 failed, 38 skipped**. The five failures were two legal-page assertions using the default draft-preview expectation against a production status page, two unguarded temporary outage tests with no Keycloak URL, and one Firefox page crash during the email-invitation Axe scan. The legal assertions passed in both browsers when `CORE_E2E_LEGAL_MODE=status` was set (2/2). The outage test now requires explicit isolated fault-injection opt-in and disposable Keycloak credentials; its focused rerun skipped both cases as intended. The Firefox invitation Axe crash reproduced in a focused rerun and remains open. These focused fixes do not convert the failed full run into a passed full suite.
- The production server logged authentication Redis connection errors in this local environment. The fixture-backed browser results do not establish real authenticated integration. No live provider, legal publication, or staging acceptance is claimed.
- With `CORE_E2E_LEGAL_MODE=status`, the guarded outage test, and a separate invitation accessibility case, the full 128-case production-build browser rerun finished **87 passed, 1 failed, 40 skipped**. The sole failure was `frame.evaluate: Page crashed` in Firefox during the invitation-page Axe scan. The complete invitation spec passed 8/8 in each browser when run alone. A Firefox subset that ran the five demo cases immediately before the invitation spec reproduced the Axe crash (12 passed, 1 failed). Launching a fresh Firefox browser process for the scan did not resolve it; that experiment was reverted. The accessibility check remains enabled and Phase 15 browser acceptance remains incomplete.
