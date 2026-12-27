const NO_STORE = "no-store";
const MAX_BODY_BYTES = 8_192;
const UPSTREAM_PATH = "/public/docs/feedback";

function failure(status: number, code: string, message: string): Response {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": NO_STORE } },
  );
}

function apiOrigin(): string | null {
  const configured = process.env.API_BASE_URL?.trim();
  if (!configured) return null;

  const base = new URL(configured);
  if (
    (base.protocol !== "http:" && base.protocol !== "https:") ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.pathname !== "/" && base.pathname !== "")
  ) {
    throw new Error(
      "API_BASE_URL must be an HTTP(S) origin without credentials or a path.",
    );
  }
  return base.origin;
}

export async function POST(request: Request): Promise<Response> {
  const origin = apiOrigin();
  if (!origin) {
    return failure(
      503,
      "FEEDBACK_UNAVAILABLE",
      "Documentation feedback is not configured for this deployment.",
    );
  }

  const declaredSize = Number(request.headers.get("content-length") ?? 0);
  if (declaredSize > MAX_BODY_BYTES) {
    return failure(413, "PAYLOAD_TOO_LARGE", "Feedback details are too long.");
  }
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    return failure(413, "PAYLOAD_TOO_LARGE", "Feedback details are too long.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return failure(400, "INVALID_JSON", "Feedback must be valid JSON.");
    }
    throw error;
  }
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return failure(400, "INVALID_FEEDBACK", "Feedback must be a JSON object.");
  }

  let upstream: Response;
  try {
    upstream = await fetch(new URL(UPSTREAM_PATH, origin), {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException &&
        (error.name === "AbortError" || error.name === "TimeoutError"))
    ) {
      return failure(
        503,
        "FEEDBACK_UNAVAILABLE",
        "The feedback service could not be reached. Please try again later.",
      );
    }
    throw error;
  }

  await upstream.body?.cancel();
  if (upstream.ok) {
    return Response.json(
      { accepted: true },
      { status: 201, headers: { "Cache-Control": NO_STORE } },
    );
  }
  if (upstream.status === 429) {
    return failure(
      429,
      "RATE_LIMIT_EXCEEDED",
      "Too many feedback submissions. Please try again in a minute.",
    );
  }
  if (upstream.status >= 500) {
    return failure(
      503,
      "FEEDBACK_UNAVAILABLE",
      "The feedback service is temporarily unavailable.",
    );
  }
  return failure(
    400,
    "FEEDBACK_REJECTED",
    "The feedback could not be accepted. Please reload the page and try again.",
  );
}
