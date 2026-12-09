# Phase 04 live dashboard visual parity

```mermaid
flowchart TD
  Browser[Authenticated browser] --> Shell[Live workspace shell]
  Shell --> Theme[Shared theme tokens and branding]
  Shell --> Nav[Permission-aware grouped navigation]
  Shell --> Overview[Overview layout matching demo]
  Overview --> Summary[Workspace summary API]
  Overview --> Runs[Pipeline runs API]
  Overview --> Audit[Audit logs API]
  Shell --> Builder[Visual pipeline builder]
  Builder --> Versions[Pipeline versions API]
  Shell --> Resources[Resource table or grid]
  Resources --> BFF
  Versions --> BFF
  Summary --> BFF[Same-origin BFF]
  Runs --> BFF
  Audit --> BFF
  BFF --> API[Authorized platform API]
  Demo[Public demo shell] --> Local[Browser-local example state]
```

