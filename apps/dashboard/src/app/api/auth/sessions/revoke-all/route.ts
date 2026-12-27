import { NextRequest, NextResponse } from "next/server";
import {
  getPublicAppOrigin,
  OIDC_COOKIE_NAMES,
  secureAuthCookie,
} from "@/lib/auth/oidc";
import { revokeAllAuthSessions } from "@/lib/auth/session-store";

const headers = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const origin = getPublicAppOrigin(request);
  if (!origin || request.headers.get("origin") !== origin) {
    return NextResponse.json(
      { error: "REQUEST_ORIGIN_NOT_ALLOWED" },
      { status: 403, headers },
    );
  }
  const session = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!session)
    return NextResponse.json(
      { error: "AUTHENTICATION_REQUIRED" },
      { status: 401, headers },
    );

  try {
    const result = await revokeAllAuthSessions(session);
    if (result === "legacy")
      return NextResponse.json(
        { error: "SIGN_IN_AGAIN_REQUIRED" },
        { status: 409, headers },
      );
    if (result === "missing")
      return NextResponse.json(
        { error: "AUTHENTICATION_REQUIRED" },
        { status: 401, headers },
      );
    const response = NextResponse.json(
      { revoked: true, scope: "core_dashboard" },
      { headers },
    );
    response.cookies.set(OIDC_COOKIE_NAMES.session, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: secureAuthCookie(origin),
      maxAge: 0,
      path: "/",
    });
    return response;
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers },
    );
  }
}
