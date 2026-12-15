# Phase 15 security architecture

Target trust-boundary flow for authentication, workspace authorization, data access, workers and consented providers. Runtime configuration and all boundaries are not yet fully verified; see [security audit](../docs/security/SECURITY_AUDIT.md).

```mermaid
flowchart LR
  User[User or operator] --> Dashboard[Dashboard]
  Dashboard --> API[Versioned API]
  API --> Auth{Identity or API key valid?}
  Auth -->|No| Deny[Fail closed]
  Auth -->|Yes| Principal[Resolve principal and workspace]
  Principal --> Policy{Active membership and permission?}
  Policy -->|No| Deny
  Policy -->|Yes| Scoped[Workspace-scoped operation]
  Scoped --> Data[(PostgreSQL / storage / vectors / cache)]
  Scoped --> Worker[Authorized background task]
  Worker --> Data
  Scoped --> Consent{External transmission authorized?}
  Consent -->|No| Local[Use local path or deny]
  Consent -->|Yes| Provider[Allowlisted external provider]
  Scoped --> Audit[Security/audit evidence]
  Worker --> Audit
  Provider --> Audit
```
