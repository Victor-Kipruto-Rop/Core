# Phase 15 backup and restoration

Safe target workflow for backup integrity and isolated restore validation. No production restore or cutover is authorized by this diagram.

```mermaid
flowchart TD
  Sources[(PostgreSQL / object storage / Qdrant / configuration)] --> Snapshot[Create consistent approved backup]
  Snapshot --> Protect[Encrypt, restrict access and apply retention]
  Protect --> Integrity[Verify backup metadata and checksums]
  Integrity --> Target[Restore into isolated target]
  Target --> Schema[Verify schema, versions, counts and ACLs]
  Schema --> Workflow[Run representative persisted-data workflow]
  Workflow --> Decision{Integrity and recovery checks pass?}
  Decision -->|No| Preserve[Preserve original data; record failure and escalate]
  Decision -->|Yes| Owner{Owner authorizes recovery use?}
  Owner -->|No| Hold[Keep isolated; no production cutover]
  Owner -->|Yes| Cutover[Controlled, separately approved recovery]
  Cutover --> Evidence[Record RTO, RPO, checksums and outcome]
  Hold --> Evidence
  Preserve --> Evidence
```
