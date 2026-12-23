import { NextRequest, NextResponse } from "next/server";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { listAuthSessions } from "@/lib/auth/session-store";

const headers = { "Cache-Control": "no-store" };
export async function GET(request: NextRequest) {
  const id = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!id)
    return NextResponse.json(
      { error: "AUTHENTICATION_REQUIRED" },
      { status: 401, headers },
    );
  try {
    const result = await listAuthSessions(id);
    if (result.status === "ok")
      return NextResponse.json({ sessions: result.sessions }, { headers });
    return NextResponse.json(
      {
        error:
          result.status === "legacy"
            ? "SIGN_IN_AGAIN_REQUIRED"
            : "AUTHENTICATION_REQUIRED",
      },
      { status: result.status === "legacy" ? 409 : 401, headers },
    );
  } catch {
    return NextResponse.json(
      { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
      { status: 503, headers },
    );
  }
}
