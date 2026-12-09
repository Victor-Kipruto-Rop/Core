# Container network topology

```mermaid
flowchart LR
  Host[Localhost] --> FrontendPort[3000 dashboard]
  Host --> APIPort[8000 API]
  Host --> InfraPorts[5432 6379 9000 6333]
  FrontendPort --> FrontendNet[frontend network]
  APIPort --> FrontendNet
  FrontendNet --> Dashboard[Dashboard container]
  FrontendNet --> API[API container]
  Dashboard --> AuthSessionNet[isolated auth_sessions network]
  AuthSessionNet --> Redis[(Redis)]
  API --> InternalNet[internal network]
  InternalNet --> Postgres[(PostgreSQL)]
  InternalNet --> Redis
  InternalNet --> MinIO[(MinIO)]
  InternalNet --> Qdrant[(Qdrant)]
```
