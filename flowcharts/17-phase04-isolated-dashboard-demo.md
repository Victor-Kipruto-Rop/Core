# Phase 04 isolated dashboard demonstration

```mermaid
flowchart LR
  Visitor[Visitor] --> Demo["/demo route"]
  Demo --> Shell[Responsive demonstration shell]
  Shell --> Store[Demo provider]
  Store --> Local[Browser local storage]
  Store --> Seed[Example data and deterministic actions]
  Shell --> Charts[Lazy loaded charts]
  Shell --> Builder[Lazy loaded pipeline canvas]
  Shell --> Feedback[Root toast service]
  Visitor --> Live["/w workspace routes"]
  Live --> BFF[Authenticated same-origin BFF]
  BFF --> API[Real platform API]
```
