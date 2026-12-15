from collections.abc import Mapping
from typing import TypeGuard, cast

import httpx
from platform_shared import Settings


def is_json_object(value: object) -> TypeGuard[dict[str, object]]:
    return isinstance(value, dict)


def is_string_pair(value: object) -> TypeGuard[list[str]]:
    if not isinstance(value, list):
        return False
    pair = cast(list[object], value)
    return len(pair) == 2 and all(isinstance(item, str) for item in pair)


def _json_objects(value: object) -> list[dict[str, object]] | None:
    if not isinstance(value, list):
        return None
    return [item for item in cast(list[object], value) if is_json_object(item)]


class MonitoringBackendUnavailable(RuntimeError):
    def __init__(self, backend: str) -> None:
        super().__init__(f"{backend} monitoring backend is unavailable")
        self.backend = backend


class MonitoringBackends:
    def __init__(
        self,
        settings: Settings,
        timeout_seconds: float = 3.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self.timeout_seconds = timeout_seconds
        self.transport = transport

    async def prometheus_query(self, query: str) -> list[dict[str, object]]:
        payload = await self._get(
            "Prometheus",
            self.settings.prometheus_url,
            "/api/v1/query",
            {"query": query},
        )
        data = payload.get("data")
        if payload.get("status") != "success" or not is_json_object(data):
            raise MonitoringBackendUnavailable("Prometheus")
        results = data.get("result")
        result_objects = _json_objects(results)
        if result_objects is None:
            raise MonitoringBackendUnavailable("Prometheus")
        return result_objects

    async def prometheus_query_range(
        self,
        query: str,
        start_unix_seconds: int,
        end_unix_seconds: int,
        step_seconds: int,
    ) -> list[dict[str, object]]:
        payload = await self._get(
            "Prometheus",
            self.settings.prometheus_url,
            "/api/v1/query_range",
            {
                "query": query,
                "start": str(start_unix_seconds),
                "end": str(end_unix_seconds),
                "step": str(step_seconds),
            },
        )
        data = payload.get("data")
        if payload.get("status") != "success" or not is_json_object(data):
            raise MonitoringBackendUnavailable("Prometheus")
        results = data.get("result")
        result_objects = _json_objects(results)
        if result_objects is None:
            raise MonitoringBackendUnavailable("Prometheus")
        return result_objects

    async def loki_query(
        self,
        query: str,
        start_unix_ns: int,
        end_unix_ns: int,
        limit: int,
    ) -> list[tuple[str, str]]:
        payload = await self._get(
            "Loki",
            self.settings.loki_url,
            "/loki/api/v1/query_range",
            {
                "query": query,
                "start": str(start_unix_ns),
                "end": str(end_unix_ns),
                "limit": str(limit),
                "direction": "backward",
            },
        )
        data = payload.get("data")
        if payload.get("status") != "success" or not is_json_object(data):
            raise MonitoringBackendUnavailable("Loki")
        results = data.get("result")
        result_objects = _json_objects(results)
        if result_objects is None:
            raise MonitoringBackendUnavailable("Loki")
        entries: list[tuple[str, str]] = []
        for result in result_objects:
            if not is_json_object(result) or not isinstance(result.get("values"), list):
                continue
            for value in cast(list[object], result["values"]):
                if is_string_pair(value):
                    entries.append((value[0], value[1]))
        return entries

    async def tempo_search(
        self,
        workspace_id: str,
        start_unix_seconds: int,
        end_unix_seconds: int,
        limit: int,
    ) -> list[dict[str, object]]:
        payload = await self._get(
            "Tempo",
            self.settings.tempo_url,
            "/api/search",
            {
                "tags": f"workspace_id={workspace_id}",
                "start": str(start_unix_seconds),
                "end": str(end_unix_seconds),
                "limit": str(limit),
            },
        )
        traces = payload.get("traces")
        trace_objects = _json_objects(traces)
        if trace_objects is None:
            raise MonitoringBackendUnavailable("Tempo")
        return trace_objects

    async def alertmanager_alerts(self) -> list[dict[str, object]]:
        payload = await self._get(
            "Alertmanager",
            self.settings.alertmanager_url,
            "/api/v2/alerts",
            {"active": "true", "silenced": "true", "inhibited": "true"},
        )
        items = _json_objects(payload.get("_items"))
        if items is None:
            raise MonitoringBackendUnavailable("Alertmanager")
        return items

    async def alertmanager_silences(self) -> list[dict[str, object]]:
        payload = await self._get(
            "Alertmanager",
            self.settings.alertmanager_url,
            "/api/v2/silences",
            {},
        )
        items = _json_objects(payload.get("_items"))
        if items is None:
            raise MonitoringBackendUnavailable("Alertmanager")
        return items

    async def create_silence(self, body: Mapping[str, object]) -> str:
        payload = await self._request_json(
            "Alertmanager",
            self.settings.alertmanager_url,
            "POST",
            "/api/v2/silences",
            body=body,
        )
        silence_id = payload.get("silenceID")
        if not isinstance(silence_id, str):
            raise MonitoringBackendUnavailable("Alertmanager")
        return silence_id

    async def delete_silence(self, silence_id: str) -> None:
        await self._request_json(
            "Alertmanager",
            self.settings.alertmanager_url,
            "DELETE",
            f"/api/v2/silence/{silence_id}",
        )

    async def _get(
        self,
        backend: str,
        base_url: str | None,
        path: str,
        params: Mapping[str, str],
    ) -> dict[str, object]:
        return await self._request_json(backend, base_url, "GET", path, params=params)

    async def _request_json(
        self,
        backend: str,
        base_url: str | None,
        method: str,
        path: str,
        *,
        params: Mapping[str, str] | None = None,
        body: Mapping[str, object] | None = None,
    ) -> dict[str, object]:
        if not base_url:
            raise MonitoringBackendUnavailable(backend)
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds,
                follow_redirects=False,
                transport=self.transport,
            ) as client:
                response = await client.request(
                    method,
                    f"{base_url}{path}",
                    params=params,
                    json=body,
                )
                response.raise_for_status()
                payload: object = response.json() if response.content else {}
        except (httpx.HTTPError, TimeoutError, ValueError) as exc:
            raise MonitoringBackendUnavailable(backend) from exc
        if isinstance(payload, list):
            return {"_items": payload}
        if is_json_object(payload):
            return payload
        raise MonitoringBackendUnavailable(backend)
