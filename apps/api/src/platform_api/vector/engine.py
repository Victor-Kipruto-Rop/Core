"""Bounded extraction, chunking, real embedding and Qdrant primitives."""

import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from time import monotonic
from typing import cast
from urllib.parse import quote
from uuid import UUID, uuid5

import httpx
import redis.asyncio as redis_async
from charset_normalizer import from_bytes
from defusedxml import ElementTree
from openpyxl import Workbook, load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from platform_shared import get_settings
from pypdf import PdfReader


class VectorOperationError(Exception):
    pass


def _ocr_pdf_pages(content: bytes, page_count: int) -> str:
    if page_count > 20:
        raise VectorOperationError("ocr_page_limit")
    pdftoppm = shutil.which("pdftoppm")
    tesseract = shutil.which("tesseract")
    if pdftoppm is None or tesseract is None:
        raise VectorOperationError("ocr_unavailable")

    deadline = monotonic() + 120
    with tempfile.TemporaryDirectory(prefix="platform-pdf-ocr-") as temporary_directory:
        directory = Path(temporary_directory)
        pdf_path = directory / "source.pdf"
        pdf_path.write_bytes(content)
        environment = {
            "HOME": temporary_directory,
            "OMP_THREAD_LIMIT": "1",
            "PATH": os.environ.get("PATH", ""),
        }
        page_text: list[str] = []
        # OCR executables are PATH-resolved; no shell is used and arguments are controlled.
        try:
            for page_number in range(1, page_count + 1):
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise VectorOperationError("ocr_timeout")
                output_prefix = directory / f"page-{page_number}"
                subprocess.run(  # noqa: S603
                    [
                        pdftoppm,
                        "-f",
                        str(page_number),
                        "-l",
                        str(page_number),
                        "-r",
                        "120",
                        "-scale-to",
                        "1600",
                        "-png",
                        str(pdf_path),
                        str(output_prefix),
                    ],
                    check=True,
                    capture_output=True,
                    env=environment,
                    timeout=min(20, remaining),
                )
                images = list(directory.glob(f"{output_prefix.name}-*.png"))
                if len(images) != 1 or images[0].stat().st_size > 20 * 1024 * 1024:
                    raise VectorOperationError("ocr_render_failed")
                remaining = deadline - monotonic()
                if remaining <= 0:
                    raise VectorOperationError("ocr_timeout")
                result = subprocess.run(  # noqa: S603
                    [
                        tesseract,
                        str(images[0]),
                        "stdout",
                        "-l",
                        "eng",
                        "--psm",
                        "3",
                    ],
                    check=True,
                    capture_output=True,
                    encoding="utf-8",
                    env=environment,
                    errors="replace",
                    text=True,
                    timeout=min(20, remaining),
                )
                if result.stdout.strip():
                    page_text.append(result.stdout.strip())
        except FileNotFoundError as exc:
            raise VectorOperationError("ocr_unavailable") from exc
        except subprocess.TimeoutExpired as exc:
            raise VectorOperationError("ocr_timeout") from exc
        except subprocess.CalledProcessError as exc:
            raise VectorOperationError("ocr_failed") from exc
    return "\n\n".join(page_text)


def _decode_text_document(content: bytes) -> str:
    try:
        return content.decode("utf-8-sig")
    except UnicodeDecodeError:
        match = from_bytes(content).best()
        if match is None or match.percent_coherence == 0:
            raise VectorOperationError("invalid_text_encoding") from None
        try:
            return content.decode(match.encoding)
        except (LookupError, UnicodeDecodeError) as exc:
            raise VectorOperationError("invalid_text_encoding") from exc


class _DocumentHTMLParser(HTMLParser):
    """Extract visible text while keeping block and heading boundaries."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hidden_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style", "template"}:
            self.hidden_depth += 1
        elif not self.hidden_depth and tag in {
            "p",
            "div",
            "br",
            "li",
            "tr",
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
        }:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "template"}:
            self.hidden_depth = max(0, self.hidden_depth - 1)
        elif not self.hidden_depth and tag in {"p", "div", "li", "tr"}:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.hidden_depth:
            self.parts.append(data)


@dataclass(frozen=True)
class TextChunk:
    ordinal: int
    text: str
    start: int
    end: int
    digest: str


def _slide_number(filename: str) -> int:
    match = re.search(r"slide(\d+)\.xml$", filename)
    return int(match.group(1)) if match else 0


def _chunks_from_spans(text: str, spans: list[tuple[int, int]]) -> list[TextChunk]:
    chunks: list[TextChunk] = []
    for raw_start, raw_end in spans:
        start = raw_start
        end = raw_end
        while start < end and text[start].isspace():
            start += 1
        while end > start and text[end - 1].isspace():
            end -= 1
        value = text[start:end]
        if value:
            chunks.append(
                TextChunk(
                    len(chunks),
                    value,
                    start,
                    end,
                    hashlib.sha256(value.encode("utf-8")).hexdigest(),
                )
            )
    return chunks


def _boundary_spans(
    text: str, size: int, overlap: int, separators: tuple[str, ...]
) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            lower = start + max(1, size // 2)
            for separator in separators:
                boundary = text.rfind(separator, lower, end)
                if boundary > start:
                    end = boundary + len(separator)
                    break
        spans.append((start, end))
        if end == len(text):
            break
        start = max(start + 1, end - overlap)
    return spans


def extract_text(content: bytes, content_type: str) -> str:
    if len(content) > 20 * 1024 * 1024:
        raise VectorOperationError("document_too_large")
    if content_type == "application/pdf":
        if not content.startswith(b"%PDF-"):
            raise VectorOperationError("invalid_pdf_signature")
        try:
            reader = PdfReader(io.BytesIO(content), strict=True)
            if len(reader.pages) > 200:
                raise VectorOperationError("too_many_pages")
            text = "\n\n".join(page.extract_text() or "" for page in reader.pages)
            if not text.strip() and reader.pages:
                text = _ocr_pdf_pages(content, len(reader.pages))
        except VectorOperationError:
            raise
        except Exception as exc:
            raise VectorOperationError("corrupt_pdf") from exc
    elif content_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        if not content.startswith(b"PK\x03\x04"):
            raise VectorOperationError("invalid_docx_signature")
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = archive.infolist()
                if (
                    len(entries) > 1000
                    or sum(entry.file_size for entry in entries) > 100 * 1024 * 1024
                ):
                    raise VectorOperationError("docx_archive_limit")
                document_entry = archive.getinfo("word/document.xml")
                if document_entry.file_size > 20 * 1024 * 1024:
                    raise VectorOperationError("docx_text_limit")
                root = ElementTree.fromstring(archive.read(document_entry))
            namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            paragraphs: list[str] = []
            for paragraph in root.iter(f"{namespace}p"):
                value = "".join(node.text or "" for node in paragraph.iter(f"{namespace}t"))
                if value.strip():
                    paragraphs.append(value)
            text = "\n".join(paragraphs)
        except VectorOperationError:
            raise
        except (KeyError, zipfile.BadZipFile, ValueError) as exc:
            raise VectorOperationError("corrupt_docx") from exc
    elif content_type == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        if not content.startswith(b"PK\x03\x04"):
            raise VectorOperationError("invalid_xlsx_signature")
        workbook: Workbook | None = None
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = archive.infolist()
                if (
                    len(entries) > 2000
                    or sum(entry.file_size for entry in entries) > 100 * 1024 * 1024
                ):
                    raise VectorOperationError("xlsx_archive_limit")
            workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            if len(workbook.worksheets) > 200:
                raise VectorOperationError("xlsx_sheet_limit")
            rows: list[str] = []
            cell_count = 0
            for sheet in workbook.worksheets:
                rows.append(sheet.title)
                for row in sheet.iter_rows(values_only=True):
                    cell_count += len(row)
                    if cell_count > 1_000_000:
                        raise VectorOperationError("xlsx_cell_limit")
                    values = [str(value) for value in row if value is not None]
                    if values:
                        rows.append(" | ".join(values))
            text = "\n".join(rows)
        except VectorOperationError:
            raise
        except (InvalidFileException, KeyError, OSError, ValueError, zipfile.BadZipFile) as exc:
            raise VectorOperationError("corrupt_xlsx") from exc
        finally:
            if workbook is not None:
                workbook.close()
    elif (
        content_type == "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    ):
        if not content.startswith(b"PK\x03\x04"):
            raise VectorOperationError("invalid_pptx_signature")
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = archive.infolist()
                if (
                    len(entries) > 2000
                    or sum(entry.file_size for entry in entries) > 100 * 1024 * 1024
                ):
                    raise VectorOperationError("pptx_archive_limit")
                slides = sorted(
                    (
                        entry
                        for entry in entries
                        if re.fullmatch(r"ppt/slides/slide\d+\.xml", entry.filename)
                    ),
                    key=lambda entry: _slide_number(entry.filename),
                )
                if len(slides) > 200:
                    raise VectorOperationError("pptx_slide_limit")
                slide_text: list[str] = []
                namespace = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
                for slide in slides:
                    root = ElementTree.fromstring(archive.read(slide))
                    paragraphs = [
                        "".join(
                            node.text or "" for node in paragraph.iter() if node.tag.endswith("}t")
                        )
                        for paragraph in root.iter(f"{namespace}p")
                    ]
                    slide_text.extend(value for value in paragraphs if value.strip())
                text = "\n".join(slide_text)
        except VectorOperationError:
            raise
        except (KeyError, zipfile.BadZipFile, ValueError) as exc:
            raise VectorOperationError("corrupt_pptx") from exc
    elif content_type in {"application/xml", "text/xml"}:
        try:
            root = ElementTree.fromstring(content)
            text = " ".join(value for value in root.itertext() if value and value.strip())
        except (ElementTree.ParseError, ValueError) as exc:
            raise VectorOperationError("corrupt_xml") from exc
    elif content_type == "application/rtf":
        try:
            text = content.decode("latin-1")
        except UnicodeDecodeError as exc:
            raise VectorOperationError("invalid_rtf_encoding") from exc
        text = re.sub(r"\\'[0-9a-fA-F]{2}", " ", text)
        text = re.sub(r"\\(?:par|line)\b", "\n", text)
        text = re.sub(r"\\[a-zA-Z]+-?\d* ?", " ", text)
        text = re.sub(r"[{}]", " ", text)
    elif content_type in {
        "text/plain",
        "text/markdown",
        "text/html",
        "text/csv",
        "text/tab-separated-values",
        "application/json",
        "application/x-ndjson",
    }:
        text = _decode_text_document(content)
        if content_type == "text/html":
            parser = _DocumentHTMLParser()
            parser.feed(text)
            text = "".join(parser.parts)
    else:
        raise VectorOperationError("unsupported_document_type")
    text = re.sub(r"\r\n?", "\n", text)
    text = re.sub(r"[ \t]+", " ", text).strip()
    text = re.sub(r"\n[ \t]*\n(?:[ \t]*\n)+", "\n\n", text)
    if not text:
        raise VectorOperationError("empty_or_ocr_required")
    return text


def chunk_text(text: str, size: int, overlap: int, strategy: str = "fixed") -> list[TextChunk]:
    if size < 32 or size > 8000 or overlap < 0 or overlap >= size:
        raise ValueError("invalid_chunk_configuration")
    spans: list[tuple[int, int]]
    if strategy == "fixed":
        spans = _boundary_spans(text, size, overlap, (" ",))
    elif strategy == "recursive":
        spans = _boundary_spans(text, size, overlap, ("\n\n", "\n", ". ", " "))
    elif strategy == "heading":
        headings = list(re.finditer(r"(?m)^#{1,6}[ \t]+", text))
        boundaries = [0, *(match.start() for match in headings if match.start() > 0), len(text)]
        offsets: list[tuple[int, int]] = []
        for index in range(len(boundaries) - 1):
            segment_start = boundaries[index]
            segment_end = boundaries[index + 1]
            segment_spans = _boundary_spans(
                text[segment_start:segment_end],
                size,
                overlap,
                ("\n\n", "\n", ". ", " "),
            )
            offsets.extend(
                (segment_start + start, segment_start + end) for start, end in segment_spans
            )
        spans = offsets
    elif strategy == "token":
        tokens = list(re.finditer(r"\S+", text))
        if not tokens:
            return []
        spans = []
        token_start = 0
        while token_start < len(tokens):
            token_end = min(token_start + size, len(tokens))
            spans.append((tokens[token_start].start(), tokens[token_end - 1].end()))
            if token_end == len(tokens):
                break
            token_start = max(token_start + 1, token_end - overlap)
    else:
        raise ValueError("unsupported_chunking_strategy")
    return _chunks_from_spans(text, spans)


def _cosine_similarity(left: list[float], right: list[float]) -> float:
    left_norm = sum(value * value for value in left) ** 0.5
    right_norm = sum(value * value for value in right) ** 0.5
    if not left_norm or not right_norm:
        return 0
    return sum(a * b for a, b in zip(left, right, strict=True)) / (left_norm * right_norm)


async def semantic_chunk_text(
    text: str,
    size: int,
    overlap: int,
    provider: str,
    model: str,
    dimension: int,
    similarity_threshold: float = 0.72,
    embedder: Callable[[list[str], str, str, int], Awaitable[list[list[float]]]] | None = None,
) -> list[TextChunk]:
    if size < 32 or size > 8000 or overlap < 0 or overlap >= size:
        raise ValueError("invalid_chunk_configuration")
    if not 0 <= similarity_threshold <= 1:
        raise ValueError("invalid_semantic_similarity_threshold")
    paragraphs = [
        chunk
        for start, end in _boundary_spans(text, size, 0, ("\n\n",))
        if (chunk := _chunks_from_spans(text, [(start, end)]))
    ]
    flat = [part for paragraph in paragraphs for part in paragraph]
    vectors: list[list[float]] = []
    embedding_function = embed if embedder is None else embedder
    for start in range(0, len(flat), 32):
        batch = flat[start : start + 32]
        vectors.extend(
            await embedding_function([item.text for item in batch], provider, model, dimension)
        )

    groups: list[tuple[int, int]] = []
    group_start = flat[0].start if flat else 0
    group_end = group_start
    previous_vector: list[float] | None = None
    for chunk, vector in zip(flat, vectors, strict=True):
        if (previous_vector is not None and chunk.end - group_start > size) or (
            previous_vector is not None
            and _cosine_similarity(previous_vector, vector) < similarity_threshold
        ):
            groups.append((group_start, group_end))
            group_start = chunk.start
        group_end = chunk.end
        previous_vector = vector
    if flat:
        groups.append((group_start, group_end))
    if overlap:
        groups = [
            (max(0, start - overlap) if index else start, end)
            for index, (start, end) in enumerate(groups)
        ]
    return _chunks_from_spans(text, groups)


def point_id(document_id: UUID, version: int, ordinal: int) -> UUID:
    return uuid5(document_id, f"{version}:{ordinal}")


def embedding_cache_key(provider: str, model: str, dimension: int, content: str) -> str:
    """Scope a content digest to an exact embedding configuration."""
    value = f"{provider}\0{model}\0{dimension}\0{content}"
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _openai_error_code(response: httpx.Response) -> str | None:
    try:
        body = cast(object, response.json())
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    error = cast(dict[str, object], body).get("error")
    if not isinstance(error, dict):
        return None
    code = cast(dict[str, object], error).get("code")
    return code if isinstance(code, str) else None


async def embed(texts: list[str], provider: str, model: str, dimension: int) -> list[list[float]]:
    if not texts or len(texts) > 32 or any(len(value) > 32000 for value in texts):
        raise VectorOperationError("embedding_batch_limit")
    settings = get_settings()
    cache = redis_async.Redis.from_url(  # pyright: ignore[reportUnknownMemberType]
        settings.resolved_redis_url,
        decode_responses=True,
    )
    cache_keys = [
        f"phase12:embedding:{embedding_cache_key(provider, model, dimension, text)}"
        for text in texts
    ]
    cached: list[list[float] | None] = [None] * len(texts)
    try:
        raw_values = await cache.mget(cache_keys)
        for index, raw in enumerate(raw_values):
            if not isinstance(raw, str):
                continue
            try:
                decoded = cast(object, json.loads(raw))
                if isinstance(decoded, list):
                    values = cast(list[object], decoded)
                    if len(values) == dimension and all(
                        isinstance(value, (int, float)) for value in values
                    ):
                        cached[index] = [float(value) for value in cast(list[int | float], values)]
            except json.JSONDecodeError:
                continue
    except (redis_async.RedisError, OSError):
        pass

    missing_indices = [index for index, vector in enumerate(cached) if vector is None]
    if not missing_indices:
        await cache.aclose()
        return cast(list[list[float]], cached)
    missing_texts = [texts[index] for index in missing_indices]
    if provider == "openai":
        if not settings.embedding_openai_api_key:
            await cache.aclose()
            raise VectorOperationError("embedding_credentials_unavailable")
        url = "https://api.openai.com/v1/embeddings"
        headers = {
            "Authorization": f"Bearer {settings.embedding_openai_api_key.get_secret_value()}"
        }
        payload: dict[str, object] = {
            "model": model,
            "input": missing_texts,
            "dimensions": dimension,
        }
    elif provider == "ollama":
        url = f"{settings.embedding_ollama_url.rstrip('/')}/api/embed"
        headers = {}
        payload = {"model": model, "input": missing_texts}
    else:
        await cache.aclose()
        raise VectorOperationError("unsupported_embedding_provider")
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(url, json=payload, headers=headers)
            response.raise_for_status()
            data = cast(dict[str, object], response.json())
        if provider == "openai":
            raw_rows = cast(list[dict[str, object]], data["data"])
            ordered_rows = sorted(raw_rows, key=lambda item: cast(int, item["index"]))
            vectors = [cast(list[int | float], item["embedding"]) for item in ordered_rows]
        else:
            vectors = cast(
                list[list[int | float]],
                data["embeddings"],
            )
        if len(vectors) != len(missing_texts) or any(
            len(vector) != dimension for vector in vectors
        ):
            raise VectorOperationError("embedding_dimension_mismatch")
        normalized = [[float(value) for value in vector] for vector in vectors]
        try:
            for missing_index, vector in zip(missing_indices, normalized, strict=True):
                cached[missing_index] = vector
                await cache.set(cache_keys[missing_index], json.dumps(vector), ex=7 * 24 * 3600)
        except (redis_async.RedisError, OSError):
            pass
        return cast(list[list[float]], cached)
    except httpx.HTTPStatusError as exc:
        error_type = "embedding_provider_failed"
        if provider == "openai" and exc.response.status_code == 429:
            code = _openai_error_code(exc.response)
            if code in {"insufficient_quota", "credit_balance_exhausted"}:
                error_type = "embedding_provider_quota_exceeded"
            else:
                error_type = "embedding_provider_rate_limited"
        raise VectorOperationError(error_type) from exc
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        raise VectorOperationError("embedding_provider_failed") from exc
    finally:
        await cache.aclose()


class QdrantIndex:
    def __init__(self) -> None:
        settings = get_settings()
        self.base_url = settings.qdrant_url.rstrip("/")
        self.headers = (
            {"api-key": settings.qdrant_api_key.get_secret_value()}
            if settings.qdrant_api_key
            else {}
        )

    async def _request(
        self, method: str, path: str, payload: dict[str, object] | None = None
    ) -> dict[str, object]:
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.request(
                    method, f"{self.base_url}{path}", json=payload, headers=self.headers
                )
                response.raise_for_status()
                data: dict[str, object] = response.json()
                return data
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 404:
                raise VectorOperationError("vector_collection_not_found") from exc
            raise VectorOperationError("vector_store_unavailable") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise VectorOperationError("vector_store_unavailable") from exc

    async def ensure_collection(self, name: str, dimension: int) -> None:
        try:
            data = await self._request("GET", f"/collections/{name}")
        except VectorOperationError as exc:
            if str(exc) != "vector_collection_not_found":
                raise
            await self._request(
                "PUT",
                f"/collections/{name}",
                {"vectors": {"size": dimension, "distance": "Cosine"}},
            )
            return
        result_obj = data.get("result")
        if not isinstance(result_obj, dict):
            raise VectorOperationError("invalid_collection_metadata")
        result = cast(dict[str, object], result_obj)
        config_obj = result.get("config")
        if not isinstance(config_obj, dict):
            raise VectorOperationError("invalid_collection_metadata")
        config = cast(dict[str, object], config_obj)
        params_obj = config.get("params")
        if not isinstance(params_obj, dict):
            raise VectorOperationError("invalid_collection_metadata")
        params = cast(dict[str, object], params_obj)
        vectors_obj = params.get("vectors")
        if not isinstance(vectors_obj, dict):
            raise VectorOperationError("invalid_collection_metadata")
        vectors = cast(dict[str, object], vectors_obj)
        if vectors.get("size") != dimension or vectors.get("distance") != "Cosine":
            raise VectorOperationError("incompatible_vector_collection")

    async def upsert(self, name: str, points: list[dict[str, object]]) -> None:
        await self._request("PUT", f"/collections/{name}/points?wait=true", {"points": points})

    async def delete_document(self, name: str, document_id: UUID) -> None:
        await self._request(
            "POST",
            f"/collections/{name}/points/delete?wait=true",
            {"filter": {"must": [{"key": "document_id", "match": {"value": str(document_id)}}]}},
        )

    async def scroll_points(
        self,
        name: str,
        workspace_id: UUID | None,
        offset: object | None = None,
        limit: int = 256,
    ) -> dict[str, object]:
        payload: dict[str, object] = {
            "limit": limit,
            "with_payload": True,
            "with_vector": False,
        }
        if workspace_id is not None:
            payload["filter"] = {
                "must": [{"key": "workspace_id", "match": {"value": str(workspace_id)}}]
            }
        if offset is not None:
            payload["offset"] = offset
        return await self._request("POST", f"/collections/{name}/points/scroll", payload)

    async def delete_point_ids(self, name: str, point_ids: list[str]) -> None:
        if not point_ids:
            return
        await self._request(
            "POST",
            f"/collections/{name}/points/delete?wait=true",
            {"points": point_ids},
        )

    async def count_points(self, name: str, point_filter: dict[str, object] | None = None) -> int:
        payload: dict[str, object] = {"exact": True}
        if point_filter is not None:
            payload["filter"] = point_filter
        data = await self._request(
            "POST",
            f"/collections/{name}/points/count",
            payload,
        )
        result_obj = data.get("result")
        if not isinstance(result_obj, dict):
            raise VectorOperationError("vector_count_unavailable")
        count = cast(dict[str, object], result_obj).get("count")
        if not isinstance(count, int):
            raise VectorOperationError("vector_count_unavailable")
        return count

    async def create_snapshot(self, name: str) -> dict[str, object]:
        data = await self._request("POST", f"/collections/{name}/snapshots")
        result = data.get("result")
        if not isinstance(result, dict):
            raise VectorOperationError("snapshot_creation_failed")
        return cast(dict[str, object], result)

    async def list_snapshots(self, name: str) -> list[dict[str, object]]:
        data = await self._request("GET", f"/collections/{name}/snapshots")
        result = data.get("result")
        if not isinstance(result, list):
            raise VectorOperationError("snapshot_list_unavailable")
        snapshots = cast(list[object], result)
        if not all(isinstance(item, dict) for item in snapshots):
            raise VectorOperationError("snapshot_list_unavailable")
        return cast(list[dict[str, object]], snapshots)

    async def restore_snapshot(
        self, name: str, snapshot_name: str, checksum: str | None = None
    ) -> None:
        location = (
            f"{self.base_url}/collections/{quote(name, safe='')}/snapshots/"
            f"{quote(snapshot_name, safe='')}"
        )
        payload: dict[str, object] = {"location": location, "priority": "snapshot"}
        if checksum:
            payload["checksum"] = checksum
        if "api-key" in self.headers:
            payload["api_key"] = self.headers["api-key"]
        await self._request(
            "PUT",
            f"/collections/{name}/snapshots/recover?wait=true",
            payload,
        )

    async def search(
        self,
        name: str,
        vector: list[float],
        workspace_id: UUID,
        limit: int,
        document_id: UUID | None = None,
        user_id: UUID | None = None,
        allow_all_documents: bool = False,
    ) -> dict[str, object]:
        filters: list[dict[str, object]] = [
            {"key": "workspace_id", "match": {"value": str(workspace_id)}}
        ]
        if document_id:
            filters.append({"key": "document_id", "match": {"value": str(document_id)}})
        if not allow_all_documents:
            if user_id is None:
                return {"result": []}
            return await self._request(
                "POST",
                f"/collections/{name}/points/search",
                {
                    "vector": vector,
                    "limit": limit,
                    "with_payload": True,
                    "filter": {
                        "must": filters,
                        "should": [
                            {"key": "owner_user_id", "match": {"value": str(user_id)}},
                            {"key": "granted_user_ids", "match": {"value": str(user_id)}},
                        ],
                    },
                },
            )
        return await self._request(
            "POST",
            f"/collections/{name}/points/search",
            {"vector": vector, "limit": limit, "with_payload": True, "filter": {"must": filters}},
        )

    async def set_document_access(
        self, name: str, document_id: UUID, owner_user_id: UUID | None, granted_user_ids: list[UUID]
    ) -> None:
        await self._request(
            "POST",
            f"/collections/{name}/points/payload?wait=true",
            {
                "payload": {
                    "owner_user_id": str(owner_user_id) if owner_user_id else None,
                    "granted_user_ids": [str(user_id) for user_id in granted_user_ids],
                },
                "filter": {"must": [{"key": "document_id", "match": {"value": str(document_id)}}]},
            },
        )

    async def count_document(self, name: str, document_id: UUID, version: int) -> int:
        data = await self._request(
            "POST",
            f"/collections/{name}/points/count",
            {
                "filter": {
                    "must": [
                        {"key": "document_id", "match": {"value": str(document_id)}},
                        {"key": "version", "match": {"value": version}},
                    ]
                },
                "exact": True,
            },
        )
        result_obj = data.get("result")
        if not isinstance(result_obj, dict):
            raise VectorOperationError("vector_count_unavailable")
        count = cast(dict[str, object], result_obj).get("count")
        if not isinstance(count, int):
            raise VectorOperationError("vector_count_unavailable")
        return count

    async def delete_document_version(
        self, name: str, document_id: UUID, version: int, *, exclude: bool = False
    ) -> None:
        document_filter = {"key": "document_id", "match": {"value": str(document_id)}}
        version_filter = {"key": "version", "match": {"value": version}}
        if exclude:
            filters: dict[str, object] = {
                "must": [document_filter],
                "must_not": [version_filter],
            }
        else:
            filters = {"must": [document_filter, version_filter]}
        await self._request(
            "POST", f"/collections/{name}/points/delete?wait=true", {"filter": filters}
        )

    async def delete_collection(self, name: str) -> None:
        await self._request("DELETE", f"/collections/{name}")
