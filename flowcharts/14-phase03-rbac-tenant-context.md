# Phase 03 RBAC tenant context

```mermaid
flowchart TD
  Request --> Authenticate[Validate bearer/API key]
  Authenticate --> Principal[Resolve principal]
  Principal --> Workspace[Resolve workspace]
  Workspace --> Context[Resolve active or lifecycle context]
  Context --> Membership[Resolve active membership]
  Membership --> Role[Resolve role]
  Role --> Permissions[Resolve permissions]
  Permissions --> Policy{Permission allowed?}
  Policy -->|Yes| Operation[Authorized repository operation]
  Policy -->|No| Deny[Fail closed]
```
