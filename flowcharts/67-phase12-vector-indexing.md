# Vector indexing

```mermaid
flowchart LR
  N0["Validated vectors"]
  N1["Qdrant upsert"]
  N0 --> N1
  N2["Count verification"]
  N1 --> N2
  N3["Completed job"]
  N2 --> N3
```
