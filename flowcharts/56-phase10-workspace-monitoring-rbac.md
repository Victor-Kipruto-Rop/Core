# Phase 10 workspace monitoring RBAC

```mermaid
flowchart LR
    user[Workspace user] --> identity[Authenticated principal]
    identity --> membership{Member of requested workspace?}
    membership -->|no| denied[403 access denied]
    membership -->|yes| permission{monitoring.read?}
    permission -->|no| denied
    permission -->|yes| workspace[Resolved workspace context]
    workspace --> records[(Workspace-scoped PostgreSQL records)]
    workspace --> logs[Loki workspace filter]
    workspace --> traces[Tempo workspace search]
    records --> dashboard[Workspace monitoring pages]
    logs --> dashboard
    traces --> dashboard

    manager[Workspace manager] -->|monitoring.alerts.manage| action[Alert acknowledgement]
    action --> action_record[(Persisted monitoring action)]
    action --> audit[(Workspace audit log)]
    other[Member of another workspace] -->|requests this workspace| membership
```

See [Mermaid source](56-phase10-workspace-monitoring-rbac.mmd). Workspace
permissions gate operational records, logs, traces, and alert actions. Tenant
context constrains returned data, and mutations are recorded for audit.
