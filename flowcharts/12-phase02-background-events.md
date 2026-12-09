# Phase 02 background and events

```mermaid
flowchart LR
  API[API mutation] --> DB[(PostgreSQL)]
  DB --> Audit[Audit log]
  DB --> Outbox[Transactional outbox]
  Redis[(Redis)] <--> Celery[Celery worker]
  Celery --> Diagnostic[Infrastructure diagnostic]
  Diagnostic --> Result[Correlated task result]
```
