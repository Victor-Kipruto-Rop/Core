# Phase 15 automated testing workflow

Target test pipeline. Infrastructure-dependent failures must be distinguished from unavailable services; coverage alone is not acceptance.

```mermaid
flowchart TD
  Change[Code or configuration change] --> Static[Lint, format and type checks]
  Static --> Unit[Deterministic unit/component tests]
  Unit --> Integration[Isolated database and service integration tests]
  Integration --> Security[Authorization and security regression tests]
  Security --> Browser[Browser, accessibility and cross-browser tests]
  Browser --> Coverage{Backend >=85% and frontend >=80%?}
  Coverage -->|No| Improve[Add meaningful tests and investigate exclusions]
  Improve --> Unit
  Coverage -->|Yes| Evidence[Record exact commands, results, skips and artifacts]
  Evidence --> Review[Review mandatory gates and blockers]
  Static -->|Failure| Stop[Block acceptance and fix]
  Unit -->|Failure| Stop
  Integration -->|Failure or dependency unavailable| Stop
  Security -->|Failure| Stop
  Browser -->|Failure| Stop
```
