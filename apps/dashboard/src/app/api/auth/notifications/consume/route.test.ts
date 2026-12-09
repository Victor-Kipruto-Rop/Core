// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStoreMocks = vi.hoisted(() => ({
  readAuthSession: vi.fn(),
  storeOidcTransaction: vi.fn(),
}));

vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);

import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { createAuthNotificationFlash } from "@/lib/notifications/auth-flash";
import { POST } from "./route";

const accessToken = "validated-access-token";
const sessionId = "I".repeat(43);
const origin = "https://dashboard.example.test";

beforeEach(() => {
  sessionStoreMocks.readAuthSession.mockResolvedValue({
    accessToken,
    refreshToken: "refresh",
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

function requestWithFlash(
  flash: ReturnType<typeof createAuthNotificationFlash>,
  requestOrigin = origin,
) {
  return new NextRequest(`${origin}/api/auth/notifications/consume`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      cookie: `${OIDC_COOKIE_NAMES.session}=${sessionId}; ${flash.cookieName}=${encodeURIComponent(flash.value)}`,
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

  it("reports Redis session lookup failures without consuming the notification", async () => {
    sessionStoreMocks.readAuthSession.mockRejectedValue(
      new Error("Redis unavailable"),
    );
    const flash = createAuthNotificationFlash(accessToken);

    const response = await POST(requestWithFlash(flash));

    expect(response.status).toBe(503);
    expect(response.cookies.get(flash.cookieName)).toBeUndefined();
  });
});
