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
 J --> J2{Hybrid strategy?}
 J2 -->|Yes| J3[Locally rerank authorized candidates with BM25]
 J2 -->|No| K[Return text with chunk and source provenance]
 J3 --> K
 K --> L[Audit retrieval metadata without query text]
 L --> M([Evidence response])
 M --> N[Persist retrieval run and check evidence sufficiency]
 N -->|Insufficient| O([Persist abstention])
 N -->|Sufficient| P{External LLM transmission authorized for every source?}
 P -->|No| Q([Persist authorization failure])
 P -->|Yes or internal provider| R[Generate answer and validate citation IDs]
 R --> S([Persist answer, citations and provider usage])
```
