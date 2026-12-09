# Phase 12 system integration

```mermaid
flowchart LR
  N0["Workspace storage"]
  N1["Extraction"]
  N0 --> N1
  N2["Chunking"]
  N1 --> N2
  N3["Embedding"]
  N2 --> N3
  N4["Qdrant"]
  N3 --> N4
  N5["Search"]
  N4 --> N5
```
