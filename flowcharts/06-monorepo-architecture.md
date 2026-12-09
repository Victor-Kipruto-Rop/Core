# Monorepo architecture

```mermaid
flowchart TD
  Root[Monorepo root] --> Apps[apps/]
  Root --> Packages[packages/]
  Root --> Services[services/ future boundaries]
  Root --> Connectors[connectors/ future boundaries]
  Apps --> API[apps/api]
  Apps --> Dashboard[apps/dashboard]
  Packages --> Shared[platform-shared]
  Packages --> Schemas[platform-schemas]
  Packages --> UI[platform-ui]
  API --> Shared
  API --> Schemas
  Dashboard --> UI
```
