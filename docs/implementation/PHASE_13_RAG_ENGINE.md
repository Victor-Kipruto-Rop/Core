# Phase 13: RAG Engine

- Objective: Add grounded, permission-aware retrieval and answer generation.
- Scope: Hybrid semantic and analytical retrieval, reranking, citation assembly, provider authorization and evidence controls.
- Dependencies: Vector indexing, SQL safety and workspace authentication.
- Status: In progress. The verified implementation currently covers authenticated hybrid evidence retrieval only; it does not generate answers.
- Implemented: A backend-only LiteLLM provider adapter with explicit external-content authorization, plus a LlamaIndex retriever that combines Qdrant semantic search and PostgreSQL full-text search using reciprocal-rank fusion. Final PostgreSQL checks enforce workspace/document ACLs, current completed document versions and non-deleted source objects. Results include chunk provenance and the retrieval audit excludes query text.
- Schema: Migration `9b14d2c8a6f1` adds a generated PostgreSQL `tsvector` column and GIN index on indexed chunks. See [ADR-034](../architecture/decisions/ADR-034-phase-13-hybrid-retrieval.md).
- Verification: See the [Phase 13 checklist](PHASE_13_CHECKLIST.md) and [test report](PHASE_13_TEST_REPORT.md) for exact evidence and outstanding acceptance.
- Remaining: Conversation and retrieval-run persistence, evidence sufficiency, grounded generation and validated citations, safe analytical SQL, streaming cancellation, dashboard integration, authorized real-provider calls, authenticated browser evidence, provider usage/cost acceptance, and scale/relevance benchmarks.
- Definition of done: All required workflows and acceptance tests pass, production provider and browser evidence is recorded, documentation reflects limitations, and no unsupported answer can be generated.
