const MAX_BODY_BYTES = 8192;
const NO_STORE = { "Cache-Control": "no-store" };

function failure(status: number, code: string): Response {
  return Response.json(
    {
      error: { code, message: "Unable to send your message. Please try again." },
      meta: { request_id: crypto.randomUUID() },
    },
    { status, headers: NO_STORE },
  );
}

export async function POST(request: Request): Promise<Response> {
  const configured = process.env.API_BASE_URL?.trim();
  if (!configured) return failure(503, "CONTACT_UNAVAILABLE");
  let origin: string;
  try {
    const url = new URL(configured);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      return failure(503, "CONTACT_UNAVAILABLE");
    }
    origin = url.origin;
  } catch {
    return failure(503, "CONTACT_UNAVAILABLE");
  }
  if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") {
    return failure(415, "INVALID_CONTENT_TYPE");
  }
  const declaredSize = Number(request.headers.get("content-length") ?? 0);
  if (!Number.isFinite(declaredSize) || declaredSize > MAX_BODY_BYTES) return failure(413, "PAYLOAD_TOO_LARGE");
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return failure(413, "PAYLOAD_TOO_LARGE");
  try {
    const payload: unknown = JSON.parse(body);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return failure(400, "INVALID_CONTACT_REQUEST");
  } catch {
    return failure(400, "INVALID_JSON");
  }
  try {
    const upstream = await fetch(new URL("/api/v1/contact", origin), {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body, signal: AbortSignal.timeout(30_000),
    });
    if (!upstream.ok) {
      await upstream.body?.cancel();
      return failure(upstream.status === 429 ? 429 : upstream.status >= 500 ? 503 : 400,
        upstream.status === 429 ? "RATE_LIMIT_EXCEEDED" : "CONTACT_REJECTED");
    }
    const result: unknown = await upstream.json();
    if (!result || typeof result !== "object" || !("data" in result)) return failure(502, "INVALID_CONTACT_RESPONSE");
    const data = result.data;
    if (!data || typeof data !== "object" || !("reference" in data) || typeof data.reference !== "string") return failure(502, "INVALID_CONTACT_RESPONSE");
    return Response.json({ data: { reference: data.reference } }, { status: 201, headers: NO_STORE });
  } catch {
    return failure(503, "CONTACT_UNAVAILABLE");
  }
}
