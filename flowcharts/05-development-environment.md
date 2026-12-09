# Development environment

```mermaid
flowchart LR
  Developer[Developer workstation] --> UV[uv Python workspace]
  Developer --> PNPM[pnpm JavaScript workspace]
  UV --> API[FastAPI :8000]
  PNPM --> Dashboard[Next.js :3000]
  Dashboard --> API
  API --> Postgres[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> MinIO[(MinIO)]
  API --> Qdrant[(Qdrant)]
```
