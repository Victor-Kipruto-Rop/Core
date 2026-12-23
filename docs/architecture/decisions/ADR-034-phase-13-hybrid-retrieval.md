# ADR-034: Phase 13 permission-aware hybrid retrieval

- Status: Accepted; live retrieval acceptance has passed with deterministic test embeddings.
- Context: Phase 12 stores chunk text and provenance in PostgreSQL and semantic vectors in Qdrant. Hybrid retrieval must preserve document grants, workspace isolation, current document versions, and source-object state across both stores.
- Decision: Keep semantic retrieval in Qdrant and add a PostgreSQL generated `tsvector` column with a GIN index for lexical retrieval. Rank each source independently, fuse candidates with reciprocal-rank fusion, then reload candidates through PostgreSQL predicates for workspace, current document version, completed indexing state, non-deleted storage object, and the shared document ACL. For hybrid requests, rerank only the authorized candidates locally with bounded BM25 over their text, blending 70% normalized fused rank and 30% normalized lexical score. This stage makes no provider call and cannot transmit source content. Return chunk text with stable source identifiers and offsets. Persisted answer generation is governed separately by [ADR-036](ADR-036-phase-13-grounded-answer-generation.md).
- Consequences: PostgreSQL stores one derived search vector per chunk and maintains its GIN index during writes. Retrieval has a final authoritative ACL/version check even if Qdrant payloads are stale. The `simple` text-search configuration avoids language-specific stemming but can be refined if relevance evaluation warrants it.
- Limits: The local reranker is lexical, not a cross-encoder. Corpus-level relevance gains, streaming cancellation and scale benchmarks remain unverified; see the Phase 13 test report for local-provider browser evidence.

## Implementation note: retrieval result boundary

Core owns the source chunk and scored result types. SQL and vector queries, permission
filters, score fusion, and citation metadata stay in the existing retriever. Core does
not need a third-party result wrapper or its image-processing dependencies. The
response continues to emit source text unchanged, separate from provenance metadata.
