# Phase 10 platform monitoring access

```mermaid
flowchart LR
    operator[Platform operator] --> identity[Authenticated principal]
    identity --> admin{Platform administrator?}
    admin -->|no| denied[403 access denied]
    admin -->|yes| api[Platform monitoring API]
    api --> services[Prometheus service health]
    api --> infrastructure[Infrastructure metrics]
    api --> slo[SLO and error-budget status]
    api --> alerts[Alertmanager alerts and silences]
    alerts --> history[(PostgreSQL incident and action history)]
    services --> dashboard[Platform monitoring pages]
    infrastructure --> dashboard
    slo --> dashboard
    alerts --> dashboard
```

See [Mermaid source](57-phase10-platform-monitoring-access.mmd). Service health,
infrastructure metrics, SLO data, and platform alert controls are available
only through platform-admin-protected API routes.
