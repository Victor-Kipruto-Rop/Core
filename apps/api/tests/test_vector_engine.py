"""Focused Phase 12 chunk and extraction contracts."""

from io import BytesIO
from typing import NoReturn
from uuid import uuid4
from zipfile import ZipFile

import pytest
from openpyxl import Workbook
from platform_api.vector.engine import (
    QdrantIndex,
    VectorOperationError,
    chunk_text,
    embed,
    embedding_cache_key,
    extract_text,
    point_id,
    semantic_chunk_text,
)
from platform_shared import Settings
from pypdf import PdfWriter


def test_chunk_positions_and_ids_are_stable() -> None:
    value = "one two three four five six seven eight nine ten eleven twelve"
    chunks = chunk_text(value, 32, 8)
    assert len(chunks) > 1
    assert [chunk.ordinal for chunk in chunks] == list(range(len(chunks)))
    assert all(chunk.text == value[chunk.start : chunk.end].strip() for chunk in chunks)
    document_id = uuid4()
    assert point_id(document_id, 1, 0) == point_id(document_id, 1, 0)
    assert point_id(document_id, 1, 0) != point_id(document_id, 2, 0)


def test_rejects_invalid_chunk_configuration() -> None:
    with pytest.raises(ValueError, match="invalid_chunk_configuration"):
        chunk_text("hello", 32, 32)


@pytest.mark.parametrize("strategy", ["fixed", "recursive", "token", "heading"])
def test_chunking_strategies_keep_source_spans(strategy: str) -> None:
    text = (
        "# Heading one\n\n"
        + ("alpha beta gamma delta epsilon. " * 12)
        + "\n## Heading two\n\n"
        + ("zeta eta theta iota kappa. " * 12)
    )
    chunks = chunk_text(text, 64, 8, strategy)

    assert len(chunks) > 1
    assert [chunk.ordinal for chunk in chunks] == list(range(len(chunks)))
    assert all(chunk.text == text[chunk.start : chunk.end] for chunk in chunks)
    assert all(chunk.start < chunk.end for chunk in chunks)
    assert all(left.start < right.start for left, right in zip(chunks, chunks[1:], strict=False))


@pytest.mark.asyncio
async def test_semantic_chunking_uses_embeddings_and_preserves_offsets(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fixed_embeddings(
        texts: list[str], provider: str, model: str, dimension: int
    ) -> list[list[float]]:
        assert provider == "ollama"
        assert model == "test-model"
        assert dimension == 2
        return [[1.0, 0.0] for _ in texts]

    monkeypatch.setattr("platform_api.vector.engine.embed", fixed_embeddings)
    text = ("A" * 24) + "\n\n" + ("B" * 24) + "\n\n" + ("C" * 24)

    chunks = await semantic_chunk_text(text, 32, 0, "ollama", "test-model", 2)

    assert len(chunks) == 3
    assert all(chunk.text == text[chunk.start : chunk.end] for chunk in chunks)
    assert [chunk.ordinal for chunk in chunks] == [0, 1, 2]


def test_rejects_unsupported_and_empty_documents() -> None:
    with pytest.raises(VectorOperationError, match="unsupported_document_type"):
        extract_text(b"a", "application/zip")
    with pytest.raises(VectorOperationError, match="empty_or_ocr_required"):
        extract_text(b"  ", "text/plain")
    with pytest.raises(VectorOperationError, match="invalid_pdf_signature"):
        extract_text(b"not pdf", "application/pdf")


def test_html_preserves_blocks_and_excludes_active_content() -> None:
    html = b"<h1>Title</h1><p>First &amp; second</p><script>secret()</script><p>Last</p>"
    result = extract_text(html, "text/html")
    assert "Title\nFirst & second" in result
    assert "Last" in result
    assert "secret" not in result


def test_scanned_pdf_requires_ocr() -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    payload = BytesIO()
    writer.write(payload)
    with pytest.raises(VectorOperationError, match="ocr_required"):
        extract_text(payload.getvalue(), "application/pdf")


def test_docx_extracts_paragraphs_and_rejects_invalid_archive() -> None:
    payload = BytesIO()
    with ZipFile(payload, "w") as archive:
        archive.writestr(
            "word/document.xml",
            b'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            b"<w:body><w:p><w:r><w:t>First paragraph</w:t></w:r></w:p>"
            b"<w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>",
        )
    media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert extract_text(payload.getvalue(), media_type) == "First paragraph\nSecond paragraph"
    with pytest.raises(VectorOperationError, match="invalid_docx_signature"):
        extract_text(b"wrong", media_type)


def test_extracts_xlsx_pptx_xml_and_rtf() -> None:
    workbook = Workbook()
    workbook.active.append(["Name", "Value"])
    workbook.active.append(["alpha", 42])
    spreadsheet = BytesIO()
    workbook.save(spreadsheet)
    assert "alpha | 42" in extract_text(
        spreadsheet.getvalue(),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )

    presentation = BytesIO()
    with ZipFile(presentation, "w") as archive:
        archive.writestr(
            "ppt/slides/slide1.xml",
            b'<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            b'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            b"<p:sp><p:txBody><a:p><a:r><a:t>Quarterly results</a:t></a:r></a:p>"
            b"</p:txBody></p:sp></p:sld>",
        )
    assert "Quarterly results" in extract_text(
        presentation.getvalue(),
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    )
    assert extract_text(b"<root><label>XML content</label></root>", "application/xml") == (
        "XML content"
    )
    assert "RTF content" in extract_text(b"{\\rtf1\\ansi RTF content\\par}", "application/rtf")


def test_embedding_cache_key_is_provider_model_dimension_and_content_specific() -> None:
    first = embedding_cache_key("openai", "text-embedding-3-small", 1536, "hello")
    second = embedding_cache_key("openai", "text-embedding-3-small", 1536, "hello")
    changed = embedding_cache_key("openai", "text-embedding-3-small", 1536, "Hello")

    assert first == second
    assert first != changed


@pytest.mark.asyncio
async def test_openai_without_credentials_never_sends_embedding_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class EmptyCache:
        closed: bool = False

        async def mget(self, keys: list[str]) -> list[None]:
            return [None for _ in keys]

        async def aclose(self) -> None:
            self.closed = True

    cache = EmptyCache()

    def create_cache(*args: object, **kwargs: object) -> EmptyCache:
        return cache

    def reject_http_client(*args: object, **kwargs: object) -> NoReturn:
        pytest.fail("Embedding request must not be sent")

    monkeypatch.setattr(
        "platform_api.vector.engine.get_settings",
        lambda: Settings(embedding_openai_api_key=None),
    )
    monkeypatch.setattr(
        "platform_api.vector.engine.redis_async.Redis.from_url",
        create_cache,
    )
    monkeypatch.setattr(
        "platform_api.vector.engine.httpx.AsyncClient",
        reject_http_client,
    )

    with pytest.raises(VectorOperationError, match="embedding_credentials_unavailable"):
        await embed(["synthetic text"], "openai", "text-embedding-3-small", 1536)

    assert cache.closed


@pytest.mark.asyncio
async def test_collection_creation_only_on_missing_collection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    async def unavailable(
        self: QdrantIndex, method: str, path: str, payload: object = None
    ) -> dict[str, object]:
        calls.append(method)
        raise VectorOperationError("vector_store_unavailable")

    monkeypatch.setattr(QdrantIndex, "_request", unavailable)
    with pytest.raises(VectorOperationError, match="vector_store_unavailable"):
        await QdrantIndex().ensure_collection("example", 3)
    assert calls == ["GET"]

    async def missing(
        self: QdrantIndex, method: str, path: str, payload: object = None
    ) -> dict[str, object]:
        calls.append(method)
        if method == "GET":
            raise VectorOperationError("vector_collection_not_found")
        return {}

    calls.clear()
    monkeypatch.setattr(QdrantIndex, "_request", missing)
    await QdrantIndex().ensure_collection("example", 3)
    assert calls == ["GET", "PUT"]


@pytest.mark.asyncio
async def test_search_filters_to_document_owner_or_explicit_grant(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    request_payloads: list[dict[str, object]] = []

    async def capture(
        self: QdrantIndex, method: str, path: str, payload: dict[str, object] | None = None
    ) -> dict[str, object]:
        assert method == "POST"
        request_payloads.append(payload or {})
        return {"result": []}

    monkeypatch.setattr(QdrantIndex, "_request", capture)
    workspace_id = uuid4()
    user_id = uuid4()
    await QdrantIndex().search("collection", [0.0, 1.0], workspace_id, 10, user_id=user_id)
    filters = request_payloads[0]["filter"]
    assert isinstance(filters, dict)
    assert len(filters["should"]) == 2
    assert request_payloads[0]["limit"] == 10


@pytest.mark.asyncio
async def test_search_without_document_identity_returns_no_hits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def unexpected_request(
        self: QdrantIndex, method: str, path: str, payload: dict[str, object] | None = None
    ) -> dict[str, object]:
        raise AssertionError("Qdrant must not be queried without a document identity")

    monkeypatch.setattr(QdrantIndex, "_request", unexpected_request)
    result = await QdrantIndex().search("collection", [0.0, 1.0], uuid4(), 10)
    assert result == {"result": []}
