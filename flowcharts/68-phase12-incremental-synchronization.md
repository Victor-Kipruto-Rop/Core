# Incremental synchronization (planned)

Planned workflow; not implemented.

```mermaid
flowchart LR
  N0["Storage version change"]
  N1["New job"]
  N0 --> N1
  N2["New vector version"]
  N1 --> N2
  N3["Retire old version"]
  N2 --> N3
```
