# Vector retrieval

```mermaid
flowchart LR
  N0["Authenticated query"]
  N1["Query embedding"]
  N0 --> N1
  N2["Workspace Qdrant filter"]
  N1 --> N2
  N3["PostgreSQL version gate"]
  N2 --> N3
  N4["Results"]
  N3 --> N4
```
