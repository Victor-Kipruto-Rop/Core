# Knowledge base architecture

```mermaid
flowchart LR
  N0["Workspace API"]
  N1["PostgreSQL metadata"]
  N0 --> N1
  N2["Celery indexing"]
  N1 --> N2
  N3["Qdrant collection"]
  N2 --> N3
```
