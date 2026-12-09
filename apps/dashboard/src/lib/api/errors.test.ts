import { describe, expect, it } from "vitest";
import { ApiError, errorMessage, parseApiError } from "./errors";

describe("API error messages", () => {
  it("does not classify every unauthorized response as an expired session", () => {
    expect(
      errorMessage(new ApiError("raw provider detail", 401, "HTTP_401", null)),
    ).toBe("You need to sign in to complete this request.");
    expect(
      errorMessage(
        new ApiError("raw provider detail", 401, "SESSION_EXPIRED", null),
      ),
    ).toBe("Your session has expired. Please sign in again.");
  });

  it("maps stable backend error codes to safe messages", () => {
    expect(
      errorMessage(
        new ApiError("raw backend detail", 503, "SERVICE_UNAVAILABLE", null),
      ),
    ).toBe("The service is temporarily unavailable. Please try again.");
    expect(
      errorMessage(
        new ApiError("raw backend detail", 500, "INTERNAL_SERVER_ERROR", null),
      ),
    ).toBe("Something went wrong. Please try again.");
  });

  it("normalizes the standard backend envelope and legacy errors", () => {
    const standard = parseApiError(
      {
        error: {
          code: "SESSION_EXPIRED",
          message: "provider detail",
          details: [],
        },
        meta: { request_id: "request-123" },
      },
      401,
      null,
    );
    const legacy = parseApiError(
      { error: "http_error", message: "private detail" },
      404,
      "header-456",
    );

    expect(standard).toMatchObject({
      code: "SESSION_EXPIRED",
      message: "provider detail",
      requestId: "request-123",
    });
    expect(legacy).toMatchObject({
      code: "http_error",
      message: "private detail",
      requestId: "header-456",
    });
    expect(errorMessage(legacy)).toBe("The requested resource is unavailable.");
  });
});
