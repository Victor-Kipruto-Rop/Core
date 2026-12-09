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
```

The probe performs no bucket creation. Cloud provider checks require isolated authorized resources.
