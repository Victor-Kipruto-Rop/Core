# Phase 04 workspace query lifecycle

Workspace transitions discard stale tenant queries before navigation. Cache
partitioning prevents accidental reuse; server authorization remains required.

```mermaid
flowchart TD
  Select[User selects authorized workspace] --> Cancel[Cancel in-flight workspace queries]
  Cancel --> Clear[Remove previous workspace cache]
  Clear --> Navigate[Navigate to target workspace route]
  Navigate --> Key[Build query key with workspace ID]
  Key --> Fetch[Fetch through same-origin API client]
  Fetch --> BFF[Next.js BFF]
  BFF --> API[FastAPI authorization]
  API -->|Allowed| Data[Return scoped response]
  API -->|Denied| Error[Return sanitized authorization error]
  Data --> Cache[Cache under target workspace key]
```
