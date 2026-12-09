# Hybrid Rag Query

```mermaid
flowchart TD
 U([Authenticated query]) --> A[FastAPI workspace route]
 A --> B[Require datasets.read and load active knowledge bases]
 B --> C{Retrieval strategy}
 C -->|Semantic or hybrid| D[Check per-knowledge-base external embedding authorization]
 D --> E[Quota-aware query embedding]
 E --> F[Qdrant search filtered by workspace and document grants]
 C -->|Keyword or hybrid| G[PostgreSQL full-text search through GIN index]
 F & G --> H[Reciprocal-rank fusion]
 H --> I[Reload candidate chunks through PostgreSQL]
 I --> J[Recheck workspace, ACL, current version, indexing state and source deletion]
 J --> K[Return text with chunk and source provenance]
 K --> L[Audit retrieval metadata without query text]
 L --> M([Evidence response; answer generation not implemented])

 subgraph Planned[Planned Phase 13 work]
 N[Evidence sufficiency and safe analytical SQL]
 O[Grounded LLM generation with validated citations]
 P[Persist conversations, usage and retrieval runs]
 Q[Streaming cancellation and dashboard workflow]
 end
 M -. future .-> N --> O --> P --> Q
```
