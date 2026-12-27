export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

export function parseApiError(
  payload: unknown,
  status: number,
  responseRequestId: string | null,
): ApiError {
  const body = asRecord(payload);
  const errorBody = asRecord(body?.error);
  const meta = asRecord(body?.meta);
  const errorCode = errorBody?.code;
  const errorMessage = errorBody?.message;
  const legacyError = body?.error;
  const requestIdValue =
    meta?.request_id ?? body?.correlation_id ?? body?.request_id;

  return new ApiError(
    (typeof errorMessage === "string" && errorMessage) ||
      (typeof body?.message === "string" && body.message) ||
      "The request could not be completed.",
    status,
    (typeof errorCode === "string" && errorCode) ||
      (typeof legacyError === "string" && legacyError) ||
      `HTTP_${status}`,
    responseRequestId ??
      (typeof requestIdValue === "string" ? requestIdValue : null),
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const codeMessages: Record<string, string> = {
      ACCESS_DENIED: "You do not have permission to perform this action.",
      AUTHENTICATION_REQUIRED: "Sign in to continue.",
      BAD_REQUEST: "The request could not be processed.",
      INTERNAL_SERVER_ERROR: "Something went wrong. Please try again.",
      PAYLOAD_TOO_LARGE: "The request is too large.",
      RATE_LIMIT_EXCEEDED: "Too many requests. Please try again later.",
      RESOURCE_CONFLICT: "This operation conflicts with an existing resource.",
      RESOURCE_NOT_FOUND: "The requested resource is unavailable.",
      REQUEST_TIMEOUT: "The request timed out. Please try again.",
      SERVICE_UNAVAILABLE:
        "The service is temporarily unavailable. Please try again.",
      SESSION_EXPIRED: "Your session has expired. Please sign in again.",
      WORKSPACE_AI_CONNECTION_REQUIRED:
        "Connect a workspace AI model to use this feature.",
      VALIDATION_ERROR: "Please review the highlighted fields.",
    };
    const codeMessage = codeMessages[error.code];
    if (codeMessage) return codeMessage;

    const messages: Record<number, string> = {
      400: "Unable to process the request.",
      401: "You need to sign in to complete this request.",
      403: "You do not have permission to perform this action.",
      404: "The requested resource is unavailable.",
      409: "This operation conflicts with an existing resource.",
      422: "Please review the highlighted fields.",
      429: "Too many requests. Please try again later.",
      500: "Something went wrong. Please try again.",
      502: "A service is temporarily unavailable. Please try again.",
      503: "The service is temporarily unavailable. Please try again.",
      504: "The request timed out. Please try again.",
    };
    return (
      messages[error.status] ??
      "The request could not be completed. Please try again."
    );
  }
  if (error instanceof Error && error.name === "AbortError")
    return "The request was cancelled.";
  if (error instanceof TypeError)
    return "Unable to connect. Check your connection and try again.";
  return "Something went wrong. Please try again.";
}
