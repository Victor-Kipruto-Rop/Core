from pydantic import BaseModel, Field


def _empty_details() -> list[object]:
    return []


class HealthResponse(BaseModel):
    status: str
    service: str
    environment: str
    timestamp: str


class DependencyStatus(BaseModel):
    name: str
    status: str
    detail: str | None = None


class ReadinessResponse(BaseModel):
    status: str
    dependencies: list[DependencyStatus]


class VersionResponse(BaseModel):
    name: str
    version: str
    environment: str


class ApiErrorPayload(BaseModel):
    code: str = Field(description="Stable machine-readable error code")
    message: str
    details: list[object] = Field(default_factory=_empty_details)


class ErrorMeta(BaseModel):
    request_id: str


class ApiError(BaseModel):
    error: ApiErrorPayload
    meta: ErrorMeta
