# 47 Core brand source of truth

```mermaid
flowchart LR
    M["Canonical brand.json<br/>name, descriptor, motto, copy, geometry"] --> P["Python shared brand loader"]
    M --> T["Dashboard TypeScript brand import"]
    M --> E["Playwright asset exporter"]
    P --> API["FastAPI metadata and logging"]
    T --> UI["Dashboard components and metadata"]
    E --> WEB["SVG / PNG / favicon / PWA / social assets"]
    E --> KC["Keycloak login fragments and icons"]
    E --> MAIL["Email PNG wordmark and copy"]
    WEB --> AUDIT["brand-check"]
    KC --> AUDIT
    MAIL --> AUDIT
    UI --> AUDIT
    API --> AUDIT
    AUDIT --> CI["CI gate"]
    DEPLOY["Optional approved public origin"] --> UI
    LIVE["Operator-controlled realm, OAuth, email, legal approval"] -. external rollout .-> KC
    LIVE -. external rollout .-> MAIL
```

The diagram distinguishes generated repository assets from environment-owned
activation and approval.
