# Phase 14: Visual Builder and Advanced AI Playground

- **Status:** In progress; implementation is partial and the phase is not accepted.
- **Objective:** Provide visual pipeline authoring and a grounded AI Playground with managed prompts, retrieval evaluation, model comparison, streaming, and cancellation.
- **Architecture references:** [Pipeline execution flow](../../flowcharts/03-pipeline-execution.md), [ADR-020](../architecture/decisions/ADR-020-phase-06-orchestration-integration.md), [ADR-034](../architecture/decisions/ADR-034-phase-13-hybrid-retrieval.md), [ADR-036](../architecture/decisions/ADR-036-phase-13-grounded-answer-generation.md), [ADR-039](../architecture/decisions/ADR-039-phase-14-pipeline-draft-autosave.md), and [ADR-040](../architecture/decisions/ADR-040-phase-14-ai-playground-workflows.md).
- **Scope boundary:** Reuse the executable task registry, existing pipeline/Dagster execution, and existing RAG APIs. Do not present unavailable task types as executable or store credentials in graph definitions.

## Implemented and locally verified

- The pipeline task catalog is derived from registered executable tasks and includes descriptions, categories, and required configuration.
- Three templates create pipelines from existing executable source/storage tasks and refer to workspace data sources by ID.
- The visual builder loads an existing version or server-persisted draft, restores canvas positions, supports editing/search/duplication/undo-redo, and debounces workspace-scoped draft autosaves with optimistic revisions.
- Graph payloads are size-bounded and reject inline secret-bearing keys. Saving an immutable version removes its draft; a pipeline with an unsaved draft cannot be published.
- The RAG Playground exposes its existing `top_k` and semantic threshold options and displays persisted provider/model/token/timing metadata.
- Workspace prompt templates support create, update, list, and delete with optimistic revisions, workspace scoping, constrained placeholders, and audit events. Template instructions remain subordinate to fixed grounding/citation requirements.
- Evaluation sets support workspace-scoped CRUD; runs record per-case retrieval results and aggregate Precision@k, Recall@k, and mean reciprocal rank.
- Model comparisons accept only configured model names, retrieve evidence once for all selected models, preserve source/provider consent checks, validate citations, and persist results.
- RAG answers can stream over SSE. A client disconnect cancels provider iteration and marks the persisted run as cancelled; the final answer is stored only after citation validation.
- The Playground provides prompt editing/selection, evaluation creation and runs, model selection/comparison, streamed answer text, and a cancel action.
- Focused API and dashboard tests cover graph serialization, draft revision conflicts, task/template availability, prompt validation/selection, stream parsing/cancellation, and evaluation metrics. See the [Phase 14 test report](./PHASE_14_TEST_REPORT.md).

## Remaining acceptance

- The two Phase 14 migrations have not been applied to isolated PostgreSQL, and live schema drift is not verified.
- Performance thresholds, accessibility and browser end-to-end checks, draft concurrency/recovery, complete pipeline execution acceptance, and authorized external-provider acceptance remain open.
- Phase 14 is not accepted. See the [Phase 14 checklist](./PHASE_14_CHECKLIST.md) and [completion status](./PHASE_14_COMPLETION_REPORT.md).

## Verification state

The local test and quality evidence, including any remaining blockers, is recorded in the [test report](./PHASE_14_TEST_REPORT.md). Do not treat this phase as complete until every required acceptance item has evidence and the remaining scope is implemented or explicitly descoped by the project owner.
