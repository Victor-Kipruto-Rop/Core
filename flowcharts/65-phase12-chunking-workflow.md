# Chunking workflow

```mermaid
flowchart LR
  N0["Normalized text"]
  N1["Fixed size chunks"]
  N0 --> N1
  N2["Source offsets"]
  N1 --> N2
  N3["Deterministic IDs"]
  N2 --> N3
```
