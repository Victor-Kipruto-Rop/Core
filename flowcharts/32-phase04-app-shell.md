# Phase 04 application shell

The root providers mount once; workspace navigation retains the shared shell
while route boundaries handle feature loading and errors.

```mermaid
flowchart TD
  Request[Browser route request] --> App[Next.js App Router]
  App --> Providers[Root query theme and toast providers]
  Providers --> Workspace{Workspace route?}
  Workspace -->|No| Entry[Entry or public page]
  Workspace -->|Yes| Layout[Persistent workspace layout]
  Layout --> Identity[Load identity and workspace context]
  Identity --> Shell[Render shared navigation and header]
  Shell --> Feature[Render feature route]
  Feature --> Boundary[Route loading and error boundaries]
```
