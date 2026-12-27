// @vitest-environment node

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  readAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";
import { GET } from "./route";

const sessionStoreMocks = vi.hoisted(() => ({
  consumeOidcTransaction: vi.fn(),
  createAuthSession: vi.fn(),
  storeOidcTransaction: vi.fn(),
}));

vi.mock("@/lib/auth/session-store", () => sessionStoreMocks);

const clientId = "data-platform-dashboard";
const state = "S".repeat(32);
const verifier = "V".repeat(43);
const nonce = "N".repeat(43);
let returnToForCallback = "/w/acme";

beforeEach(() => {
  returnToForCallback = "/w/acme";
  sessionStoreMocks.consumeOidcTransaction.mockImplementation(
    async (receivedState: string) =>
      receivedState === state
        ? { state, verifier, nonce, returnTo: returnToForCallback }
        : null,
  );
  sessionStoreMocks.createAuthSession.mockResolvedValue("S".repeat(43));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("rejects callbacks without a configured production origin before consuming state", async () => {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);
  vi.stubEnv(
    "NEXT_PUBLIC_KEYCLOAK_ISSUER",
    "https://identity.example.test/realms/core",
  );
  const response = await GET(
    new NextRequest(
      "https://foreign.example.test/api/auth/callback?state=" +
        state +
        "&code=fixture",
    ),
  );
  expect(response.status).toBe(503);
  expect(response.headers.get("location")).toBeNull();
  expect(sessionStoreMocks.consumeOidcTransaction).not.toHaveBeenCalled();
});

async function mockKeycloak(
  idTokenNonce: string,
  tokenStatus = 200,
  tokenError?: string,
  emailVerified?: boolean,
  provisionStatus = 200,
) {
  const issuer = `https://identity.example.test/realms/${randomUUID()}`;
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const idToken = await new SignJWT({
    nonce: idTokenNonce,
    ...(emailVerified === undefined ? {} : { email_verified: emailVerified }),
  })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(issuer)
    .setAudience(clientId)
    .setSubject("test-user")
    .setIssuedAt()
    .setExpirationTime("2m")
    .sign(privateKey);
  const publicJwk = {
    ...(await exportJWK(publicKey)),
    alg: "RS256",
    kid: "test-key",
    use: "sig",
  };
  const tokenRequestBodies: URLSearchParams[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/provision")) {
        return new Response(
          JSON.stringify({
            data: { user: { id: "user-1" }, workspaces: [] },
            meta: {},
          }),
          {
            status: provisionStatus,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (url.endsWith("/protocol/openid-connect/token")) {
        if (init?.body instanceof URLSearchParams) {
          tokenRequestBodies.push(init.body);
        }
        return new Response(
          JSON.stringify(
            tokenStatus === 200
              ? {
                  access_token: "test-access-token",
                  refresh_token: "test-refresh-token",
                  id_token: idToken,
                }
              : { error: tokenError ?? "temporarily_unavailable" },
          ),
          {
            status: tokenStatus,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (url.endsWith("/protocol/openid-connect/certs")) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    },
  );
  vi.stubEnv("NEXT_PUBLIC_KEYCLOAK_ISSUER", issuer);
  vi.stubEnv("API_BASE_URL", "http://api.example.test");
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, issuer, tokenRequestBodies };
}

function callbackRequest(returnTo = "/w/acme") {
  returnToForCallback = returnTo;
  return new NextRequest(
    `https://dashboard.example.test/api/auth/callback?code=auth-code&state=${state}`,
  );
}

describe("OIDC callback", () => {
  it("accepts a signed ID token with the expected claims and clears flow cookies", async () => {
    const { fetchMock, issuer } = await mockKeycloak(nonce);

    const response = await GET(callbackRequest());

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toMatch(
      /^https:\/\/dashboard\.example\.test\/w\/acme\?authNotification=[0-9a-f-]{36}$/i,
    );
    const sessionCookie = response.cookies.get(OIDC_COOKIE_NAMES.session);
    expect(sessionCookie?.value).toBe("S".repeat(43));
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.secure).toBe(true);
    expect(sessionCookie?.sameSite).toBe("lax");
    expect(response.cookies.get("dp_access")?.value).not.toBe(
      "test-access-token",
    );
    expect(response.cookies.get("dp_refresh")?.value).not.toBe(
      "test-refresh-token",
    );
    expect(
      response.cookies
        .getAll()
        .some(
          (cookie) =>
            cookie.value === "test-access-token" ||
            cookie.value === "test-refresh-token",
        ),
    ).toBe(false);
    expect(sessionStoreMocks.createAuthSession).toHaveBeenCalledWith(
      {
        accessToken: "test-access-token",
        refreshToken: "test-refresh-token",
      },
      { issuer, subject: "test-user" },
    );
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith("/api/v1/auth/provision") &&
          new Headers(init?.headers).get("authorization") ===
            "Bearer test-access-token",
      ),
    ).toBe(true);
    const provisionRequestOrder =
      fetchMock.mock.invocationCallOrder[
        fetchMock.mock.calls.findIndex(([url]) =>
          String(url).endsWith("/api/v1/auth/provision"),
        )
      ];
    const sessionCreationOrder =
      sessionStoreMocks.createAuthSession.mock.invocationCallOrder[0];
    expect(provisionRequestOrder).toBeLessThan(sessionCreationOrder);
    expect(sessionStoreMocks.consumeOidcTransaction).toHaveBeenCalledWith(
      state,
    );
  });

  it("rejects a signed ID token with a mismatched nonce", async () => {
    await mockKeycloak("wrong-nonce");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=invalid_transaction&returnTo=%2Fw%2Facme",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)).toBeUndefined();
  });

  it("stops an unverified identity before creating a dashboard session", async () => {
    await mockKeycloak(nonce, 200, undefined, false);

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=email_verification_required&returnTo=%2Fw%2Facme",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)).toBeUndefined();
    expect(sessionStoreMocks.createAuthSession).not.toHaveBeenCalled();
  });

  it("does not exchange an authorization code when state is invalid", async () => {
    const { fetchMock } = await mockKeycloak(nonce);
    const url = new URL(callbackRequest().url);
    url.searchParams.set("state", "attacker-state");

    const response = await GET(new NextRequest(url));

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=invalid_transaction",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when Redis cannot consume the OIDC transaction", async () => {
    const { fetchMock } = await mockKeycloak(nonce);
    sessionStoreMocks.consumeOidcTransaction.mockRejectedValue(
      new Error("Redis unavailable"),
    );

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=service_unavailable",
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStoreMocks.createAuthSession).not.toHaveBeenCalled();
  });

  it("maps provider cancellation to a safe recovery page", async () => {
    await mockKeycloak(nonce);
    const request = callbackRequest();
    const url = new URL(request.url);
    url.searchParams.delete("code");
    url.searchParams.set("error", "access_denied");

    const response = await GET(
      new NextRequest(url, { headers: request.headers }),
    );

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=provider_cancelled&returnTo=%2Fw%2Facme",
    );
  });

  it("maps provider outages to a safe recovery page", async () => {
    await mockKeycloak(nonce);
    const request = callbackRequest();
    const url = new URL(request.url);
    url.searchParams.delete("code");
    url.searchParams.set("error", "temporarily_unavailable");

    const response = await GET(
      new NextRequest(url, { headers: request.headers }),
    );

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=provider_unavailable&returnTo=%2Fw%2Facme",
    );
  });

  it("does not establish a session when FastAPI rejects account provisioning", async () => {
    await mockKeycloak(nonce, 200, undefined, undefined, 409);

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=account_conflict&returnTo=%2Fw%2Facme",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)).toBeUndefined();
    expect(sessionStoreMocks.createAuthSession).not.toHaveBeenCalled();
  });

  it("routes a restricted account to the support recovery message", async () => {
    await mockKeycloak(nonce, 200, undefined, undefined, 403);

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=account_disabled&returnTo=%2Fw%2Facme",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.session)).toBeUndefined();
    expect(sessionStoreMocks.createAuthSession).not.toHaveBeenCalled();
  });

  it("falls back to the dashboard origin for an unsafe return path", async () => {
    await mockKeycloak(nonce);

    const response = await GET(callbackRequest("//attacker.example"));

    expect(response.headers.get("location")).toMatch(
      /^https:\/\/dashboard\.example\.test\/\?authNotification=[0-9a-f-]{36}$/i,
    );
  });

  it("maps expired authorization codes to a fresh sign-in recovery page", async () => {
    const { tokenRequestBodies } = await mockKeycloak(
      nonce,
      400,
      "invalid_grant",
    );

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=expired_session&returnTo=%2Fw%2Facme",
    );
    expect(tokenRequestBodies[0]?.get("code_verifier")).toBe(verifier);
  });

  it("does not describe Keycloak configuration failures as expired sessions", async () => {
    await mockKeycloak(nonce, 400, "invalid_client");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=configuration_error&returnTo=%2Fw%2Facme",
    );
  }, 10_000);

  it("maps provider outages to the authentication-unavailable recovery page", async () => {
    await mockKeycloak(nonce, 503);

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=service_unavailable&returnTo=%2Fw%2Facme",
    );
  });

  it("sets a one-time login success flash after completing the OIDC callback", async () => {
    await mockKeycloak(nonce);

    const response = await GET(callbackRequest());
    const flashCookie = response.cookies
      .getAll()
      .find((cookie) =>
        cookie.name.startsWith(AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX),
      );
    const flash = flashCookie?.value;
    const notification = readAuthNotificationFlash(flash, "test-access-token");

    expect(response.headers.get("location")).toBe(
      `https://dashboard.example.test/w/acme?authNotification=${notification?.eventId}`,
    );
    expect(flash).toBeDefined();
    expect(notification).toMatchObject({
      eventCode: "AUTH_LOGIN_COMPLETED",
    });
    expect(flashCookie?.httpOnly).toBe(true);
  });
});
