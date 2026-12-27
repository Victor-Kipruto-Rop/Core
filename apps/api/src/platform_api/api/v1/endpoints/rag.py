"""Permission-aware hybrid retrieval endpoints."""

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Literal, cast
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from platform_shared import get_settings
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ....core.workspace_context import WorkspaceContext, require_workspace_permission
from ....database.session import get_db_session
from ....models.audit import AuditLog
from ....models.dataset import Dataset, DatasetVersion
from ....models.rag import RAGConversation, RAGPromptTemplate, RAGRun
from ....rag.access import (
    external_content_is_authorized,
    load_active_knowledge_bases,
    query_embedding_is_authorized,
)
from ....rag.analytical import (
    AnalyticalQuery,
    build_analytical_statement,
    query_dataset_table,
)
from ....rag.analytical_source import AnalyticalSourceError, load_dataset_table
from ....rag.connection import ProviderConnectionError, load_workspace_model
from ....rag.generation import grounded_messages, has_sufficient_evidence, validate_answer_citations
from ....rag.history import unavailable_run_ids
from ....rag.prompts import render_prompt_template
from ....rag.providers import (
    ChatCompletion,
    ChatStreamEvent,
    LLMProviderError,
    complete_chat,
    stream_chat,
)
from ....rag.retrieval import WorkspaceHybridRetriever
from ....vector.engine import VectorOperationError

router = APIRouter(prefix="/workspaces/{workspace_id}/rag", tags=["rag"])


class RetrievalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=1, max_length=4000)
    knowledge_base_ids: list[UUID] = Field(min_length=1, max_length=20)
    strategy: Literal["semantic", "keyword", "hybrid"] = "hybrid"
    top_k: int = Field(default=10, ge=1, le=50)
    semantic_min_score: float | None = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def unique_knowledge_bases(self) -> "RetrievalRequest":
        if len(set(self.knowledge_base_ids)) != len(self.knowledge_base_ids):
            raise ValueError("knowledge_base_ids must be unique")
        return self


class ConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="New conversation", min_length=1, max_length=255)


class AnswerRequest(RetrievalRequest):
    prompt_template_id: UUID | None = None


class AnalyticalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_id: UUID
    query: AnalyticalQuery


def _conversation_payload(conversation: RAGConversation) -> dict[str, object]:
    return {
        "id": str(conversation.id),
        "workspace_id": str(conversation.workspace_id),
        "title": conversation.title,
        "created_at": conversation.created_at.isoformat(),
        "updated_at": conversation.updated_at.isoformat(),
    }


def _run_payload(run: RAGRun, *, source_access_changed: bool = False) -> dict[str, object]:
    return {
        "id": str(run.id),
        "conversation_id": str(run.conversation_id),
        "query": run.query,
        "answer": None if source_access_changed else run.answer,
        "status": run.status,
        "strategy": run.strategy,
        "top_k": run.top_k,
        "knowledge_base_ids": run.knowledge_base_ids,
        "evidence": [] if source_access_changed else run.evidence,
        "citations": [] if source_access_changed else run.citations,
        "provider": run.provider,
        "model": run.model,
        "input_tokens": run.input_tokens,
        "output_tokens": run.output_tokens,
        "latency_ms": run.latency_ms,
        "error_type": "history_sources_unavailable" if source_access_changed else run.error_type,
        "prompt_template_id": str(run.prompt_template_id) if run.prompt_template_id else None,
        "created_at": run.created_at.isoformat(),
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
    }


async def _owned_conversation(
    session: AsyncSession,
    context: WorkspaceContext,
    workspace_id: UUID,
    conversation_id: UUID,
) -> RAGConversation:
    if context.membership is None:
        raise HTTPException(403, "User-owned conversations require a workspace membership")
    conversation = await session.scalar(
        select(RAGConversation).where(
            RAGConversation.id == conversation_id,
            RAGConversation.workspace_id == workspace_id,
            RAGConversation.owner_user_id == context.membership.user_id,
        )
    )
    if conversation is None:
        raise HTTPException(404, "Conversation is unavailable")
    return conversation


async def _wait_for_request_disconnect(request: Request) -> None:
    while not await request.is_disconnected():  # noqa: ASYNC110 -- the ASGI check is non-blocking.
        await asyncio.sleep(0.1)


@router.post("/retrieve")
async def retrieve(
    workspace_id: UUID,
    body: RetrievalRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    knowledge_bases = await load_active_knowledge_bases(
        session,
        workspace_id,
        body.knowledge_base_ids,
    )
    if knowledge_bases is None:
        raise HTTPException(404, "One or more knowledge bases are unavailable")
    settings = get_settings()
    if body.strategy in {"semantic", "hybrid"} and not query_embedding_is_authorized(
        knowledge_bases,
        settings,
    ):
        raise HTTPException(403, "External query embedding is not authorized")

    try:
        retriever = WorkspaceHybridRetriever(
            session,
            context,
            knowledge_bases,
            strategy=body.strategy,
            top_k=body.top_k,
            semantic_min_score=body.semantic_min_score,
        )
        nodes = await retriever.aretrieve(body.query.strip())
    except VectorOperationError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        if str(exc) == "empty_query":
            raise HTTPException(422, "Query must not be blank") from exc
        raise

    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="rag.retrieve",
            resource_type="rag_query",
            resource_id=uuid4(),
            outcome="success",
            request_id=context.correlation_id,
            created_at=datetime.now(UTC),
            metadata_={
                "knowledge_base_ids": [str(kb.id) for kb in knowledge_bases],
                "strategy": body.strategy,
                "top_k": body.top_k,
                "result_count": len(nodes),
            },
        )
    )
    await session.commit()

    return {
        "items": [
            {
                "citation_id": node.node.node_id,
                "text": node.node.text,
                "score": node.score,
                "source": node.node.metadata,
            }
            for node in nodes
        ]
    }


@router.post("/analytical-query")
async def analytical_query(
    workspace_id: UUID,
    body: AnalyticalRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    dataset = await session.scalar(
        select(Dataset).where(
            Dataset.id == body.dataset_id,
            Dataset.workspace_id == workspace_id,
            Dataset.status == "ready",
        )
    )
    if dataset is None:
        raise HTTPException(404, "Dataset is unavailable")
    version = await session.scalar(
        select(DatasetVersion)
        .where(
            DatasetVersion.dataset_id == dataset.id,
            DatasetVersion.workspace_id == workspace_id,
            DatasetVersion.publication_status.in_(("COMMITTED", "committed")),
        )
        .order_by(DatasetVersion.version_number.desc())
        .limit(1)
    )
    if version is None or version.integrity_status != "verified":
        raise HTTPException(404, "Dataset snapshot is unavailable")
    schema_properties = dataset.schema_definition.get("properties")
    if isinstance(schema_properties, dict):
        properties = cast(dict[object, object], schema_properties)
        allowed_fields: set[str] = {field for field in properties if isinstance(field, str)}
    else:
        allowed_fields = set()
    try:
        build_analytical_statement(body.query, allowed_fields)
    except ValueError as exc:
        raise HTTPException(422, "Analytical query references invalid dataset fields") from exc

    try:
        table = await load_dataset_table(session, workspace_id, version)
    except AnalyticalSourceError as exc:
        status_code = 413 if str(exc) == "dataset_snapshot_too_large" else 503
        raise HTTPException(status_code, "Dataset snapshot cannot be queried safely") from exc
    if not allowed_fields.issubset(set(table.column_names)):
        raise HTTPException(503, "Dataset snapshot does not match its registered schema")
    try:
        rows = await asyncio.to_thread(
            query_dataset_table,
            table,
            body.query,
            allowed_fields,
        )
    except ValueError as exc:
        raise HTTPException(422, "Analytical query is invalid for this dataset") from exc

    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id if context.membership else None,
            actor_type=context.principal.principal_type,
            action="rag.analytical_retrieve",
            resource_type="dataset",
            resource_id=dataset.id,
            outcome="success",
            request_id=context.correlation_id,
            created_at=datetime.now(UTC),
            metadata_={
                "dataset_version_id": str(version.id),
                "selected_fields": body.query.columns or body.query.group_by,
                "filter_count": len(body.query.filters),
                "aggregation_count": len(body.query.aggregations),
                "result_count": len(rows),
            },
        )
    )
    await session.commit()
    return {
        "dataset_id": str(dataset.id),
        "dataset_version_id": str(version.id),
        "items": rows,
    }


@router.post("/conversations", status_code=201)
async def create_conversation(
    workspace_id: UUID,
    body: ConversationCreate,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if context.membership is None:
        raise HTTPException(403, "User-owned conversations require a workspace membership")
    conversation = RAGConversation(
        workspace_id=workspace_id,
        owner_user_id=context.membership.user_id,
        title=body.title.strip(),
    )
    if not conversation.title:
        raise HTTPException(422, "Conversation title must not be blank")
    session.add(conversation)
    await session.commit()
    return _conversation_payload(conversation)


@router.get("/conversations")
async def list_conversations(
    workspace_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    if context.membership is None:
        raise HTTPException(403, "User-owned conversations require a workspace membership")
    conversations = list(
        (
            await session.scalars(
                select(RAGConversation)
                .where(
                    RAGConversation.workspace_id == workspace_id,
                    RAGConversation.owner_user_id == context.membership.user_id,
                )
                .order_by(RAGConversation.updated_at.desc())
                .limit(100)
            )
        ).all()
    )
    return {"items": [_conversation_payload(conversation) for conversation in conversations]}


@router.get("/conversations/{conversation_id}")
async def get_conversation(
    workspace_id: UUID,
    conversation_id: UUID,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    conversation = await _owned_conversation(session, context, workspace_id, conversation_id)
    runs = list(
        (
            await session.scalars(
                select(RAGRun)
                .where(
                    RAGRun.workspace_id == workspace_id,
                    RAGRun.conversation_id == conversation.id,
                )
                .order_by(RAGRun.created_at)
            )
        ).all()
    )
    unavailable = await unavailable_run_ids(session, context, runs)
    return {
        "conversation": _conversation_payload(conversation),
        "turns": [_run_payload(run, source_access_changed=run.id in unavailable) for run in runs],
    }


@router.post("/conversations/{conversation_id}/turns")
async def answer_conversation(
    workspace_id: UUID,
    conversation_id: UUID,
    body: AnswerRequest,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> dict[str, object]:
    conversation = await _owned_conversation(session, context, workspace_id, conversation_id)
    if context.membership is None:
        raise HTTPException(403, "User-owned conversations require a workspace membership")
    knowledge_bases = await load_active_knowledge_bases(
        session,
        workspace_id,
        body.knowledge_base_ids,
    )
    if knowledge_bases is None:
        raise HTTPException(404, "One or more knowledge bases are unavailable")
    try:
        workspace_model = await load_workspace_model(
            session,
            workspace_id,
            context.workspace.settings.get("workspace_setup"),
        )
    except ProviderConnectionError as exc:
        raise HTTPException(
            409, detail={"code": "WORKSPACE_AI_CONNECTION_REQUIRED", "message": str(exc)}
        ) from None
    settings = get_settings()
    if body.strategy in {"semantic", "hybrid"} and not query_embedding_is_authorized(
        knowledge_bases,
        settings,
    ):
        raise HTTPException(403, "External query embedding is not authorized")

    question = body.query.strip()
    if not question:
        raise HTTPException(422, "Query must not be blank")
    prompt_template = None
    additional_instructions = None
    if body.prompt_template_id is not None:
        prompt_template = await session.scalar(
            select(RAGPromptTemplate).where(
                RAGPromptTemplate.id == body.prompt_template_id,
                RAGPromptTemplate.workspace_id == workspace_id,
            )
        )
        if prompt_template is None:
            raise HTTPException(404, "Prompt template is unavailable")
        additional_instructions = render_prompt_template(
            prompt_template.template,
            {
                "question": question,
                "knowledge_base_names": ", ".join(kb.name for kb in knowledge_bases),
                "retrieval_strategy": body.strategy,
                "top_k": str(body.top_k),
            },
        )
    run = RAGRun(
        workspace_id=workspace_id,
        conversation_id=conversation.id,
        created_by_user_id=context.membership.user_id,
        query=question,
        status="retrieving",
        strategy=body.strategy,
        top_k=body.top_k,
        knowledge_base_ids=[str(kb.id) for kb in knowledge_bases],
        evidence=[],
        citations=[],
        prompt_template_id=prompt_template.id if prompt_template else None,
    )
    session.add(run)
    await session.commit()

    try:
        retriever = WorkspaceHybridRetriever(
            session,
            context,
            knowledge_bases,
            strategy=body.strategy,
            top_k=body.top_k,
            semantic_min_score=body.semantic_min_score,
        )
        nodes = await retriever.aretrieve(question)
    except VectorOperationError as exc:
        run.status = "failed"
        run.error_type = str(exc)[:100]
        run.completed_at = datetime.now(UTC)
        await session.commit()
        raise HTTPException(503, str(exc)) from exc

    evidence: list[dict[str, object]] = [
        {
            "citation_id": node.node.node_id,
            "text": node.node.text,
            "score": node.score,
            "source": node.node.metadata,
        }
        for node in nodes
    ]
    run.evidence = evidence
    conversation.updated_at = datetime.now(UTC)
    if conversation.title == "New conversation":
        conversation.title = question[:255]
    if not has_sufficient_evidence(evidence):
        run.status = "abstained"
        run.answer = "I don't have enough evidence to answer that question."
        run.completed_at = datetime.now(UTC)
        await session.commit()
        return _run_payload(run)

    external_content_authorized = await external_content_is_authorized(
        session,
        workspace_id,
        evidence,
    )
    run.status = "generating"
    await session.commit()

    try:
        completion = await complete_chat(
            grounded_messages(question, evidence, additional_instructions),
            external_content_authorized=external_content_authorized,
            workspace_model=workspace_model,
        )
        evidence_by_id: dict[str, dict[str, object]] = {}
        for item in evidence:
            citation_id = item.get("citation_id")
            if isinstance(citation_id, str):
                evidence_by_id[citation_id] = item
        citation_ids = validate_answer_citations(completion.content, set(evidence_by_id))
    except LLMProviderError as exc:
        run.status = "failed"
        run.error_type = exc.code[:100]
        run.completed_at = datetime.now(UTC)
        await session.commit()
        status_code = (
            403
            if exc.code == "external_provider_not_authorized"
            else 502
            if exc.code.startswith("answer_")
            else 503
        )
        raise HTTPException(status_code, exc.code) from exc

    run.answer = completion.content
    run.citations = [
        {
            "citation_id": citation_id,
            "source": evidence_by_id[citation_id].get("source", {}),
        }
        for citation_id in citation_ids
    ]
    run.status = "completed"
    run.provider = completion.provider
    run.model = completion.model
    run.input_tokens = completion.input_tokens
    run.output_tokens = completion.output_tokens
    run.latency_ms = completion.latency_ms
    run.completed_at = datetime.now(UTC)
    session.add(
        AuditLog(
            workspace_id=workspace_id,
            actor_id=context.membership.user_id,
            actor_type=context.principal.principal_type,
            action="rag.answer",
            resource_type="rag_run",
            resource_id=run.id,
            outcome="success",
            request_id=context.correlation_id,
            created_at=datetime.now(UTC),
            metadata_={
                "conversation_id": str(conversation.id),
                "knowledge_base_ids": [str(kb.id) for kb in knowledge_bases],
                "strategy": body.strategy,
                "evidence_count": len(evidence),
                "citation_count": len(citation_ids),
            },
        )
    )
    await session.commit()
    return _run_payload(run)


@router.post("/conversations/{conversation_id}/turns/stream")
async def stream_conversation_answer(
    workspace_id: UUID,
    conversation_id: UUID,
    body: AnswerRequest,
    request: Request,
    context: WorkspaceContext = Depends(require_workspace_permission("datasets.read")),
    session: AsyncSession = Depends(get_db_session),
) -> StreamingResponse:
    conversation = await _owned_conversation(session, context, workspace_id, conversation_id)
    if context.membership is None:
        raise HTTPException(403, "User-owned conversations require a workspace membership")
    membership = context.membership
    knowledge_bases = await load_active_knowledge_bases(
        session,
        workspace_id,
        body.knowledge_base_ids,
    )
    if knowledge_bases is None:
        raise HTTPException(404, "One or more knowledge bases are unavailable")
    try:
        workspace_model = await load_workspace_model(
            session,
            workspace_id,
            context.workspace.settings.get("workspace_setup"),
        )
    except ProviderConnectionError as exc:
        raise HTTPException(
            409, detail={"code": "WORKSPACE_AI_CONNECTION_REQUIRED", "message": str(exc)}
        ) from None
    settings = get_settings()
    if body.strategy in {"semantic", "hybrid"} and not query_embedding_is_authorized(
        knowledge_bases,
        settings,
    ):
        raise HTTPException(403, "External query embedding is not authorized")

    question = body.query.strip()
    if not question:
        raise HTTPException(422, "Query must not be blank")
    prompt_template = None
    additional_instructions = None
    if body.prompt_template_id is not None:
        prompt_template = await session.scalar(
            select(RAGPromptTemplate).where(
                RAGPromptTemplate.id == body.prompt_template_id,
                RAGPromptTemplate.workspace_id == workspace_id,
            )
        )
        if prompt_template is None:
            raise HTTPException(404, "Prompt template is unavailable")
        additional_instructions = render_prompt_template(
            prompt_template.template,
            {
                "question": question,
                "knowledge_base_names": ", ".join(kb.name for kb in knowledge_bases),
                "retrieval_strategy": body.strategy,
                "top_k": str(body.top_k),
            },
        )

    run = RAGRun(
        workspace_id=workspace_id,
        conversation_id=conversation.id,
        created_by_user_id=membership.user_id,
        query=question,
        status="retrieving",
        strategy=body.strategy,
        top_k=body.top_k,
        knowledge_base_ids=[str(kb.id) for kb in knowledge_bases],
        evidence=[],
        citations=[],
        prompt_template_id=prompt_template.id if prompt_template else None,
    )
    session.add(run)
    await session.commit()
    try:
        retriever = WorkspaceHybridRetriever(
            session,
            context,
            knowledge_bases,
            strategy=body.strategy,
            top_k=body.top_k,
            semantic_min_score=body.semantic_min_score,
        )
        nodes = await retriever.aretrieve(question)
    except VectorOperationError as exc:
        run.status = "failed"
        run.error_type = str(exc)[:100]
        run.completed_at = datetime.now(UTC)
        await session.commit()
        raise HTTPException(503, str(exc)) from exc

    evidence: list[dict[str, object]] = [
        {
            "citation_id": node.node.node_id,
            "text": node.node.text,
            "score": node.score,
            "source": node.node.metadata,
        }
        for node in nodes
    ]
    run.evidence = evidence
    conversation.updated_at = datetime.now(UTC)
    if conversation.title == "New conversation":
        conversation.title = question[:255]
    evidence_by_id: dict[str, dict[str, object]] = {}
    for item in evidence:
        citation_id = item.get("citation_id")
        if isinstance(citation_id, str):
            evidence_by_id[citation_id] = item
    await session.commit()

    async def stream_events() -> AsyncIterator[str]:
        if not has_sufficient_evidence(evidence):
            run.status = "abstained"
            run.answer = "I don't have enough evidence to answer that question."
            run.completed_at = datetime.now(UTC)
            await session.commit()
            yield "event: complete\ndata: " + json.dumps(_run_payload(run)) + "\n\n"
            return

        external_content_authorized = await external_content_is_authorized(
            session,
            workspace_id,
            evidence,
        )
        run.status = "generating"
        await session.commit()
        completion: ChatCompletion | None = None
        disconnect_task = asyncio.create_task(_wait_for_request_disconnect(request))
        provider_stream = stream_chat(
            grounded_messages(question, evidence, additional_instructions),
            external_content_authorized=external_content_authorized,
            workspace_model=workspace_model,
        )
        try:
            while True:
                next_event: asyncio.Future[ChatStreamEvent] = asyncio.ensure_future(
                    anext(provider_stream)
                )
                completed, _ = await asyncio.wait(
                    (next_event, disconnect_task),
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if disconnect_task in completed:
                    next_event.cancel()
                    await asyncio.gather(next_event, return_exceptions=True)
                    run.status = "cancelled"
                    run.error_type = "request_cancelled"
                    run.completed_at = datetime.now(UTC)
                    await session.commit()
                    return
                try:
                    event = next_event.result()
                except StopAsyncIteration:
                    break
                if event.completion is not None:
                    completion = event.completion
                elif event.content:
                    yield ("event: delta\ndata: " + json.dumps({"text": event.content}) + "\n\n")
            if completion is None:
                raise LLMProviderError("invalid_provider_response")
            citation_ids = validate_answer_citations(
                completion.content,
                set(evidence_by_id),
            )
        except (asyncio.CancelledError, GeneratorExit):
            run.status = "cancelled"
            run.error_type = "request_cancelled"
            run.completed_at = datetime.now(UTC)
            await session.commit()
            raise
        except LLMProviderError as exc:
            run.status = "failed"
            run.error_type = exc.code[:100]
            run.completed_at = datetime.now(UTC)
            await session.commit()
            yield (
                "event: error\ndata: "
                + json.dumps({"error_type": exc.code, "run": _run_payload(run)})
                + "\n\n"
            )
            return
        finally:
            disconnect_task.cancel()
            await asyncio.gather(disconnect_task, return_exceptions=True)

        run.answer = completion.content
        run.citations = [
            {
                "citation_id": citation_id,
                "source": evidence_by_id[citation_id].get("source", {}),
            }
            for citation_id in citation_ids
        ]
        run.status = "completed"
        run.provider = completion.provider
        run.model = completion.model
        run.input_tokens = completion.input_tokens
        run.output_tokens = completion.output_tokens
        run.latency_ms = completion.latency_ms
        run.completed_at = datetime.now(UTC)
        session.add(
            AuditLog(
                workspace_id=workspace_id,
                actor_id=membership.user_id,
                actor_type=context.principal.principal_type,
                action="rag.answer_stream",
                resource_type="rag_run",
                resource_id=run.id,
                outcome="success",
                request_id=context.correlation_id,
                created_at=datetime.now(UTC),
                metadata_={
                    "conversation_id": str(conversation.id),
                    "knowledge_base_ids": [str(kb.id) for kb in knowledge_bases],
                    "strategy": body.strategy,
                    "evidence_count": len(evidence),
                    "citation_count": len(citation_ids),
                },
            )
        )
        await session.commit()
        yield "event: complete\ndata: " + json.dumps(_run_payload(run)) + "\n\n"

    return StreamingResponse(
        stream_events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
