# Pipeline Execution

```mermaid
flowchart TD
 subgraph AU[Pipeline authoring]
  AU1[Open visual builder] --> AU2[Load current version or saved draft]
  AU2 --> AU3[Edit verified executable tasks]
  AU3 --> AU4{Configuration is serializable?}
  AU4 -->|No| AU3
  AU4 -->|Yes| AU5[Autosave workspace draft with expected revision]
  AU5 --> AU6[Validate and save immutable version]
  AU6 --> AU7[Publish selected version]
 end
 subgraph RG[Grounded AI Playground]
  RG1[Select workspace knowledge bases and retrieval controls] --> RG2[Retrieve evidence with ACL and consent checks]
  RG2 --> RG3{Sufficient evidence?}
  RG3 -->|No| RG4[Persist abstention]
  RG3 -->|Yes| RG5[Stream guarded model response]
  RG5 --> RG6[Validate citations and persist answer]
  RG5 -. Client disconnect .-> RG7[Cancel provider stream and persist cancellation]
  RG1 --> RG8[Run saved retrieval evaluation]
  RG1 --> RG9[Compare configured allowlisted models]
 end
 AU7 --> C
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
