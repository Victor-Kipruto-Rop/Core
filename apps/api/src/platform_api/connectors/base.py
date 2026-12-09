from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import AsyncIterator, Mapping
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ConfigDict, ValidationError


@dataclass(frozen=True)
class ConnectorCapabilities:
    test: bool = True
    discover: bool = True
    preview: bool = True
    full_refresh: bool = True
    incremental: bool = False
    pagination: bool = False
    webhooks: bool = False
    files: bool = False

    def as_dict(self) -> dict[str, bool]:
        return {
            "test": self.test,
            "discover": self.discover,
            "preview": self.preview,
            "full_refresh": self.full_refresh,
            "incremental": self.incremental,
            "pagination": self.pagination,
            "webhooks": self.webhooks,
            "files": self.files,
        }


class ConnectorConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ConnectorError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        status_code: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
        self.status_code = status_code


@dataclass(frozen=True)
class FieldDefinition:
    name: str
    data_type: str
    nullable: bool = True


@dataclass(frozen=True)
class StreamDefinition:
    name: str
    fields: tuple[FieldDefinition, ...] = ()
    primary_key: tuple[str, ...] = ()
    cursor_field: str | None = None
    metadata: Mapping[str, object] = field(default_factory=lambda: {})

    def as_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "fields": [
                {"name": item.name, "data_type": item.data_type, "nullable": item.nullable}
                for item in self.fields
            ],
            "primary_key": list(self.primary_key),
            "cursor_field": self.cursor_field,
            "metadata": dict(self.metadata),
        }


@dataclass(frozen=True)
class ExtractContext:
    stream: str | None = None
    checkpoint: Mapping[str, object] = field(default_factory=lambda: {})
    limit: int | None = None
    batch_size: int = 500
    cancellation_requested: bool = False


@dataclass(frozen=True)
class ConnectorResult:
    records: tuple[Mapping[str, object], ...]
    next_checkpoint: Mapping[str, object] = field(default_factory=lambda: {})
    has_more: bool = False


class BaseConnector[ConfigT: ConnectorConfig](ABC):
    key: str
    name: str
    category: str
    config_model: type[ConfigT]
    capabilities = ConnectorCapabilities()

    def __init__(
        self, config: Mapping[str, Any], credential: Mapping[str, Any] | None = None
    ) -> None:
        try:
            self.config: ConfigT = self.config_model.model_validate(config)
        except ValidationError as exc:
            fields = ", ".join(str(error["loc"][0]) for error in exc.errors())
            raise ConnectorError(
                "INVALID_CONFIGURATION",
                f"Connector configuration is invalid (fields: {fields}).",
            ) from exc
        self.credential = dict(credential or {})

    @abstractmethod
    async def test_connection(self) -> ConnectorResult:
        raise NotImplementedError

    @abstractmethod
    async def discover(self) -> tuple[StreamDefinition, ...]:
        raise NotImplementedError

    @abstractmethod
    async def preview(self, stream: str | None, limit: int) -> ConnectorResult:
        raise NotImplementedError

    @abstractmethod
    def extract(self, context: ExtractContext) -> AsyncIterator[ConnectorResult]:
        raise NotImplementedError
