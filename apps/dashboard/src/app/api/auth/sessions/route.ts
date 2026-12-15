import { NextRequest, NextResponse } from "next/server";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { listAuthSessions, readAuthSession } from "@/lib/auth/session-store";

function failure(status: number, code: string): NextResponse {
  return NextResponse.json(
    { error: code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!sessionId) return failure(401, "AUTHENTICATION_REQUIRED");

  try {
    const session = await readAuthSession(sessionId);
    if (!session) return failure(401, "AUTHENTICATION_REQUIRED");
    if (!session.subject) return failure(409, "SESSION_UPGRADE_REQUIRED");
    const sessions = await listAuthSessions(session.subject, sessionId);
    return NextResponse.json(
      { data: { sessions }, meta: {} },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
  }
}
