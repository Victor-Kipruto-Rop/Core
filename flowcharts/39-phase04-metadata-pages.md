# Phase 04 metadata page lifecycle

Metadata pages render actual API data and distinguish permission, empty and
error states. Unavailable operational behavior is not represented as working.

```mermaid
flowchart TD
  Page[Open workspace metadata page] --> Permission{Read permission?}
  Permission -->|No| Denied[Show access-denied state]
  Permission -->|Yes| Query[Run workspace-scoped query]
  Query --> API[Request metadata from FastAPI]
  API --> Response{API result}
  Response -->|Data| Table[Render real rows and pagination]
  Response -->|Empty| Empty[Render empty state without fabricated values]
  Response -->|Failure| Error[Render sanitized error and retry]
  Table --> Select[Open supported resource details]
  Select --> Detail[Render resource metadata and versions]
```
