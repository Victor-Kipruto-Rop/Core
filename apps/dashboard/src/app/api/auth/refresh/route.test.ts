// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import { POST } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function request(refreshToken?: string) {
  return new NextRequest("http://localhost:3001/api/auth/refresh", {
    method: "POST",
    headers: refreshToken
      ? { cookie: `${OIDC_COOKIE_NAMES.refreshToken}=${refreshToken}` }
      : undefined,
  });
}

describe("OIDC refresh", () => {
  it("requires a refresh session cookie", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );

    const response = await POST(request());

    expect(response.status).toBe(401);
  });

  it("rotates access and refresh cookies", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            access_token: "new-access",
            refresh_token: "new-refresh",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const response = await POST(request("old-refresh"));

    expect(response.status).toBe(200);
    expect(response.cookies.get(OIDC_COOKIE_NAMES.accessToken)?.value).toBe(
      "new-access",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.refreshToken)?.value).toBe(
      "new-refresh",
    );
  });

  it("clears session cookies when refresh is expired", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const response = await POST(request("expired-refresh"));

    expect(response.status).toBe(401);
    expect(response.cookies.get(OIDC_COOKIE_NAMES.accessToken)?.value).toBe("");
    expect(response.cookies.get(OIDC_COOKIE_NAMES.refreshToken)?.value).toBe(
      "",
    );
  });
});
