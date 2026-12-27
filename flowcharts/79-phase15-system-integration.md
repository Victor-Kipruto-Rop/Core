# Phase 15 complete system integration

Required end-to-end Phase 01–14 workflow. Acceptance must use actual services and persisted data; the complete path is not yet verified.

```mermaid
flowchart LR
  Auth[Authentication] --> Workspace[Workspace creation and authorization]
  Workspace --> Source[Data source configuration]
  Source --> Ingestion[Ingestion]
  Ingestion --> Pipeline[Pipeline execution]
  Pipeline --> Processing[Data processing and quality]
  Processing --> Storage[Cloud/object storage]
  Storage --> Catalog[Data catalog]
  Catalog --> Knowledge[Knowledge base]
  Knowledge --> Embedding[Embedding generation]
  Embedding --> Vector[Vector indexing]
  Vector --> RAG[Hybrid RAG]
  RAG --> Playground[AI Playground]
  Pipeline --> Monitor[Monitoring and run status]
  RAG --> Monitor
  Monitor --> Notifications[Notifications and alerting]
  Notifications --> Workspace
  Persisted[Real services and persisted state] -. validates each integration .-> Ingestion
```
