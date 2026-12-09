# Document processing

```mermaid
flowchart LR
  N0["Storage object"]
  N1["Checksum verification"]
  N0 --> N1
  N2["Bounded extraction"]
  N1 --> N2
  N3["Normalized text"]
  N2 --> N3
```
