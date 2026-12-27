# Phase 10 observability architecture

```mermaid
flowchart LR
    api[FastAPI] -->|bounded metrics| prometheus[(Prometheus)]
    worker[Celery worker and scheduler] -->|bounded metrics| prometheus
    exporters[PostgreSQL, Redis, host, and container exporters] --> prometheus
    api -->|OTLP logs and traces| collector[OpenTelemetry Collector]
    worker -->|OTLP logs and traces| collector
    collector -->|structured logs| loki[(Loki)]
    collector -->|traces| tempo[(Tempo)]
    prometheus --> alerts[Alertmanager]
    grafana[Grafana] --> prometheus
    grafana --> loki
    grafana --> tempo

    dashboard[Monitoring dashboard] -->|authorized API| monitoring[Monitoring API]
    monitoring -->|workspace records| database[(PostgreSQL)]
    monitoring -->|workspace-filtered logs| loki
    monitoring -->|workspace-filtered traces| tempo
    monitoring -->|platform-admin only| prometheus
    monitoring -->|platform-admin only| alerts

    visitor[Public status visitor] --> marketing[Marketing status page]
    marketing -->|server-side API_BASE_URL proxy| status_api[Public status endpoints]
    status_api -->|allow-listed sanitized reads| prometheus
```

See [Mermaid source](53-phase10-observability-architecture.mmd). Applications
export telemetry through internal backends. Workspace dashboards use
permission-checked APIs and workspace-filtered records; platform telemetry
requires platform-admin authorization. The separate public status endpoints
expose only allow-listed summary and uptime reads; their current feed covers
the Core API only and does not expose platform-admin telemetry or full
platform health.
