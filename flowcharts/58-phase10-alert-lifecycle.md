# Phase 10 alert lifecycle

```mermaid
flowchart LR
    metric[Prometheus metric] --> rule[Prometheus alert rule]
    rule --> manager[Alertmanager]
    manager --> endpoint[Platform monitoring API]
    endpoint -->|reconcile active and resolved| incident[(PostgreSQL incidents)]
    admin[Platform administrator] -->|acknowledge| acknowledge[Persist acknowledgement]
    admin -->|silence| silence[Create Alertmanager silence]
    admin -->|unsilence| unsilence[Delete Alertmanager silence]
    acknowledge --> action[(PostgreSQL action history)]
    silence --> manager
    silence --> action
    unsilence --> manager
    unsilence --> action
    recovery[Service recovers] -->|alert resolves| manager
    manager -->|next reconciliation| incident
```

See [Mermaid source](58-phase10-alert-lifecycle.mmd). Prometheus evaluates
rules, Alertmanager manages active alerts and silences, and the API persists
acknowledgements, actions, and incident recovery history.
