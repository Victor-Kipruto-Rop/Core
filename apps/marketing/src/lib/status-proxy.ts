const NO_STORE = "no-store";

function unavailable(message: string): Response {
  return Response.json(
    {
      error: {
        type: "status_source_unavailable",
        message,
      },
    },
    {
      status: 503,
      headers: { "Cache-Control": NO_STORE },
    },
  );
}

export async function proxyStatusRequest(
  path: string,
  period?: string,
): Promise<Response> {
  const configuredBase = process.env.API_BASE_URL?.trim();
  if (!configuredBase) {
    return unavailable(
      "Live monitoring is not configured for this public-site deployment.",
    );
  }

  const base = new URL(configuredBase);
  if (
    (base.protocol !== "http:" && base.protocol !== "https:") ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    (base.pathname !== "/" && base.pathname !== "")
  ) {
    throw new Error("API_BASE_URL must be an HTTP(S) origin without credentials or a path.");
  }
  if (!path.startsWith("/api/v1/status/")) {
    throw new Error("Status proxy path is not allow-listed.");
  }

  const upstreamUrl = new URL(path, base.origin);
  if (period) upstreamUrl.searchParams.set("period", period);

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    if (
      error instanceof TypeError ||
      (error instanceof DOMException &&
        (error.name === "AbortError" || error.name === "TimeoutError"))
    ) {
      return unavailable("The live monitoring service could not be reached.");
    }
    throw error;
  }

  const headers = new Headers();
  const contentType = upstream.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  headers.set(
    "Cache-Control",
    upstream.ok
      ? (upstream.headers.get("Cache-Control") ??
          "public, max-age=15, stale-while-revalidate=45")
      : NO_STORE,
  );

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}
