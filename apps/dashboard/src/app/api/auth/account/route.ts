import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getKeycloakIssuer,
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import {
  deleteAuthSession,
  readAuthSession,
  revokeAllAuthSessions,
  type AuthSession,
} from "@/lib/auth/session-store";
import { getServerEnvironment } from "@/lib/auth/server-environment";

function failure(status: number, error: string): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const appOrigin = getPublicAppOrigin(request);
  if (!appOrigin || request.headers.get("origin") !== appOrigin) {
    return failure(403, "REQUEST_ORIGIN_NOT_ALLOWED");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return failure(400, "INVALID_REQUEST");
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("confirmation" in payload) ||
    payload.confirmation !== "DELETE"
  ) {
    return failure(400, "INVALID_CONFIRMATION");
  }

  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!sessionId) return failure(401, "AUTHENTICATION_REQUIRED");

  let session: AuthSession | null;
  try {
    session = await readAuthSession(sessionId);
  } catch {
    return failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
  }
  if (!session) return failure(401, "AUTHENTICATION_REQUIRED");

  if (!session.owner || typeof session.generation !== "string") {
    return failure(409, "SIGN_IN_AGAIN_REQUIRED");
  }

  let appEnvironment;
  try {
    appEnvironment = getServerEnvironment();
  } catch {
    return failure(503, "API_UNAVAILABLE");
  }
  const configuredApiUrl =
    process.env.API_BASE_URL?.trim() ||
    (appEnvironment === "development"
      ? process.env.NEXT_PUBLIC_API_BASE_URL?.trim() || "http://localhost:8000"
      : "");
  let apiUrl: URL;
  try {
    if (!configuredApiUrl) return failure(503, "API_UNAVAILABLE");
    apiUrl = new URL("/api/v1/auth/account", configuredApiUrl);
  } catch {
    return failure(503, "API_UNAVAILABLE");
  }

  let apiResponse: Response;
  try {
    apiResponse = await fetch(apiUrl, {
      method: "DELETE",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
        "X-Correlation-ID": randomUUID(),
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return failure(503, "API_UNAVAILABLE");
  }
  if (!apiResponse.ok) {
    let code = "ACCOUNT_DELETION_FAILED";
    try {
      const body: unknown = await apiResponse.json();
      if (
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "object" &&
        body.error !== null &&
        "code" in body.error &&
        body.error.code === "ACCOUNT_OWNS_WORKSPACE"
      ) {
        code = "ACCOUNT_OWNS_WORKSPACE";
      }
    } catch {
      code = "ACCOUNT_DELETION_FAILED";
    }
    return failure(apiResponse.status, code);
  }

  try {
    const revoked = await revokeAllAuthSessions(sessionId);
    if (revoked === "legacy") {
      await deleteAuthSession(sessionId);
      throw new Error("Verified identity unavailable");
    }
  } catch {
    const response = failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
    response.cookies.set(OIDC_COOKIE_NAMES.session, "", {
      httpOnly: true,
      secure: secureAuthCookie(appOrigin),
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    return response;
  }

  const issuer = getKeycloakIssuer();
  const logoutUrl = issuer
    ? new URL(`${issuer}/protocol/openid-connect/logout`)
    : new URL("/", appOrigin);
  if (issuer) {
    logoutUrl.searchParams.set("client_id", "data-platform-dashboard");
    logoutUrl.searchParams.set("post_logout_redirect_uri", appOrigin);
  }
  const response = NextResponse.json(
    { data: { logout_url: logoutUrl.href }, meta: {} },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(OIDC_COOKIE_NAMES.session, "", {
    httpOnly: true,
    secure: secureAuthCookie(appOrigin),
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}
