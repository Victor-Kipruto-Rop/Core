# Phase 10 metrics and cardinality

```mermaid
flowchart LR
    http[FastAPI request middleware] -->|method, route template, status| api_metrics[API metrics]
    task[Celery task lifecycle] -->|bounded task and outcome| task_metrics[Task metrics]
    api_metrics --> endpoint[/Prometheus scrape endpoint/]
    task_metrics --> endpoint
    exporters[Infrastructure exporters] --> prometheus[(Prometheus)]
    endpoint --> prometheus
    prometheus --> slo[SLO and error-budget queries]
    prometheus --> alerts[Alert rules]

    rule[Metric label policy] -->|no workspace, dataset, or record IDs| api_metrics
    rule -->|fixed task names and outcomes| task_metrics
```

See [Mermaid source](54-phase10-metrics-and-cardinality.mmd). API and task
metrics use bounded dimensions and are scraped by Prometheus. Workspace,
dataset, and record identifiers are excluded from metric labels.
