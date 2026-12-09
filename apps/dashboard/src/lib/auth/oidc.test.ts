import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createOidcAuthorizationRedirect,
  getKeycloakIssuer,
  getPublicAppOrigin,
  oidcTransactionCookieName,
} from "./oidc";

describe("OIDC authorization redirects", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses PKCE and keeps the return path on the dashboard origin", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform/",
    );
    const request = new NextRequest(
      "http://localhost:3001/api/auth/register?returnTo=%2F%2Fevil.example",
    );
    const response = createOidcAuthorizationRedirect(request, "registrations");
    const location = new URL(response.headers.get("location") ?? "");
    const state = location.searchParams.get("state");
    const cookieName = state ? oidcTransactionCookieName(state) : null;
    const cookie = cookieName ? response.cookies.get(cookieName) : undefined;
    const transaction = cookie ? JSON.parse(cookie.value) : null;

    expect(location.pathname).toBe(
      "/realms/data-platform/protocol/openid-connect/registrations",
    );
    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3001/api/auth/callback",
    );
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(cookieName).toBeTruthy();
    expect(response.cookies.getAll().map(({ name }) => name)).toEqual([
      cookieName,
    ]);
    expect(transaction).toMatchObject({
      state,
      nonce: location.searchParams.get("nonce"),
      returnTo: "/",
    });
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.path).toBe("/api/auth/callback");
    const verifier = transaction?.verifier;
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(
      location.searchParams.get("code_challenge"),
    );
  });

  it("can request interactive login when changing the authenticated account", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const request = new NextRequest(
      "http://localhost:3001/api/auth/login?prompt=login&returnTo=%2F",
    );

    const response = createOidcAuthorizationRedirect(request, "auth");
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.searchParams.get("prompt")).toBe("login");
  });

  it("uses the configured public origin for OIDC callbacks", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
    const request = new NextRequest(
      "http://dashboard-container:3000/api/auth/login",
    );

    const response = createOidcAuthorizationRedirect(request, "auth");
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.searchParams.get("redirect_uri")).toBe(
      "http://localhost:3000/api/auth/callback",
    );
    expect(getPublicAppOrigin(request)).toBe("http://localhost:3000");
  });

  it("isolates pending authentication transactions across tabs", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "http://localhost:8080/realms/data-platform",
    );
    const first = createOidcAuthorizationRedirect(
      new NextRequest("http://localhost:3001/api/auth/login?returnTo=%2Ffirst"),
      "auth",
    );
    const second = createOidcAuthorizationRedirect(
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
    expect(first.cookies.getAll().map(({ name }) => name)).toEqual([
      `dp_oidc_tx_${firstState}`,
    ]);
    expect(second.cookies.getAll().map(({ name }) => name)).toEqual([
      `dp_oidc_tx_${secondState}`,
    ]);
    expect(firstState).not.toBe(secondState);
  });

  it("uses secure transaction cookies in production", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_KEYCLOAK_ISSUER",
      "https://identity.example.test/realms/data-platform",
    );
    vi.stubEnv("NODE_ENV", "production");
    const response = createOidcAuthorizationRedirect(
      new NextRequest("https://dashboard.example.test/api/auth/login"),
      "auth",
    );
    const state = new URL(
      response.headers.get("location") ?? "",
    ).searchParams.get("state");
    const cookieName = state ? oidcTransactionCookieName(state) : null;

    expect(cookieName).toBeTruthy();
    expect(cookieName ? response.cookies.get(cookieName)?.secure : false).toBe(
      true,
    );
  });

  it("allows an HTTP loopback issuer only for explicitly configured local development", () => {
    vi.stubEnv("NODE_ENV", "production");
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
