# Phase 15 CI quality gates

Target protected-change workflow reusing existing repository tooling. The current workflow configuration and all required branch protections still need verification.

```mermaid
flowchart LR
  PR[Pull request or protected-branch change] --> Locks[Validate lockfiles and configuration]
  Locks --> Static[Lint, format and typecheck]
  Static --> Tests[Unit and integration tests]
  Tests --> Coverage[Coverage report and thresholds]
  Coverage --> Security[Dependency, secret, image and security regression scans]
  Security --> Migration[Migration and Compose validation]
  Migration --> E2E[Browser E2E and accessibility]
  E2E --> Build[Production frontend and container builds]
  Build --> Gate{All mandatory gates green?}
  Gate -->|No| Block[Block merge/release; preserve failure evidence]
  Gate -->|Yes| Evidence[Publish test and security evidence]
  Evidence --> Phase15{Phase 15 acceptance complete?}
  Phase15 -->|No| Hold[Keep Phase 16 deployment blocked]
  Phase15 -->|Yes| Eligible[Eligible for separately authorized Phase 16]
```
