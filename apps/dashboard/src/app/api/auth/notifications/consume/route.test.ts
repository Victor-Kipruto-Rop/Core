// @vitest-environment node

import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { createAuthNotificationFlash } from "@/lib/notifications/auth-flash";
import { POST } from "./route";

const accessToken = "validated-access-token";
const origin = "https://dashboard.example.test";

function requestWithFlash(
  flash: ReturnType<typeof createAuthNotificationFlash>,
  requestOrigin = origin,
) {
  return new NextRequest(`${origin}/api/auth/notifications/consume`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      cookie: `${OIDC_COOKIE_NAMES.accessToken}=${accessToken}; ${flash.cookieName}=${encodeURIComponent(flash.value)}`,
    },
    body: JSON.stringify({ eventId: flash.eventId }),
  });
}

describe("POST /api/auth/notifications/consume", () => {
  it("returns the validated event and expires its HttpOnly cookie", async () => {
    const flash = createAuthNotificationFlash(accessToken);
    const request = requestWithFlash(flash);

    const response = await POST(request);

    expect(await response.json()).toMatchObject({
      notification: {
        eventCode: "AUTH_LOGIN_COMPLETED",
        eventId: expect.any(String),
      },
    });
    const clearedCookie = response.cookies.get(flash.cookieName);
    expect(clearedCookie?.value).toBe("");
    expect(clearedCookie?.httpOnly).toBe(true);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not consume flash notifications for cross-origin requests", async () => {
    const flash = createAuthNotificationFlash(accessToken);
    const request = requestWithFlash(flash, "https://attacker.example");

    const response = await POST(request);

    expect(response.status).toBe(403);
    expect(response.cookies.get(flash.cookieName)).toBeUndefined();
  });
});
