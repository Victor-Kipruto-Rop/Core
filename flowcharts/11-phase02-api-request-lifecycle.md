# Phase 02 API request lifecycle

```mermaid
flowchart LR
  Client --> Correlation[Correlation middleware]
  Correlation --> Router["/api/v1 router"]
  Router --> Schema[Pydantic validation]
  Schema --> Repository[Workspace-scoped repository]
  Repository --> SQLAlchemy[Async SQLAlchemy]
  SQLAlchemy --> PostgreSQL[(PostgreSQL)]
  Repository --> Audit[Audit and outbox]
  Audit --> Response[Standard response or error]
```
