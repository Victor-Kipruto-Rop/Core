"""Managed prompts, retrieval evaluation, and guarded model comparisons."""

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from platform_shared import get_settings
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.rag import (
    RAGEvaluationRun,
    RAGEvaluationSet,
    RAGModelComparison,
    RAGPromptTemplate,
)
from ....rag.access import (
    external_content_is_authorized,
    load_active_knowledge_bases,
    query_embedding_is_authorized,
)
from ....rag.evaluation import retrieval_metrics
from ....rag.generation import (
    grounded_messages,
    has_sufficient_evidence,
    validate_answer_citations,
)
from ....rag.prompts import render_prompt_template
from ....rag.providers import LLMProviderError, complete_chat
from ....rag.retrieval import WorkspaceHybridRetriever
from ....schemas.playground import (
    EvaluationCase,
    EvaluationRunRequest,
    EvaluationSetCreate,
    EvaluationSetUpdate,
    PromptTemplateCreate,
    PromptTemplateUpdate,
)
from ....vector.engine import VectorOperationError
from .rag import RetrievalRequest

router = APIRouter(prefix="/workspaces/{workspace_id}/rag", tags=["rag"])


def _record_audit(
    session: AsyncSession,
    context: WorkspaceContext,
    workspace_id: UUID,
    action: str,
    resource_type: str,
    resource_id: UUID,
    metadata: dict[str, object],
) -> None:
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            outcome="success",
            request_id=context.correlation_id,
            created_at=datetime.now(UTC),
            metadata_=metadata,
        )
    )


def _prompt_template_payload(template: RAGPromptTemplate) -> dict[str, object]:
    return {
        "id": str(template.id),
        "workspace_id": str(template.workspace_id),
        "name": template.name,
        "description": template.description,
        "template": template.template,
        "revision": template.revision,
        "created_at": template.created_at.isoformat(),
        "updated_at": template.updated_at.isoformat(),
    }


def _evaluation_set_payload(evaluation_set: RAGEvaluationSet) -> dict[str, object]:
    return {
        "id": str(evaluation_set.id),
        "workspace_id": str(evaluation_set.workspace_id),
        "name": evaluation_set.name,
        "description": evaluation_set.description,
        "cases": evaluation_set.cases,
        "revision": evaluation_set.revision,
        "created_at": evaluation_set.created_at.isoformat(),
        "updated_at": evaluation_set.updated_at.isoformat(),
    }


def _evaluation_run_payload(run: RAGEvaluationRun) -> dict[str, object]:
    return {
        "id": str(run.id),
        "evaluation_set_id": str(run.evaluation_set_id),
        "strategy": run.strategy,
        "top_k": run.top_k,
        "status": run.status,
        "metrics": run.metrics,
        "results": run.results,
        "error_type": run.error_type,
        "created_at": run.created_at.isoformat(),
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
    }


def _comparison_payload(comparison: RAGModelComparison) -> dict[str, object]:
    return {
        "id": str(comparison.id),
        "query": comparison.query,
        "strategy": comparison.strategy,
        "top_k": comparison.top_k,
        "knowledge_base_ids": comparison.knowledge_base_ids,
        "prompt_template_id": (
            str(comparison.prompt_template_id) if comparison.prompt_template_id else None
        ),
        "evidence": comparison.evidence,
        "results": comparison.results,
        "status": comparison.status,
        "error_type": comparison.error_type,
        "created_at": comparison.created_at.isoformat(),
        "completed_at": (comparison.completed_at.isoformat() if comparison.completed_at else None),
    }


async def _load_prompt_template(
    session: AsyncSession,
    workspace_id: UUID,
    template_id: UUID | None,
) -> RAGPromptTemplate | None:
    if template_id is None:
        return None
    template = await session.scalar(
        select(RAGPromptTemplate).where(
            RAGPromptTemplate.id == template_id,
            RAGPromptTemplate.workspace_id == workspace_id,
        )
    )
    if template is None:
        raise HTTPException(404, "Prompt template is unavailable")
    return template


@router.get("/prompt-templates")
async def list_prompt_templates(
    workspace_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    templates = list(
        (
            await session.scalars(
                select(RAGPromptTemplate)
                .where(RAGPromptTemplate.workspace_id == workspace_id)
                .order_by(RAGPromptTemplate.updated_at.desc())
            )
        ).all()
    )
    return {"items": [_prompt_template_payload(template) for template in templates]}


@router.post("/prompt-templates", status_code=201)
async def create_prompt_template(
    workspace_id: UUID,
    payload: PromptTemplateCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "Prompt template name must contain at least two characters")
    duplicate = await session.scalar(
        select(RAGPromptTemplate.id).where(
            RAGPromptTemplate.workspace_id == workspace_id,
            RAGPromptTemplate.name == name,
        )
    )
    if duplicate is not None:
        raise HTTPException(409, "A prompt template with this name already exists")
    template = RAGPromptTemplate(
        workspace_id=workspace_id,
        name=name,
        description=payload.description.strip() if payload.description else None,
        template=payload.template.strip(),
        revision=1,
        created_by_user_id=context.membership.user_id if context.membership else None,
        updated_by_user_id=context.membership.user_id if context.membership else None,
    )
    session.add(template)
    await session.flush()
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.prompt_template_created",
        "rag_prompt_template",
        template.id,
        {"revision": template.revision},
    )
    await session.commit()
    await session.refresh(template)
    return _prompt_template_payload(template)


@router.put("/prompt-templates/{template_id}")
async def update_prompt_template(
    workspace_id: UUID,
    template_id: UUID,
    payload: PromptTemplateUpdate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    template = await session.scalar(
        select(RAGPromptTemplate)
        .where(
            RAGPromptTemplate.id == template_id,
            RAGPromptTemplate.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    if template is None:
        raise HTTPException(404, "Prompt template is unavailable")
    if template.revision != payload.expected_revision:
        raise HTTPException(409, "Prompt template changed; reload it before saving")
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "Prompt template name must contain at least two characters")
    duplicate = await session.scalar(
        select(RAGPromptTemplate.id).where(
            RAGPromptTemplate.workspace_id == workspace_id,
            RAGPromptTemplate.name == name,
            RAGPromptTemplate.id != template_id,
        )
    )
    if duplicate is not None:
        raise HTTPException(409, "A prompt template with this name already exists")
    template.name = name
    template.description = payload.description.strip() if payload.description else None
    template.template = payload.template.strip()
    template.revision += 1
    template.updated_by_user_id = context.membership.user_id if context.membership else None
    template.updated_at = datetime.now(UTC)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.prompt_template_updated",
        "rag_prompt_template",
        template.id,
        {"revision": template.revision},
    )
    await session.commit()
    await session.refresh(template)
    return _prompt_template_payload(template)


@router.delete("/prompt-templates/{template_id}", status_code=204)
async def delete_prompt_template(
    workspace_id: UUID,
    template_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    template = await session.scalar(
        select(RAGPromptTemplate)
        .where(
            RAGPromptTemplate.id == template_id,
            RAGPromptTemplate.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    if template is None:
        raise HTTPException(404, "Prompt template is unavailable")
    await session.delete(template)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.prompt_template_deleted",
        "rag_prompt_template",
        template_id,
        {"revision": template.revision},
    )
    await session.commit()


@router.get("/evaluation-sets")
async def list_evaluation_sets(
    workspace_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    evaluation_sets = list(
        (
            await session.scalars(
                select(RAGEvaluationSet)
                .where(RAGEvaluationSet.workspace_id == workspace_id)
                .order_by(RAGEvaluationSet.updated_at.desc())
            )
        ).all()
    )
    return {"items": [_evaluation_set_payload(item) for item in evaluation_sets]}


@router.post("/evaluation-sets", status_code=201)
async def create_evaluation_set(
    workspace_id: UUID,
    payload: EvaluationSetCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "Evaluation set name must contain at least two characters")
    duplicate = await session.scalar(
        select(RAGEvaluationSet.id).where(
            RAGEvaluationSet.workspace_id == workspace_id,
            RAGEvaluationSet.name == name,
        )
    )
    if duplicate is not None:
        raise HTTPException(409, "An evaluation set with this name already exists")
    evaluation_set = RAGEvaluationSet(
        workspace_id=workspace_id,
        name=name,
        description=payload.description.strip() if payload.description else None,
        cases=[case.model_dump(mode="json") for case in payload.cases],
        revision=1,
        created_by_user_id=context.membership.user_id if context.membership else None,
        updated_by_user_id=context.membership.user_id if context.membership else None,
    )
    session.add(evaluation_set)
    await session.flush()
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.evaluation_set_created",
        "rag_evaluation_set",
        evaluation_set.id,
        {"case_count": len(payload.cases), "revision": evaluation_set.revision},
    )
    await session.commit()
    await session.refresh(evaluation_set)
    return _evaluation_set_payload(evaluation_set)


@router.put("/evaluation-sets/{evaluation_set_id}")
async def update_evaluation_set(
    workspace_id: UUID,
    evaluation_set_id: UUID,
    payload: EvaluationSetUpdate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    evaluation_set = await session.scalar(
        select(RAGEvaluationSet)
        .where(
            RAGEvaluationSet.id == evaluation_set_id,
            RAGEvaluationSet.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    if evaluation_set is None:
        raise HTTPException(404, "Evaluation set is unavailable")
    if evaluation_set.revision != payload.expected_revision:
        raise HTTPException(409, "Evaluation set changed; reload it before saving")
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(422, "Evaluation set name must contain at least two characters")
    duplicate = await session.scalar(
        select(RAGEvaluationSet.id).where(
            RAGEvaluationSet.workspace_id == workspace_id,
            RAGEvaluationSet.name == name,
            RAGEvaluationSet.id != evaluation_set_id,
        )
    )
    if duplicate is not None:
        raise HTTPException(409, "An evaluation set with this name already exists")
    evaluation_set.name = name
    evaluation_set.description = payload.description.strip() if payload.description else None
    evaluation_set.cases = [case.model_dump(mode="json") for case in payload.cases]
    evaluation_set.revision += 1
    evaluation_set.updated_by_user_id = context.membership.user_id if context.membership else None
    evaluation_set.updated_at = datetime.now(UTC)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.evaluation_set_updated",
        "rag_evaluation_set",
        evaluation_set.id,
        {"case_count": len(payload.cases), "revision": evaluation_set.revision},
    )
    await session.commit()
    await session.refresh(evaluation_set)
    return _evaluation_set_payload(evaluation_set)


@router.delete("/evaluation-sets/{evaluation_set_id}", status_code=204)
async def delete_evaluation_set(
    workspace_id: UUID,
    evaluation_set_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.delete")),
    session: AsyncSession = Depends(get_db_session),
) -> None:
    evaluation_set = await session.scalar(
        select(RAGEvaluationSet)
        .where(
            RAGEvaluationSet.id == evaluation_set_id,
            RAGEvaluationSet.workspace_id == workspace_id,
        )
        .with_for_update()
    )
    if evaluation_set is None:
        raise HTTPException(404, "Evaluation set is unavailable")
    await session.delete(evaluation_set)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.evaluation_set_deleted",
        "rag_evaluation_set",
        evaluation_set_id,
        {"case_count": len(evaluation_set.cases)},
    )
    await session.commit()


@router.post("/evaluation-sets/{evaluation_set_id}/runs", status_code=201)
async def run_evaluation(
    workspace_id: UUID,
    evaluation_set_id: UUID,
    payload: EvaluationRunRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    evaluation_set = await session.scalar(
        select(RAGEvaluationSet).where(
            RAGEvaluationSet.id == evaluation_set_id,
            RAGEvaluationSet.workspace_id == workspace_id,
        )
    )
    if evaluation_set is None:
        raise HTTPException(404, "Evaluation set is unavailable")
    cases = [EvaluationCase.model_validate(raw_case) for raw_case in evaluation_set.cases]
    all_ids = list(
        dict.fromkeys(
            knowledge_base_id for case in cases for knowledge_base_id in case.knowledge_base_ids
        )
    )
    knowledge_bases = await load_active_knowledge_bases(session, workspace_id, all_ids)
    if knowledge_bases is None:
        raise HTTPException(404, "One or more evaluation knowledge bases are unavailable")
    settings = get_settings()
    if payload.strategy in {"semantic", "hybrid"} and not query_embedding_is_authorized(
        knowledge_bases,
        settings,
    ):
        raise HTTPException(403, "External query embedding is not authorized")
    knowledge_bases_by_id = {
        knowledge_base.id: knowledge_base for knowledge_base in knowledge_bases
    }

    run = RAGEvaluationRun(
        workspace_id=workspace_id,
        evaluation_set_id=evaluation_set.id,
        created_by_user_id=context.membership.user_id if context.membership else None,
        strategy=payload.strategy,
        top_k=payload.top_k,
        status="running",
        metrics={},
        results=[],
    )
    session.add(run)
    await session.commit()
    await session.refresh(run)

    result_rows: list[dict[str, object]] = []
    metric_rows: list[dict[str, float | int]] = []
    for case in cases:
        selected_knowledge_bases = [
            knowledge_bases_by_id[knowledge_base_id]
            for knowledge_base_id in case.knowledge_base_ids
        ]
        retriever = WorkspaceHybridRetriever(
            session,
            context,
            selected_knowledge_bases,
            strategy=payload.strategy,
            top_k=payload.top_k,
        )
        try:
            nodes = await retriever.aretrieve(case.query.strip())
        except VectorOperationError as exc:
            run.status = "failed"
            run.error_type = str(exc)[:100]
            run.results = list(result_rows)
            run.completed_at = datetime.now(UTC)
            await session.commit()
            raise HTTPException(503, "Evaluation retrieval failed") from exc

        ranked_document_ids: list[str] = []
        for node in nodes:
            document_id = node.node.metadata.get("document_id")
            if isinstance(document_id, str):
                ranked_document_ids.append(document_id)
        expected_document_ids = {str(item) for item in case.expected_document_ids}
        metrics = retrieval_metrics(
            expected_document_ids,
            ranked_document_ids,
            payload.top_k,
        )
        metric_rows.append(metrics)
        result_rows.append(
            {
                "query": case.query,
                "expected_document_ids": sorted(expected_document_ids),
                "retrieved_document_ids": list(dict.fromkeys(ranked_document_ids))[: payload.top_k],
                "metrics": metrics,
            }
        )
        # Replace the plain JSON value so SQLAlchemy records each checkpoint.
        run.results = list(result_rows)
        await session.commit()

    run.metrics = {
        "case_count": len(metric_rows),
        "precision_at_k": sum(float(item["precision_at_k"]) for item in metric_rows)
        / len(metric_rows),
        "recall_at_k": sum(float(item["recall_at_k"]) for item in metric_rows) / len(metric_rows),
        "mean_reciprocal_rank": sum(float(item["reciprocal_rank"]) for item in metric_rows)
        / len(metric_rows),
    }
    run.status = "completed"
    run.completed_at = datetime.now(UTC)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.evaluation_run_completed",
        "rag_evaluation_run",
        run.id,
        {
            "evaluation_set_id": str(evaluation_set.id),
            "case_count": len(cases),
            "strategy": payload.strategy,
            "top_k": payload.top_k,
        },
    )
    await session.commit()
    await session.refresh(run)
    return _evaluation_run_payload(run)


@router.get("/evaluation-sets/{evaluation_set_id}/runs")
async def list_evaluation_runs(
    workspace_id: UUID,
    evaluation_set_id: UUID,
    _context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    evaluation_set = await session.scalar(
        select(RAGEvaluationSet.id).where(
            RAGEvaluationSet.id == evaluation_set_id,
            RAGEvaluationSet.workspace_id == workspace_id,
        )
    )
    if evaluation_set is None:
        raise HTTPException(404, "Evaluation set is unavailable")
    runs = list(
        (
            await session.scalars(
                select(RAGEvaluationRun)
                .where(
                    RAGEvaluationRun.workspace_id == workspace_id,
                    RAGEvaluationRun.evaluation_set_id == evaluation_set_id,
                )
                .order_by(RAGEvaluationRun.created_at.desc())
                .limit(50)
            )
        ).all()
    )
    return {"items": [_evaluation_run_payload(run) for run in runs]}


def _workspace_model_settings(context: WorkspaceContext) -> Mapping[str, object]:
    setup = context.workspace.settings.get("workspace_setup")
    return cast(Mapping[str, object], setup) if isinstance(setup, dict) else {}


@router.get("/models")
async def list_comparison_models(
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
) -> dict[str, object]:
    setup = _workspace_model_settings(context)
    if setup.get("ai_workspace_only") or setup.get("ai_selection"):
        value = setup.get("ai_selection")
        selection: Mapping[str, object] = (
            cast(Mapping[str, object], value) if isinstance(value, dict) else {}
        )
        model = selection.get("model")
        return {
            "provider": selection.get("provider"),
            "configured": isinstance(model, str),
            "models": [model] if isinstance(model, str) else [],
            "comparison_enabled": False,
        }
    settings = get_settings()
    models = list(
        dict.fromkeys(
            model
            for model in [settings.rag_llm_model, *settings.rag_llm_comparison_models]
            if model and model.strip()
        )
    )
    return {
        "provider": settings.rag_llm_provider,
        "configured": settings.rag_llm_provider is not None and bool(models),
        "models": models,
        "comparison_enabled": settings.rag_llm_provider is not None and len(models) >= 2,
    }


class ModelComparisonRequest(RetrievalRequest):
    models: list[str]
    prompt_template_id: UUID | None = None


@router.post("/model-comparisons", status_code=201)
async def compare_models(
    workspace_id: UUID,
    body: ModelComparisonRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.update")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    models = [model.strip() for model in body.models]
    if len(models) < 2 or len(models) > 4:
        raise HTTPException(422, "Select between two and four models")
    if any(not model for model in models) or len({model.casefold() for model in models}) != len(
        models
    ):
        raise HTTPException(422, "Comparison model names must be nonempty and unique")
    setup = _workspace_model_settings(context)
    if setup.get("ai_workspace_only") or setup.get("ai_selection"):
        raise HTTPException(
            409,
            detail={
                "code": "WORKSPACE_AI_COMPARISON_NOT_CONFIGURED",
                "message": "Model comparison requires at least two verified workspace models.",
            },
        )
    settings = get_settings()
    configured_models = {
        model for model in [settings.rag_llm_model, *settings.rag_llm_comparison_models] if model
    }
    if not configured_models or any(model not in configured_models for model in models):
        raise HTTPException(422, "Select only models configured for comparison")

    knowledge_bases = await load_active_knowledge_bases(
        session,
        workspace_id,
        body.knowledge_base_ids,
    )
    if knowledge_bases is None:
        raise HTTPException(404, "One or more knowledge bases are unavailable")
    if body.strategy in {"semantic", "hybrid"} and not query_embedding_is_authorized(
        knowledge_bases,
        settings,
    ):
        raise HTTPException(403, "External query embedding is not authorized")
    template = await _load_prompt_template(session, workspace_id, body.prompt_template_id)
    question = body.query.strip()
    if not question:
        raise HTTPException(422, "Query must not be blank")

    comparison = RAGModelComparison(
        workspace_id=workspace_id,
        created_by_user_id=context.membership.user_id if context.membership else None,
        query=question,
        strategy=body.strategy,
        top_k=body.top_k,
        prompt_template_id=template.id if template else None,
        knowledge_base_ids=[str(item.id) for item in knowledge_bases],
        evidence=[],
        results=[],
        status="retrieving",
    )
    session.add(comparison)
    await session.commit()
    await session.refresh(comparison)

    retriever = WorkspaceHybridRetriever(
        session,
        context,
        knowledge_bases,
        strategy=body.strategy,
        top_k=body.top_k,
        semantic_min_score=body.semantic_min_score,
    )
    try:
        nodes = await retriever.aretrieve(question)
    except VectorOperationError as exc:
        comparison.status = "failed"
        comparison.error_type = str(exc)[:100]
        comparison.completed_at = datetime.now(UTC)
        await session.commit()
        raise HTTPException(503, "Model comparison retrieval failed") from exc
    evidence: list[dict[str, object]] = [
        {
            "citation_id": node.node.node_id,
            "text": node.node.text,
            "score": node.score,
            "source": node.node.metadata,
        }
        for node in nodes
    ]
    comparison.evidence = evidence
    if not has_sufficient_evidence(evidence):
        comparison.status = "abstained"
        comparison.completed_at = datetime.now(UTC)
        await session.commit()
        await session.refresh(comparison)
        return _comparison_payload(comparison)

    external_allowed = await external_content_is_authorized(
        session,
        workspace_id,
        evidence,
    )
    instructions = (
        render_prompt_template(
            template.template,
            {
                "question": question,
                "knowledge_base_names": ", ".join(item.name for item in knowledge_bases),
                "retrieval_strategy": body.strategy,
                "top_k": str(body.top_k),
            },
        )
        if template
        else None
    )
    comparison.status = "generating"
    await session.commit()

    evidence_by_id: dict[str, dict[str, object]] = {}
    for item in evidence:
        citation_id = item.get("citation_id")
        if isinstance(citation_id, str):
            evidence_by_id[citation_id] = item
    result_rows: list[dict[str, object]] = []
    for model in models:
        try:
            completion = await complete_chat(
                grounded_messages(question, evidence, instructions),
                external_content_authorized=external_allowed,
                model_override=model,
            )
            citations = validate_answer_citations(
                completion.content,
                set(evidence_by_id),
            )
            result_rows.append(
                {
                    "model": completion.model,
                    "provider": completion.provider,
                    "status": "completed",
                    "answer": completion.content,
                    "citations": [
                        {
                            "citation_id": citation_id,
                            "source": evidence_by_id[citation_id].get("source", {}),
                        }
                        for citation_id in citations
                    ],
                    "input_tokens": completion.input_tokens,
                    "output_tokens": completion.output_tokens,
                    "latency_ms": completion.latency_ms,
                }
            )
        except LLMProviderError as exc:
            result_rows.append(
                {
                    "model": model,
                    "status": "failed",
                    "error_type": exc.code,
                }
            )
    comparison.results = result_rows
    succeeded = sum(row["status"] == "completed" for row in result_rows)
    comparison.status = (
        "completed" if succeeded == len(result_rows) else "partial" if succeeded > 0 else "failed"
    )
    comparison.completed_at = datetime.now(UTC)
    _record_audit(
        session,
        context,
        workspace_id,
        "rag.model_comparison_completed",
        "rag_model_comparison",
        comparison.id,
        {"model_count": len(models), "success_count": succeeded},
    )
    await session.commit()
    await session.refresh(comparison)
    return _comparison_payload(comparison)


@router.get("/model-comparisons")
async def list_model_comparisons(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if context.membership is None:
        raise HTTPException(403, "User-owned comparisons require a workspace membership")
    comparisons = list(
        (
            await session.scalars(
                select(RAGModelComparison)
                .where(
                    RAGModelComparison.workspace_id == workspace_id,
                    RAGModelComparison.created_by_user_id == context.membership.user_id,
                )
                .order_by(RAGModelComparison.created_at.desc())
                .limit(50)
            )
        ).all()
    )
    return {"items": [_comparison_payload(comparison) for comparison in comparisons]}
