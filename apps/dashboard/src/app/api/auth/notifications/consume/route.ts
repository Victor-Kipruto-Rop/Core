import { NextRequest, NextResponse } from "next/server";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { readAuthSession } from "@/lib/auth/session-store";
import {
  authNotificationFlashCookieName,
  AUTH_NOTIFICATION_FLASH_PATH,
  readAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";

function response(
  notification: ReturnType<typeof readAuthNotificationFlash>,
  cookieName: string | null,
) {
  const result = NextResponse.json(
    { notification },
    { headers: { "Cache-Control": "no-store" } },
  );
  if (cookieName) {
    result.cookies.set(cookieName, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: AUTH_NOTIFICATION_FLASH_PATH,
    });
  }
  return result;
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  let eventId: unknown;
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && "eventId" in body) {
      eventId = body.eventId;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const cookieName =
    typeof eventId === "string"
      ? authNotificationFlashCookieName(eventId)
      : null;
  if (!cookieName) return response(null, null);

  let accessToken: string | undefined;
  const sessionId = request.cookies.get(OIDC_COOKIE_NAMES.session)?.value;
  if (sessionId) {
    try {
      accessToken = (await readAuthSession(sessionId))?.accessToken;
    } catch {
      return NextResponse.json(
        { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
  }
  const notification = readAuthNotificationFlash(
    request.cookies.get(cookieName)?.value,
    accessToken,
  );
  return response(notification, cookieName);
}
