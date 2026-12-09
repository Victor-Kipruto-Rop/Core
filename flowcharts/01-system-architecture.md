# System Architecture

```mermaid
flowchart TD
 subgraph Sources
 A[REST / GraphQL APIs]
 B[SQL / NoSQL databases]
 C[CSV / JSON / Excel datasets]
 D[PDF / Documents]
 E[Web / RSS]
 F[Webhooks / IoT]
 end
 A & B & C & D & E & F --> G[Universal connector engine]
 G --> H[Authentication and scheduling]
 H --> I[Queue / event bus]
 I --> J[Extract data]
 J --> K[Bronze raw cloud storage]
 K --> L[Schema validation]
 L --> M{Valid?}
 M -->|No| N[Quarantine / dead letter queue]
 M -->|Yes| O[Clean transform deduplicate enrich]
 O --> P[Silver processed storage]
 P --> Q[Gold curated storage]
 Q --> R[SQL analytics]
 Q --> S[Document parsing and chunking]
 S --> T[Embeddings]
 T --> U[Vector database]
 V[AI assistant / API / search] --> W[Query router]
 W --> R & X[Hybrid retrieval]
 U --> X --> Y[Reranking]
 R & Y --> Z[Context assembly and LLM]
 Z --> AA[Answer with citations]
 R --> AB[Analytics dashboard]
 G & I & L & N & Q & U & Z -.-> AC[OpenTelemetry]
 AC --> AD[Metrics / logs / traces]
 AD --> AE[Grafana and alerts]
```
