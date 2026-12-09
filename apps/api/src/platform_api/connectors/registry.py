from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from .base import BaseConnector, ConnectorCapabilities, ConnectorError


@dataclass(frozen=True)
class ConnectorRegistration:
    key: str
    name: str
    category: str
    status: str
    config_schema: Mapping[str, Any]
    capabilities: ConnectorCapabilities
    factory: Callable[..., BaseConnector[Any]] | None
    description: str


class ConnectorRegistry:
    def __init__(self) -> None:
        self._entries: dict[str, ConnectorRegistration] = {}

    def register(self, entry: ConnectorRegistration) -> None:
        if entry.key in self._entries:
            raise ValueError(f"Connector {entry.key!r} is already registered")
        self._entries[entry.key] = entry

    def get(self, key: str) -> ConnectorRegistration:
        try:
            return self._entries[key]
        except KeyError as exc:
            raise ConnectorError(
                "CONNECTOR_NOT_FOUND", "The requested connector is not registered."
            ) from exc

    def create(
        self,
        key: str,
        config: Mapping[str, Any],
        credential: Mapping[str, Any] | None = None,
    ) -> BaseConnector[Any]:
        registration = self.get(key)
        if registration.factory is None:
            raise ConnectorError(
                "CONNECTOR_NOT_IMPLEMENTED",
                "This connector is planned and cannot run yet.",
            )
        return registration.factory(config, credential)

    def entries(self) -> tuple[ConnectorRegistration, ...]:
        return tuple(self._entries.values())


connector_registry = ConnectorRegistry()
