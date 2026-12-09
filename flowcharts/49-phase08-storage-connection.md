# Phase 08 storage connection slice

```mermaid
flowchart LR
  A[Authorized workspace member] --> B[Create connection metadata]
  B --> C[(PostgreSQL connection and credential reference)]
  A --> D[Test connection]
  D --> E[Workspace and permission check]
  E --> F[Resolve encrypted workspace credential]
  F --> G[Validate endpoint]
  G --> H[Bounded HeadBucket probe]
  H --> I[(Existing MinIO, S3 or R2 bucket)]
  H --> J[Persist health and test time]
  A --> U[Update connection or select default]
  U --> P[Check credentials.use when attaching a credential]
  P --> R{Location fields changed?}
  R -->|Yes| S{Active object or dataset version references?}
  S -->|Yes| X[Reject unsafe in-place location change]
  S -->|No| C
  R -->|No| C
```

The probe performs no bucket creation. Cloud provider checks require isolated authorized resources.
Location changes with active references require a future controlled migration flow.
