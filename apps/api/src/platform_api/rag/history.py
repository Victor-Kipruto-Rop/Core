"""Recheck source visibility before returning persisted conversation text."""

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.workspace_context import WorkspaceContext
from ..models.rag import RAGRun
from ..models.storage import StorageObject
from ..models.vector import IndexedChunk, IndexedDocument
from ..vector.access import document_access_filter


def _source_chunk(item: dict[str, object]) -> UUID | None:
    value = item.get("citation_id")
    if not isinstance(value, str):
        return None
    try:
        return UUID(value)
    except ValueError:
        return None


async def unavailable_run_ids(
    session: AsyncSession,
    context: WorkspaceContext,
    runs: list[RAGRun],
) -> set[UUID]:
    """Revoke generated text as a whole when any grounding excerpt is unavailable."""
    refs_by_run = {
        run.id: {_source_chunk(item) for item in [*run.evidence, *run.citations]} for run in runs
    }
    chunk_ids = {
        chunk_id
        for chunk_ids in refs_by_run.values()
        for chunk_id in chunk_ids
        if chunk_id is not None
    }
    visible: set[UUID | None] = set()
    if chunk_ids:
        workspace_id = context.workspace.id
        ordered = sorted(chunk_ids)
        for start in range(0, len(chunk_ids), 5000):
            # A conversation can contain many historical turns. Bound each parameter batch.
            batch = ordered[start : start + 5000]
            visible.update(
                (
                    await session.scalars(
                        select(IndexedChunk.id)
                        .join(IndexedDocument, IndexedDocument.id == IndexedChunk.document_id)
                        .join(StorageObject, StorageObject.id == IndexedDocument.storage_object_id)
                        .where(
                            IndexedChunk.id.in_(batch),
                            IndexedChunk.workspace_id == workspace_id,
                            IndexedDocument.workspace_id == workspace_id,
                            IndexedDocument.status == "completed",
                            IndexedChunk.version == IndexedDocument.version,
                            StorageObject.workspace_id == workspace_id,
                            StorageObject.deleted_at.is_(None),
                            document_access_filter(workspace_id, context),
                        )
                    )
                ).all()
            )
    return {run_id for run_id, refs in refs_by_run.items() if not refs.issubset(visible)}
