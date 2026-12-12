# Technology Infrastructure

```mermaid
flowchart TD
 A[External sources] --> B[Airbyte / dlt / custom connectors]
 B --> C[Dagster]
 C --> D[Celery / Redis workers]
 D --> E[Python / Polars / DuckDB]
 E --> F[Great Expectations]
 F --> G{Quality check}
 G -->|Pass| H[S3 / R2 / MinIO]
 G -->|Fail| I[Quarantine and retry]
 H --> J[Parquet / Iceberg]
 J --> K[DuckDB SQL analytics]
 J --> L[LlamaIndex parsing and chunking]
 L --> M[Authorized OpenAI embeddings]
 M --> N[Qdrant]
 Z[Optional Ollama profile] -.-> D
 O[Next.js dashboard] <--> P[FastAPI]
 P <--> Q[PostgreSQL metadata]
 P <--> C
 P <--> R[RAG query engine]
 R <--> N & K
 R --> S[LiteLLM] --> T[Authorized OpenAI LLM]
 D -->|Authorized document embeddings| T
 P -->|Authorized generation| T
 T --> R
 B & C & D & E & F & H & N & P & R -.-> U[OpenTelemetry]
 U --> V[Prometheus / Loki / Tempo]
 V --> W[Grafana]
 V --> X[Alertmanager] --> Y[Email / Slack / webhooks]
```
