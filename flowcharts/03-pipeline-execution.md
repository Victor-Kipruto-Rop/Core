# Pipeline Execution

```mermaid
flowchart TD
 A([Start]) --> B{Trigger}
 B -->|Scheduled| C[Initialize run]
 B -->|Manual| C
 B -->|Webhook| C
 C --> D[Test connection]
 D --> E{Connected?}
 E -->|No| F[Retry with backoff]
 F --> G{Retries exhausted?}
 G -->|No| D
 G -->|Yes| Z[Record failure and alert]
 E -->|Yes| H[Load checkpoint]
 H --> I[Extract changes]
 I --> J[Persist raw data]
 J --> K[Validate]
 K --> L{Valid?}
 L -->|No| M[Quarantine invalid records]
 M --> N{Valid records remain?}
 N -->|No| Z
 N -->|Yes| O[Transform]
 L -->|Yes| O
 O --> P[Deduplicate and enrich]
 P --> Q[Persist processed data]
 Q --> R{RAG enabled?}
 R -->|Yes| S[Parse and embed]
 S --> T[Upsert index]
 T --> U{Success?}
 U -->|No| V[Persist durable indexing retry]
 V --> W[Mark partial success]
 U -->|Yes| X[Commit checkpoint]
 R -->|No| X
 W --> X
 X --> Y[Update metrics and catalog]
 Y --> AA[Publish run status]
 AA & Z --> AB([End])
```
