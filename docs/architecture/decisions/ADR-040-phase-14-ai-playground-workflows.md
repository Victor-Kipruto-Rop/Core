# ADR-040: Phase 14 managed AI Playground workflows

- Status: Proposed; implementation exists, but isolated PostgreSQL migration acceptance is pending.
- Context: Phase 14 extends the existing workspace-scoped RAG Playground with reusable prompt guidance, repeatable retrieval evaluation, model comparison, and responsive answer generation. These workflows must not bypass workspace authorization, source-level external-content consent, configured model policy, or citation validation.
- Decision:
  - Persist prompt templates, evaluation sets/runs, and model comparisons as workspace-scoped resources.
  - Restrict prompt interpolation to `question`, `knowledge_base_names`, `retrieval_strategy`, and `top_k`. Render the result as subordinate user-level guidance; fixed grounding and citation requirements remain authoritative.
  - Evaluate document retrieval deterministically using Precision@k, Recall@k, reciprocal rank, and mean reciprocal rank across cases.
  - Retrieve once per comparison and send the same evidence to each selected, allowlisted model. Apply the existing provider and source-consent checks to every provider call.
  - Stream generated text to the client, but persist a successful answer only after citation validation. Cancel provider iteration and persist a cancelled run when the client disconnects.
- Consequences: The Playground supports repeatable prompt/evaluation/comparison workflows while reusing existing RAG authorization and retrieval paths. Model comparison and evaluation runs are synchronous API requests and remain subject to the configured request/provider limits.
- Verification limits: Unit tests cover prompt validation, evaluation metrics, provider allowlisting/streaming, stream cancellation, and route registration. Applying the schema migration to isolated PostgreSQL, live persistence checks, browser/accessibility acceptance, and external-provider acceptance remain outstanding.
