# Index recovery (planned)

Planned workflow; not implemented.

```mermaid
flowchart LR
  N0["Failed job"]
  N1["Retry"]
  N0 --> N1
  N2["Rebuild missing points"]
  N1 --> N2
  N3["Verify count"]
  N2 --> N3
```
