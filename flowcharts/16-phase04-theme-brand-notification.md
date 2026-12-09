# Phase 04 theme, branding, and notification flow

```mermaid
flowchart TD
  Browser[Browser] --> Theme[Next themes preference]
  Theme --> Tokens[Shared semantic CSS tokens]
  Tokens --> Shell[Dashboard shell and pages]
  Tokens --> Brand[Core brand and symbol use currentColor]
  Tokens --> Toaster[One root toaster]
  Action[Implemented mutation] --> API[Same origin API proxy]
  API --> Result{Confirmed response}
  Result -->|Success| Notify[Shared notify service]
  Result -->|Failure| Map[Safe API error mapper]
  Map --> Notify
  Notify --> Toaster
```
