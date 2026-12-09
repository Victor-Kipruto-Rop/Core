from __future__ import annotations

import asyncio
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import TypeVar

from .base import ConnectorError, ConnectorResult, ExtractContext

T = TypeVar("T")


@dataclass(frozen=True)
class RetryPolicy:
    attempts: int = 3
    base_delay_seconds: float = 0.25
    max_delay_seconds: float = 8.0
    jitter: float = 0.2

    def __post_init__(self) -> None:
        if self.attempts < 1:
            raise ValueError("attempts must be at least one")
        if self.base_delay_seconds < 0 or self.max_delay_seconds < 0:
            raise ValueError("retry delays cannot be negative")
        if not 0 <= self.jitter <= 1:
            raise ValueError("jitter must be between zero and one")

    async def run(self, operation: Callable[[], Awaitable[T]]) -> T:
        for attempt in range(self.attempts):
            try:
                return await operation()
            except ConnectorError as exc:
                if not exc.retryable or attempt + 1 == self.attempts:
                    raise
                delay = min(self.max_delay_seconds, self.base_delay_seconds * (2**attempt))
                jittered = delay * secrets.SystemRandom().uniform(1 - self.jitter, 1 + self.jitter)
                await asyncio.sleep(jittered)
        raise AssertionError("retry loop exited unexpectedly")


class AsyncRateLimiter:
    def __init__(self, requests_per_second: float) -> None:
        if requests_per_second <= 0:
            raise ValueError("requests_per_second must be positive")
        self._interval = 1.0 / requests_per_second
        self._lock = asyncio.Lock()
        self._next_request_at = 0.0

    async def acquire(self) -> None:
        async with self._lock:
            now = asyncio.get_running_loop().time()
            wait = self._next_request_at - now
            if wait > 0:
                await asyncio.sleep(wait)
            self._next_request_at = asyncio.get_running_loop().time() + self._interval


def classify_error(error: Exception) -> ConnectorError:
    if isinstance(error, ConnectorError):
        return error
    if isinstance(error, TimeoutError):
        return ConnectorError(
            "TIMEOUT", "The source did not respond before the timeout.", retryable=True
        )
    return ConnectorError("SOURCE_ERROR", "The connector operation failed.")


async def paged_extract(
    fetch_page: Callable[[Mapping[str, object]], Awaitable[ConnectorResult]],
    context: ExtractContext,
) -> AsyncIterator[ConnectorResult]:
    checkpoint = dict(context.checkpoint)
    seen: set[str] = set()
    emitted = 0
    while True:
        if context.cancellation_requested:
            raise ConnectorError("CANCELLED", "The ingestion run was cancelled.")
        page = await fetch_page(checkpoint)
        if not page.records and not page.next_checkpoint:
            return
        fingerprint = repr(sorted(page.next_checkpoint.items()))
        if page.next_checkpoint and fingerprint in seen:
            raise ConnectorError("PAGINATION_LOOP", "The source repeated a pagination checkpoint.")
        seen.add(fingerprint)
        remaining = context.limit - emitted if context.limit is not None else None
        records = page.records[:remaining] if remaining is not None else page.records
        if records:
            emitted += len(records)
            yield ConnectorResult(
                records,
                page.next_checkpoint,
                page.has_more and (context.limit is None or emitted < context.limit),
            )
        if not page.has_more or (context.limit is not None and emitted >= context.limit):
            return
        checkpoint = dict(page.next_checkpoint)
