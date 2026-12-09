from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from croniter import croniter

MIN_SCHEDULE_INTERVAL = timedelta(minutes=5)
MAX_MISFIRE_SCAN = 2_000
MISFIRE_GRACE = timedelta(minutes=1)


def validate_schedule(
    expression: str,
    timezone_name: str,
    *,
    minimum_interval: timedelta = MIN_SCHEDULE_INTERVAL,
) -> None:
    if len(expression.split()) != 5 or not croniter.is_valid(expression):
        raise ValueError("Schedule must use a valid five-field cron expression.")
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as exc:
        raise ValueError("Schedule timezone must be a valid IANA timezone.") from exc
    base = datetime.now(UTC).astimezone(zone).replace(tzinfo=None)
    iterator = croniter(expression, base, ret_type=datetime)
    previous: datetime | None = None
    for _ in range(4):
        local_time = iterator.get_next()
        resolved = _resolve_local_time(local_time, zone)
        if resolved is None:
            continue
        if previous is not None and resolved - previous < minimum_interval:
            raise ValueError(
                "Schedule interval cannot be shorter than "
                f"{int(minimum_interval.total_seconds())} seconds."
            )
        previous = resolved
    if previous is None:
        raise ValueError("Schedule has no valid occurrences in the selected timezone.")


def next_occurrence(expression: str, timezone_name: str, after: datetime) -> datetime:
    if after.tzinfo is None:
        raise ValueError("Schedule calculation requires an aware timestamp.")
    zone = ZoneInfo(timezone_name)
    local_after = after.astimezone(zone).replace(tzinfo=None)
    iterator = croniter(expression, local_after, ret_type=datetime)
    for _ in range(10):
        local_time = iterator.get_next()
        candidate = _resolve_local_time(local_time, zone)
        if candidate is not None and candidate > after.astimezone(UTC):
            return candidate.astimezone(UTC)
    raise ValueError("Could not calculate the next schedule occurrence.")


def previous_occurrence(expression: str, timezone_name: str, before: datetime) -> datetime:
    if before.tzinfo is None:
        raise ValueError("Schedule calculation requires an aware timestamp.")
    zone = ZoneInfo(timezone_name)
    local_before = before.astimezone(zone).replace(tzinfo=None)
    iterator = croniter(expression, local_before, ret_type=datetime)
    next_local = iterator.get_next()
    folded_candidate = _resolve_local_time(next_local, zone)
    if folded_candidate is not None and folded_candidate.astimezone(UTC) < before.astimezone(UTC):
        return folded_candidate.astimezone(UTC)
    iterator = croniter(expression, local_before, ret_type=datetime)
    for _ in range(10):
        local_time = iterator.get_prev()
        candidate = _resolve_local_time(local_time, zone)
        if candidate is not None and candidate.astimezone(UTC) < before.astimezone(UTC):
            return candidate.astimezone(UTC)
    raise ValueError("Could not calculate the previous schedule occurrence.")


def select_misfire_occurrences(
    due: Sequence[datetime], policy: str, max_catch_up: int
) -> tuple[list[datetime], list[datetime]]:
    if any(item.tzinfo is None for item in due):
        raise ValueError("Schedule occurrences must be timezone-aware.")
    ordered = sorted(item.astimezone(UTC) for item in due)
    if policy not in {"skip", "latest", "catch_up"}:
        raise ValueError("Unknown schedule misfire policy.")
    if max_catch_up < 1:
        raise ValueError("Catch-up limit must be positive.")
    if len(ordered) <= 1:
        return ordered, []
    if policy == "skip":
        return [], ordered
    if policy == "latest":
        return [ordered[-1]], ordered[:-1]
    return ordered[-max_catch_up:], ordered[:-max_catch_up]


def _resolve_local_time(local_time: datetime, zone: ZoneInfo) -> datetime | None:
    candidate = local_time.replace(tzinfo=zone, fold=0)
    round_trip = candidate.astimezone(UTC).astimezone(zone).replace(tzinfo=None)
    if round_trip != local_time.replace(tzinfo=None):
        return None
    return candidate
