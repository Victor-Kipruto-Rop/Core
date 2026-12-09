# Phase 10 observability architecture

See [Mermaid source](53-phase10-observability-architecture.mmd). Applications
export telemetry through internal backends. Workspace dashboards use
permission-checked APIs and workspace-filtered records; platform telemetry
requires platform-admin authorization.
