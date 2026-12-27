# Core visual walkthrough

These are real local browser captures of the current authentication design
and interactive demonstration, plus earlier test artifacts of actual
authenticated local RAG behavior. No production or customer data is shown.
The demo uses synthetic records and browser-local state. It never submits
requests to example source URLs, real storage, actual workers or model providers.

## 1. Enter Core

![Single-column desktop sign-in](screenshots/readme/auth-login-desktop-dark.png)

![Mobile registration in light mode](screenshots/readme/auth-registration-mobile-light.png)

The provider owns account registration, verification, MFA and recovery.
The dashboard handles workspace-scoped navigation and server-side session
management. Screenshots of the new design were captured in an isolated Keycloak
realm with synthetic accounts. All real identity/security and staging release
checks remain separate.

## 2. Explore the workspace

![Workspace Overview](screenshots/readme/01-demo-overview.png)

Open `/demo` in a local dashboard. The overview shows seeded source, pipeline,
dataset, knowledge base and activity information. Every demo route displays
a simulation label.

## 3. Source configuration

![Example REST source wizard](screenshots/readme/02-source-wizard.png)

During this local recording, the wizard configured a synthetic example orders
source, ran a successful **demonstration** connection test and saved the
browser-local resource. The URL uses the non-routable example.invalid domain.

![Sample orders source saved](screenshots/readme/03-source-created.png)

## 4. Pipeline design and run

![Pipeline registry and visual builder](screenshots/readme/04-pipeline-builder.png)

The visual editor supports adding and connecting demo nodes. Run the existing
seeded **Orders to analytics** pipeline to create a simulated result (it is
not connected to the newly created example source above). Production-like
execution uses verified workspace permissions, versioned pipeline definitions,
Celery and Dagster; see [orchestration](../implementation/PHASE_06_ORCHESTRATION.md).

![Simulated pipeline runs](screenshots/readme/05-pipeline-runs.png)

## 5. Data management and lineage

![Demo dataset inventory](screenshots/readme/06-datasets.png)

![Demo data lineage](screenshots/readme/07-lineage.png)

Dataset inventory and lineage help explain the relationship between inputs,
processing and published versions. These seeded demonstration pages do not
prove a live end-to-end pipeline. See [processing](../implementation/PHASE_07_PROCESSING.md)
and [data catalog](../implementation/PHASE_09_CHECKLIST.md) for the real
implemented paths and verification limitations.

## 6. Local authenticated RAG evidence

Historical test captured the following real synthetic workflow in a disposable
workspace, rather than the simulation:

1. An authenticated account uploaded a synthetic document to MinIO.
2. Local Ollama `all-minilm` embeddings produced indexed Qdrant points.
3. A hybrid search retrieved authorized content.
4. Local `qwen2.5:1.5b` generation returned a cited answer. The document
   version, chunk, and evidence were visible to the user.

![Completed local vector indexing](../../screenshots/phase12-real-ollama-index-complete.png)

![Cited answer based on synthetic evidence](../../screenshots/phase13-real-ollama-cited-answer-complete.png)

Evidence: [Phase 12 test report](../implementation/PHASE_12_TEST_REPORT.md),
[Phase 13 test report](../implementation/PHASE_13_TEST_REPORT.md).

## Verification and boundaries

December 27 interactive demo capture: actual local built dashboard, desktop
1440px viewport. The source wizard accepted the synthetic record, the seeded
pipeline created a simulated run, dataset and lineage pages navigated correctly,
and no uncaught browser page errors occurred. The labels remain visible in each
capture, and the demo state is independent of the backend.

The earlier local RAG screenshots show historical navigation and UI. They
document that test's actual observed behavior, not a current live deployment.
The separate authentication screenshot archive covers all themed provider
templates and dashboard error states. The main README uses two representative
screenshots for legibility.

[Back to README](../../README.md) · [Release verification checklist](../runbooks/RELEASE_GATE.md)
