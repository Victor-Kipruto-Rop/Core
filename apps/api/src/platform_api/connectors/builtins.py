from __future__ import annotations

from .cloud import S3Connector
from .databases import MongoConnector, MySqlConnector, PostgreSqlConnector
from .files import (
    CsvConnector,
    ExcelConnector,
    JsonConnector,
    ParquetConnector,
    PdfConnector,
    RssConnector,
)
from .google_drive import GoogleDriveConnector
from .http import GraphqlConnector, RestApiConnector
from .registry import ConnectorRegistration, connector_registry
from .webhook import WebhookConnector

IMPLEMENTED = (
    RestApiConnector,
    GraphqlConnector,
    PostgreSqlConnector,
    MySqlConnector,
    MongoConnector,
    CsvConnector,
    JsonConnector,
    ExcelConnector,
    ParquetConnector,
    PdfConnector,
    S3Connector,
    RssConnector,
    WebhookConnector,
    GoogleDriveConnector,
)


def register_builtins() -> None:
    if connector_registry.entries():
        return
    for connector_type in IMPLEMENTED:
        schema = connector_type.config_model.model_json_schema()
        connector_registry.register(
            ConnectorRegistration(
                key=connector_type.key,
                name=connector_type.name,
                category=connector_type.category,
                status="implemented",
                config_schema=schema,
                capabilities=connector_type.capabilities,
                factory=connector_type,
                description=f"{connector_type.name} source connector.",
            )
        )


register_builtins()
