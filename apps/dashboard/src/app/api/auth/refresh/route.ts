import { NextRequest, NextResponse } from "next/server";
import { getKeycloakIssuer, OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";

export async function POST(request: NextRequest) {
  const issuer = getKeycloakIssuer();
  const refreshToken = request.cookies.get(
    OIDC_COOKIE_NAMES.refreshToken,
  )?.value;
  if (!issuer || !refreshToken) {
    return NextResponse.json(
      { error: "AUTHENTICATION_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(`${issuer}/protocol/openid-connect/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: "data-platform-dashboard",
        refresh_token: refreshToken,
      }),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!tokenResponse.ok) {
    const response = NextResponse.json(
      { error: "AUTHENTICATION_EXPIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.delete(OIDC_COOKIE_NAMES.accessToken);
    response.cookies.delete(OIDC_COOKIE_NAMES.refreshToken);
    return response;
  }

  let payload: unknown;
  try {
    payload = await tokenResponse.json();
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("access_token" in payload) ||
    typeof payload.access_token !== "string" ||
    !payload.access_token
  ) {
    return NextResponse.json(
      { error: "AUTHENTICATION_INVALID_RESPONSE" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  const nextRefresh =
    "refresh_token" in payload && typeof payload.refresh_token === "string"
      ? payload.refresh_token
      : refreshToken;
  const response = NextResponse.json(
    { data: { refreshed: true }, meta: {} },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set(OIDC_COOKIE_NAMES.accessToken, payload.access_token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 300,
    path: "/",
  });
  response.cookies.set(OIDC_COOKIE_NAMES.refreshToken, nextRefresh, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 1800,
    path: "/",
  });
  return response;
}
