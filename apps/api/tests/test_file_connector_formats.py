"""Exercise shipped file formats through the connector interface."""

from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import cast

import pyarrow as pa
import pyarrow.parquet as parquet
import pytest
from openpyxl import Workbook
from platform_api.connectors.base import ConnectorError, ExtractContext
from platform_api.connectors.files import (
    ExcelConnector,
    JsonConnector,
    ParquetConnector,
    PdfConnector,
)
from pypdf import PdfWriter


@pytest.fixture
def file_root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(
        "platform_api.connectors.files.get_settings",
        lambda: SimpleNamespace(connector_file_root=str(tmp_path)),
    )
    return tmp_path


@pytest.mark.asyncio
async def test_json_connector_discovers_and_batches_records(file_root: Path) -> None:
    (file_root / "people.json").write_text(
        '{"records":[{"id":1,"active":true},{"id":2,"active":false}]}',
        encoding="utf-8",
    )
    connector = JsonConnector({"path": "people.json"})

    streams = await connector.discover()
    preview = await connector.preview(None, 1)
    batches = [batch async for batch in connector.extract(ExtractContext(batch_size=1))]

    assert streams[0].name == "people"
    assert [(field.name, field.data_type) for field in streams[0].fields] == [
        ("id", "integer"),
        ("active", "boolean"),
    ]
    assert preview.records == ({"id": 1, "active": True},)
    assert [batch.records[0]["id"] for batch in batches] == [1, 2]


@pytest.mark.asyncio
async def test_json_connector_rejects_non_record_payload(file_root: Path) -> None:
    (file_root / "bad.json").write_text('[{"id":1}, 2]', encoding="utf-8")

    with pytest.raises(ConnectorError) as error:
        await JsonConnector({"path": "bad.json"}).preview(None, 5)

    assert error.value.code == "INVALID_FILE_FORMAT"


@pytest.mark.asyncio
async def test_excel_connector_reads_named_sheet_and_rejects_missing_sheet(
    file_root: Path,
) -> None:
    workbook = Workbook()
    worksheet = workbook.active
    assert worksheet is not None
    worksheet.title = "Orders"
    worksheet.append(["order_id", None])
    worksheet.append([7, "paid"])
    workbook.save(file_root / "orders.xlsx")

    result = await ExcelConnector({"path": "orders.xlsx", "sheet": "Orders"}).preview(None, 1)
    assert result.records == ({"order_id": 7, "column_2": "paid"},)

    with pytest.raises(ConnectorError) as error:
        await ExcelConnector({"path": "orders.xlsx", "sheet": "Missing"}).discover()
    assert error.value.code == "STREAM_NOT_FOUND"


@pytest.mark.asyncio
async def test_parquet_connector_reads_bounded_rows(file_root: Path) -> None:
    # PyArrow creates these public functions dynamically and does not type them fully.
    make_table = cast(
        Callable[[dict[str, list[object]]], object],
        pa.table,  # pyright: ignore[reportUnknownMemberType]
    )
    write_table = cast(
        Callable[[object, Path], None],
        parquet.write_table,  # pyright: ignore[reportUnknownMemberType]
    )
    table = make_table({"id": [1, 2, 3], "status": ["new", "ready", "done"]})
    write_table(table, file_root / "events.parquet")

    result = await ParquetConnector({"path": "events.parquet"}).preview(None, 2)

    assert result.records == (
        {"id": 1, "status": "new"},
        {"id": 2, "status": "ready"},
    )


@pytest.mark.asyncio
async def test_pdf_connector_returns_page_records(file_root: Path) -> None:
    writer = PdfWriter()
    writer.add_blank_page(width=72, height=72)
    writer.add_blank_page(width=72, height=72)
    with (file_root / "sample.pdf").open("wb") as output:
        writer.write(output)

    result = await PdfConnector({"path": "sample.pdf"}).preview(None, 1)

    assert result.records == ({"page_number": 1, "text": ""},)
