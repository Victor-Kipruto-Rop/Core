# Hybrid Rag Query

```mermaid
flowchart TD
 A([User question]) --> B[FastAPI]
 B --> C[Authentication and authorization]
 C --> D{Query type}
 D -->|Semantic| E[Query embedding]
 D -->|Analytical| F[Generate read-only SQL]
 D -->|Hybrid| E & F
 E --> G[Permission-filtered vector search]
 E --> H[Permission-filtered keyword search]
 G & H --> I[Hybrid ranking and reranking]
 F --> J[SQL safety validation]
 J --> K[Execute authorized SQL]
 K --> L[Structured results]
 I & L --> M[Context assembly]
 M --> N{Sufficient evidence?}
 N -->|No| O[Insufficient evidence response]
 N -->|Yes| P[LLM generation]
 P --> Q[Response validation]
 Q --> R[Attach source citations]
 R --> S([Return answer])
 Q -.-> T[Record latency quality and cost]
```
