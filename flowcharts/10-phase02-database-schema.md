# Phase 02 database schema

```mermaid
flowchart TD
  Workspace[Workspace] --> Membership[Membership]
  User[User] --> Membership
  Workspace --> Credential
  Workspace --> DataSource
  Connector[Connector] --> DataSource
  Credential -->|same workspace| DataSource
  Workspace --> Pipeline
  Pipeline --> PipelineVersion
  Pipeline --> PipelineRun
  PipelineVersion --> PipelineRun
  PipelineRun --> PipelineTask
  Workspace --> Dataset
  DataSource --> Dataset
  Dataset --> DatasetVersion
  PipelineRun -.-> DatasetVersion
  Workspace --> AuditLog
  Workspace --> OutboxEvent
```
