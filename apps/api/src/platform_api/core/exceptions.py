class PlatformError(Exception):
    code: str = "PLATFORM_ERROR"
    status_code: int = 400

    def __init__(self, message: str, details: list[object] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or []


class ResourceNotFound(PlatformError):
    code = "RESOURCE_NOT_FOUND"
    status_code = 404


class ConflictError(PlatformError):
    code = "RESOURCE_CONFLICT"
    status_code = 409


class CrossWorkspaceReference(PlatformError):
    code = "CROSS_WORKSPACE_REFERENCE"
    status_code = 422
