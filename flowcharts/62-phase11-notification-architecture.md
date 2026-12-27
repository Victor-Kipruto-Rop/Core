# Phase 11 notification architecture

The source is [62-phase11-notification-architecture.mmd](62-phase11-notification-architecture.mmd). Solid arrows represent implemented code paths. Dotted arrows are partial or pending integration and must not be treated as full acceptance.

```mermaid
flowchart LR
  A[Core domain action] --> B[(PostgreSQL outbox)]
  B --> C[Existing Celery publisher]
  C --> D{Registered event?}
  D -- No --> E[Existing pipeline dispatch]
  D -- Yes --> F[Static template and active-member selection]
  F --> G[(Recipient inbox rows)]
  F --> Q[(Scheduled delivery rows)]
  F -- SQL failure --> H[Retry outbox event]
  H --> C
  C --> E
  G --> I[Workspace-scoped FastAPI]
  G -->|live-tested insert trigger| P[(LISTEN/NOTIFY)]
  P --> I
  I --> J[Authenticated dashboard proxy]
  J --> K[Notification bell and center]
  Q --> R[Leased delivery worker]
  R --> S{Configured provider}
  S --> T[SMTP]
  S --> U[Slack incoming webhook]
  S --> V[Signed webhook: pinned HTTPS]
  R -- retry limit reached --> W[(Dead-letter history)]
  Q --> X[Channel and preference APIs]
  L[Phase 10 Alertmanager] --> M[Platform alert synchronization]
  M --> N[(Phase 11 alert registry)]
  O[Workspace metric and event rule] --> Y[Scheduled rule evaluator]
  Y --> Z[(Rule evaluation history)]
  Y --> N
  N --> AA[Escalation worker]
  AA --> Q
  N --> AB[Workspace alert, rule, and policy APIs]
  AB --> AC[Alert management screens]
```
