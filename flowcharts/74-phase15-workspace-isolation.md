# Phase 15 authorization and workspace isolation

Required authorization flow for database, storage, vector retrieval and cache access. Each resource boundary requires isolated cross-workspace and revocation tests before acceptance.

```mermaid
flowchart TD
  Request[Request with session or API key] --> Identity[Validate identity and key state]
  Identity --> Context[Resolve principal, workspace and active membership]
  Context --> Permission{Resource permission allowed?}
  Permission -->|No| Deny[Reject without resource access]
  Permission -->|Yes| Scoped[Build immutable workspace-scoped context]
  Scoped --> DB[Database query constrained by workspace]
  Scoped --> Storage[Storage operation constrained by workspace]
  Scoped --> Vector[Vector/hybrid retrieval with ACL filters]
  Scoped --> Cache[Cache key includes workspace and authorization scope]
  Context --> Revoked{Membership or permission revoked?}
  Revoked -->|Yes| Deny
  Revoked -->|No| Permission
  DB --> Audit[Record safe authorization outcome]
  Storage --> Audit
  Vector --> Audit
  Cache --> Audit
```
