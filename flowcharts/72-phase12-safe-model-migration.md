# Safe vector model migration

The worker builds a complete replacement collection before switching the
knowledge base. It uses the target embedding configuration, preserves current
document ACL payloads, verifies source consent and quota, and performs an exact
count check before the database cutover. Failures before cutover preserve the
active collection. Reconciliation retries pending work and cleanup; successful
migrations retain the previous collection for a 15-minute grace period.

```mermaid
flowchart TD
  N0["Request model/provider/dimension change"]
  N1["Authorize target provider and external egress"]
  N2{"Active indexing or migration?"}
  N2A["Reject request; no migration is created"]
  N3["Persist pending migration and audit event"]
  N4["Worker claims pending migration"]
  N5["Create isolated shadow Qdrant collection"]
  N6["Read next current completed-chunk batch"]
  N6A{"More source chunks?"}
  N7{"Source consent and quota valid?"}
  N8["Embed with target model and preserve current ACL payloads"]
  N9["Upsert shadow points and persist progress"]
  N11["Lock source objects and knowledge base"]
  N10{"Exact target count matches current source?"}
  N12["Atomically switch model configuration and collection"]
  N13["Keep old collection for 15-minute grace period"]
  N14["Scheduled reconciliation removes old collection"]
  N15["Mark migration failed; retain current collection"]
  N16["Retry target cleanup and preserve failure state"]
  N0 --> N1 --> N2
  N2 -->|Yes| N2A
  N2 -->|No| N3 --> N4 --> N5 --> N6
  N6 --> N6A
  N6A -->|Yes| N7
  N6A -->|No| N11
  N7 -->|No| N15
  N7 -->|Yes| N8 --> N9 --> N6
  N11 --> N10
  N10 -->|No| N15
  N10 -->|Yes| N12 --> N13 --> N14
  N15 --> N16
```
