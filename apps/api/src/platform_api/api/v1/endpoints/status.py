import asyncio
import math
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Literal, cast

from fastapi import APIRouter, HTTPException, Query, Request, Response
from platform_shared import get_settings

from ....monitoring.backends import (
    MonitoringBackends,
    MonitoringBackendUnavailable,
    is_json_object,
)

router = APIRouter(tags=["public status"])

_API_UP_QUERY = 'avg(up{job="api"})'
_API_SAMPLE_AGE_QUERY = 'max(time() - timestamp(up{job="api"}))'
_API_SAMPLE_TIMESTAMP_QUERY = 'max(timestamp(up{job="api"}))'
_MAX_SAMPLE_AGE_SECONDS = 90
_MIN_REQUEST_SAMPLES = 100
_EXPECTED_SCRAPES_PER_DAY = 24 * 60 * 60 / 15
_MIN_DAILY_COVERAGE = 0.8
_API_SERVICE = {
    "slug": "core-api",
    "name": "Core API",
    "group": "Core Platform",
    "description": "Availability measured from the API metrics endpoint.",
}
_SERVICE_CATALOG: tuple[dict[str, str], ...] = (
    {
        "slug": "public-website",
        "name": "Public website",
        "group": "Core Platform",
        "description": "No public monitoring probe is connected.",
    },
    {
        "slug": "core-dashboard",
        "name": "Core dashboard",
        "group": "Core Platform",
        "description": "No public monitoring probe is connected.",
    },
    _API_SERVICE,
    {
        "slug": "authentication",
        "name": "Authentication",
        "group": "Core Platform",
        "description": "No public monitoring probe is connected.",
    },
    {
        "slug": "data-ingestion",
        "name": "Data ingestion",
        "group": "Data Operations",
        "description": "No public monitoring probe is connected.",
    },
    {
        "slug": "pipeline-execution",
        "name": "Pipeline execution",
        "group": "Data Operations",
        "description": "No public monitoring probe is connected.",
    },
    {
        "slug": "workflow-orchestration",
        "name": "Workflow orchestration",
        "group": "Data Operations",
        "description": "No public monitoring probe is connected.",
    },
)


def _number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        parsed = float(value)
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def _scalar_value(results: Sequence[dict[str, object]]) -> float | None:
    if not results or not is_json_object(results[0]):
        return None
    sample = results[0].get("value")
    if not isinstance(sample, list):
        return None
    values = cast(list[object], sample)
    return _number(values[1]) if len(values) == 2 else None


def _iso_timestamp(unix_seconds: float | None) -> str | None:
    if unix_seconds is None or unix_seconds < 0:
        return None
    try:
        return datetime.fromtimestamp(unix_seconds, UTC).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _service_status(
    availability: float | None,
    sample_age_seconds: float | None,
) -> tuple[str, str]:
    if availability is None or sample_age_seconds is None:
        return "unknown", "unavailable"
    if not 0 <= availability <= 1 or not 0 <= sample_age_seconds <= _MAX_SAMPLE_AGE_SECONDS:
        return "unknown", "stale"
    if availability == 0:
        return "major_outage", "fresh"
    if availability < 1:
        return "degraded", "fresh"
    return "operational", "fresh"


async def _prometheus_scalar(
    backend: MonitoringBackends,
    query: str,
) -> float | None:
    return _scalar_value(await backend.prometheus_query(query))


def _error_rate_query(period: str) -> str:
    return (
        f'sum(increase(core_http_requests_total{{status!~"5.."}}[{period}])) / '
        f"sum(increase(core_http_requests_total[{period}]))"
    )


def _latency_query(period: str, quantile: float) -> str:
    return (
        f"histogram_quantile({quantile}, "
        "sum by (le) "
        f"(rate(core_http_request_duration_seconds_bucket[{period}])))"
    )


async def _summary_data(
    period: Literal["24h", "7d", "30d"],
    backend: MonitoringBackends,
) -> dict[str, object]:
    queries = (
        _API_UP_QUERY,
        _API_SAMPLE_AGE_QUERY,
        _API_SAMPLE_TIMESTAMP_QUERY,
        _error_rate_query(period),
        _latency_query(period, 0.5),
        _latency_query(period, 0.95),
        f"sum(increase(core_http_requests_total[{period}]))",
    )
    results = await asyncio.gather(*(backend.prometheus_query(query) for query in queries))
    availability = _scalar_value(results[0])
    sample_age = _scalar_value(results[1])
    sample_timestamp = _scalar_value(results[2])
    success_rate = _scalar_value(results[3])
    median_seconds = _scalar_value(results[4])
    p95_seconds = _scalar_value(results[5])
    request_count = _scalar_value(results[6])
    service_status, freshness = _service_status(availability, sample_age)
    last_updated = _iso_timestamp(sample_timestamp)
    if last_updated is None:
        service_status, freshness = "unknown", "unavailable"

    enough_samples = request_count is not None and request_count >= _MIN_REQUEST_SAMPLES
    measured = (
        enough_samples
        and success_rate is not None
        and 0 <= success_rate <= 1
        and median_seconds is not None
        and median_seconds >= 0
        and p95_seconds is not None
        and p95_seconds >= 0
    )
    performance_state = (
        "measured" if measured else "insufficient_samples" if not enough_samples else "incomplete"
    )

    overall_status = "major_outage" if service_status == "major_outage" else "unknown"
    overall_message = (
        "Prometheus reports all monitored Core API targets unavailable. "
        "This public feed does not cover every Core customer-facing service."
        if overall_status == "major_outage"
        else (
            "Full platform health cannot be confirmed. Only the Core API is "
            "currently connected to this public feed."
        )
    )
    return {
        "overall": {
            "status": overall_status,
            "message": overall_message,
            "coverage": "partial",
        },
        "services": [
            {
                **service,
                "status": service_status if service["slug"] == _API_SERVICE["slug"] else "unknown",
                "monitoring_state": (
                    freshness if service["slug"] == _API_SERVICE["slug"] else "unavailable"
                ),
                "last_updated": last_updated if service["slug"] == _API_SERVICE["slug"] else None,
            }
            for service in _SERVICE_CATALOG
        ],
        "performance": {
            "period": period,
            "state": performance_state,
            "source": (
                "Prometheus metrics from actual Core API requests; not synthetic probe latency."
            ),
            "success_rate": success_rate if measured else None,
            "median_response_time_ms": round(median_seconds * 1000, 1)
            if measured and median_seconds is not None
            else None,
            "p95_response_time_ms": round(p95_seconds * 1000, 1)
            if measured and p95_seconds is not None
            else None,
        },
        "last_updated": last_updated,
        "limitations": [
            "The public feed currently monitors only the Core API.",
            (
                "Public website, dashboard, authentication, incident, and "
                "maintenance feeds are not connected."
            ),
            (
                "Full platform health is therefore reported as unavailable unless "
                "a monitored critical API outage is confirmed."
            ),
        ],
    }


def _series_points(
    results: Sequence[dict[str, object]],
) -> dict[str, float]:
    points: dict[str, float] = {}
    for result in results:
        values = result.get("values")
        if not isinstance(values, list):
            continue
        for value in cast(list[object], values):
            if not isinstance(value, list):
                continue
            pair = cast(list[object], value)
            if len(pair) != 2:
                continue
            timestamp = _number(pair[0])
            sample = _number(pair[1])
            if timestamp is None or sample is None:
                continue
            date = _iso_timestamp(timestamp)
            if date is not None:
                points[date[:10]] = sample
    return points


@router.get("/status", summary="Get sanitized public system status")
@router.get("/status/summary", summary="Get sanitized public system status")
async def public_status_summary(
    request: Request,
    response: Response,
    period: Literal["24h", "7d", "30d"] = Query("24h"),
) -> dict[str, object]:
    response.headers["Cache-Control"] = "public, max-age=15, stale-while-revalidate=45"
    backend = MonitoringBackends(get_settings())
    try:
        data = await _summary_data(period, backend)
    except MonitoringBackendUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Public monitoring data is unavailable",
        ) from exc
    return {
        "data": data,
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }


@router.get(
    "/status/services/{slug}/uptime",
    summary="Get recorded daily availability for a public service",
)
async def public_service_uptime(
    slug: str,
    request: Request,
    response: Response,
    period: Literal["7d", "30d", "90d"] = Query("30d"),
) -> dict[str, object]:
    if slug != _API_SERVICE["slug"]:
        raise HTTPException(status_code=404, detail="Public service not found")

    now = datetime.now(UTC)
    days = {"7d": 7, "30d": 30, "90d": 90}[period]
    start = int((now - timedelta(days=days)).timestamp())
    end = int(now.timestamp())
    step = 24 * 60 * 60
    backend = MonitoringBackends(get_settings())
    uptime_query = 'avg(avg_over_time(up{job="api"}[1d]))'
    coverage_query = 'avg(count_over_time(up{job="api"}[1d]))'
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=120"
    try:
        uptime_results, coverage_results = await asyncio.gather(
            backend.prometheus_query_range(uptime_query, start, end, step),
            backend.prometheus_query_range(coverage_query, start, end, step),
        )
    except MonitoringBackendUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Public uptime history is unavailable",
        ) from exc

    uptime_by_day = _series_points(uptime_results)
    coverage_by_day = _series_points(coverage_results)
    points: list[dict[str, object]] = []
    for date, measured_uptime in sorted(uptime_by_day.items()):
        sample_count = coverage_by_day.get(date)
        if sample_count is None or not 0 <= measured_uptime <= 1:
            continue
        coverage = min(sample_count / _EXPECTED_SCRAPES_PER_DAY, 1.0)
        complete_enough = coverage >= _MIN_DAILY_COVERAGE
        points.append(
            {
                "date": date,
                "uptime_percent": round(measured_uptime * 100, 3) if complete_enough else None,
                "coverage_percent": round(coverage * 100, 1),
                "state": "measured" if complete_enough else "incomplete",
            }
        )

    return {
        "data": {
            "service": _API_SERVICE["name"],
            "period": period,
            "points": points,
            "source": (
                "Daily averages of Prometheus API scrape checks. A day is counted as uptime "
                "only when at least 80% of its expected 15-second checks were recorded. "
                "Missing days are omitted, not treated as successful."
            ),
            "maintenance_included": True,
        },
        "meta": {"request_id": getattr(request.state, "correlation_id", "unknown")},
    }
