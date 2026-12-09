# Phase 04 implemented and planned module boundary

Only capabilities backed by real APIs are presented as operational. Planned
modules remain clearly unavailable until their backend contracts exist.

```mermaid
flowchart TD
  ProductRoute[Requested product module] --> Capability[Check capability registry]
  Capability --> Implemented{API and UI operation implemented?}
  Implemented -->|Yes| Permission[Check UI permission and request API]
  Permission --> APIAuth[API enforces membership and authorization]
  APIAuth --> RealData[Render confirmed API response]
  Implemented -->|No| Planned[Show clear planned or unavailable state]
  Planned --> NoFake[Do not fabricate metrics, jobs, objects or AI output]
  RealData --> Feedback[Use shared feedback for confirmed mutations]
  Planned --> Future[Integrate when later phase delivers backend contract]
```
