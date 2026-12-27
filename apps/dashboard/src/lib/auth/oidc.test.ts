import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./session-store", () => ({
  storeOidcTransaction: vi.fn(),
}));

import { storeOidcTransaction } from "./session-store";
import {
  createOidcAuthorizationRedirect,
  getKeycloakIssuer,
  getPublicAppOrigin,
  secureAuthCookie,
} from "./oidc";

describe("OIDC authorization redirects", () => {
  beforeEach(() => {
    vi.mocked(storeOidcTransaction).mockResolvedValue();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.mocked(storeOidcTransaction).mockReset();
  });

  it("uses PKCE and stores state, nonce, verifier, and return path server-side", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform/",
    );
    const request = new NextRequest(
      "http://localhost:3001/api/auth/register?returnTo=%2F%2Fevil.example",
    );
    const response = await createOidcAuthorizationRedirect(
      request,
      "registrations",
    );
    const location = new URL(response.headers.get("location") ?? "");
    const state = location.searchParams.get("state");
    const storedTransaction =
      vi.mocked(storeOidcTransaction).mock.calls[0]?.[1];

    expect(location.pathname).toBe(
      "/realms/data-platform/protocol/openid-connect/registrations",
    );
    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3001/api/auth/callback",
    );
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(response.cookies.getAll()).toEqual([]);
    expect(storedTransaction).toMatchObject({
      state,
      nonce: location.searchParams.get("nonce"),
      returnTo: "/",
    });
    expect(
      createHash("sha256")
        .update(storedTransaction?.verifier ?? "")
        .digest("base64url"),
    ).toBe(location.searchParams.get("code_challenge"));
  });

  it("can request interactive login when changing the authenticated account", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const request = new NextRequest(
      "http://localhost:3001/api/auth/login?prompt=login&returnTo=%2F",
    );

    const response = await createOidcAuthorizationRedirect(request, "auth");
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.searchParams.get("prompt")).toBe("login");
  });

  it("uses the configured public origin for OIDC callbacks", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    const request = new NextRequest(
      "http://dashboard-container:3000/api/auth/login",
    );

    const response = await createOidcAuthorizationRedirect(request, "auth");
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback",
    );
    expect(getPublicAppOrigin(request)).toBe("http://localhost:3000");
  });

  it("requires a configured public origin in production", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");

    expect(
      getPublicAppOrigin(
        new NextRequest("http://dashboard.example.test/api/auth/login"),
      ),
    ).toBeNull();
    expect(
      getPublicAppOrigin(
        new NextRequest("https://dashboard.example.test/api/auth/login"),
      ),
    ).toBeNull();
  });

  it("isolates pending authentication transactions across tabs", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const first = await createOidcAuthorizationRedirect(
      new NextRequest("http://localhost:3001/api/auth/login?returnTo=%2Ffirst"),
      "auth",
    );
    const second = await createOidcAuthorizationRedirect(
      new NextRequest(
        "http://localhost:3001/api/auth/login?returnTo=%2Fsecond",
      ),
      "auth",
    );
    const firstState = new URL(
      first.headers.get("location") ?? "",
    ).searchParams.get("state");
    const secondState = new URL(
      second.headers.get("location") ?? "",
    ).searchParams.get("state");

    expect(firstState).toBeTruthy();
    expect(secondState).toBeTruthy();
    expect(firstState).not.toBe(secondState);
    expect(storeOidcTransaction).toHaveBeenCalledTimes(2);
    expect(vi.mocked(storeOidcTransaction).mock.calls[0]?.[0]).toBe(firstState);
    expect(vi.mocked(storeOidcTransaction).mock.calls[1]?.[0]).toBe(
      secondState,
    );
  });

  it("does not redirect to Keycloak when Redis cannot store the transaction", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.mocked(storeOidcTransaction).mockRejectedValue(
      new Error("Redis unavailable"),
    );

    const response = await createOidcAuthorizationRedirect(
      new NextRequest("http://localhost:3001/api/auth/login"),
      "auth",
    );

    expect(response.headers.get("location")).toBe(
      "http://localhost:3001/auth/error?reason=service_unavailable",
    );
  });

  it("requires explicit TLS origin and issuer for staging even with a development public label", async () => {
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/core",
    );
    const request = new NextRequest(
      "https://attacker.example.test/api/auth/login",
    );
    expect(getPublicAppOrigin(request)).toBeNull();
    expect(getKeycloakIssuer()).toBeNull();
    expect(secureAuthCookie("http://localhost:3000")).toBe(true);
    expect(
      (await createOidcAuthorizationRedirect(request, "auth")).status,
    ).toBe(503);
    expect(storeOidcTransaction).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://core.example.test");
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "https://id.example.test/realms/core",
    );
    expect(getPublicAppOrigin(request)).toBe("https://core.example.test");
    expect(getKeycloakIssuer()).toBe("https://id.example.test/realms/core");
  });

  it("keeps cookies secure for a nonlocal HTTP origin", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "development");
    expect(secureAuthCookie("http://dashboard.example.test")).toBe(true);
  });

  it("allows an HTTP loopback issuer only for explicitly configured local development", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "development");
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );

    expect(getKeycloakIssuer()).toBe(
      "http://localhost:8080/realms/data-platform",
    );

    vi.stubEnv("NEXT_PUBLIC_KEYCLOAK_ISSUER", "http://identity.example.test");
    expect(getKeycloakIssuer()).toBeNull();
  });
});
