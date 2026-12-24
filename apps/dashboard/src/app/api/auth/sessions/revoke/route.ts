import { NextRequest, NextResponse } from "next/server";
import { getPublicAppOrigin, OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { revokeOtherAuthSession } from "@/lib/auth/session-store";

const headers = { "Cache-Control": "no-store" };
function failure(status: number, error: string) {
  return NextResponse.json({ error }, { status, headers });
}
export async function POST(request: NextRequest) {
  const origin = getPublicAppOrigin(request);
  if (!origin || request.headers.get("origin") !== origin)
    return failure(403, "REQUEST_ORIGIN_NOT_ALLOWED");
  const id = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (!id) return failure(401, "AUTHENTICATION_REQUIRED");
  const payload: unknown = await request.json().catch(() => null);
  if (
    !payload ||
    typeof payload !== "object" ||
    !("session_id" in payload) ||
    typeof payload.session_id !== "string" ||
    !/^[a-f0-9]{64}$/.test(payload.session_id)
  )
    return failure(400, "INVALID_SESSION_ID");
  try {
    const result = await revokeOtherAuthSession(id, payload.session_id);
    if (result === "revoked")
      return NextResponse.json(
        { revoked: true, scope: "core_dashboard" },
        { headers },
      );
    if (result === "legacy") return failure(409, "SIGN_IN_AGAIN_REQUIRED");
    if (result === "missing") return failure(401, "AUTHENTICATION_REQUIRED");
    if (result === "current") return failure(409, "USE_CURRENT_SIGN_OUT");
    return failure(404, "SESSION_NOT_FOUND");
  } catch {
    return failure(503, "AUTHENTICATION_SERVICE_UNAVAILABLE");
  }
}
