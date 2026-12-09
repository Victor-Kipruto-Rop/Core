import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  AUTH_NOTIFICATION_FLASH_PATH,
  createAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";
import { POST } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("OIDC logout", () => {
  it("clears session and in-progress authorization cookies", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const flash = createAuthNotificationFlash("validated-access-token");

    const response = POST(
      new NextRequest("http://localhost:3001/api/auth/logout", {
        method: "POST",
        headers: {
          cookie: `${flash.cookieName}=${encodeURIComponent(flash.value)}`,
        },
      }),
    );

    expect(response.headers.get("location")).toContain(
      "/protocol/openid-connect/logout",
    );
    for (const name of [
      "dp_access",
      "dp_refresh",
      "dp_oidc_state",
      "dp_oidc_verifier",
      "dp_oidc_nonce",
      "dp_oidc_return",
    ]) {
      expect(response.cookies.get(name)?.value ?? "").toBe("");
    }
    expect(
      response.cookies
        .getAll()
        .some((cookie) =>
          cookie.name.startsWith(AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX),
        ),
    ).toBe(true);
    expect(response.cookies.get(flash.cookieName)?.value).toBe("");
    expect(response.cookies.get(flash.cookieName)?.path).toBe(
      AUTH_NOTIFICATION_FLASH_PATH,
    );
  });
});
