"""Reusable document ACL predicates for workspace-scoped vector retrieval."""

from uuid import UUID

from sqlalchemy import false, or_, select, true
from sqlalchemy.sql.elements import ColumnElement

from ..core.workspace_context import WorkspaceContext
from ..models.vector import IndexedDocument, IndexedDocumentGrant


def document_access_filter(
    workspace_id: UUID,
    context: WorkspaceContext,
) -> ColumnElement[bool]:
    if "members.update" in context.permissions:
        return true()
    if context.membership is None:
        return false()
    return or_(
        IndexedDocument.owner_user_id == context.membership.user_id,
        IndexedDocument.id.in_(
            select(IndexedDocumentGrant.document_id).where(
                IndexedDocumentGrant.workspace_id == workspace_id,
                IndexedDocumentGrant.user_id == context.membership.user_id,
            )
        ),
    )
