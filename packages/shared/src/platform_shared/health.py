from dataclasses import dataclass


@dataclass(frozen=True)
class HealthCheckResult:
    name: str
    status: str
    detail: str | None = None

    @property
    def healthy(self) -> bool:
        return self.status == "healthy"
