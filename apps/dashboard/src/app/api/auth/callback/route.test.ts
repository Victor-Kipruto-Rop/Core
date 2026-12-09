// @vitest-environment node

import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { oidcTransactionCookieName, OIDC_COOKIE_NAMES } from "@/lib/auth/oidc";
import {
  AUTH_NOTIFICATION_FLASH_COOKIE_PREFIX,
  readAuthNotificationFlash,
} from "@/lib/notifications/auth-flash";
import { GET } from "./route";

const clientId = "data-platform-dashboard";
const state = "S".repeat(32);
const verifier = "V".repeat(43);
const nonce = "N".repeat(43);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function mockKeycloak(
  idTokenNonce: string,
  tokenStatus = 200,
  tokenError?: string,
) {
  const issuer = `https://identity.example.test/realms/${randomUUID()}`;
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const idToken = await new SignJWT({ nonce: idTokenNonce })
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
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, issuer, tokenRequestBodies };
}

function callbackRequest(returnTo = "/w/acme") {
  const cookieName = oidcTransactionCookieName(state);
  if (!cookieName) throw new Error("Test OIDC state is invalid");

  return new NextRequest(
    `https://dashboard.example.test/api/auth/callback?code=auth-code&state=${state}`,
    {
      headers: {
        cookie: `${cookieName}=${encodeURIComponent(
          JSON.stringify({
            state,
            verifier,
            nonce,
            returnTo,
          }),
        )}`,
      },
    },
  );
}

describe("OIDC callback", () => {
  it("accepts a signed ID token with the expected claims and clears flow cookies", async () => {
    await mockKeycloak(nonce);

    const response = await GET(callbackRequest());

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toMatch(
      /^https:\/\/dashboard\.example\.test\/w\/acme\?authNotification=[0-9a-f-]{36}$/i,
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.accessToken)?.value).toBe(
      "test-access-token",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.refreshToken)?.value).toBe(
      "test-refresh-token",
    );
    const cookieName = oidcTransactionCookieName(state);
    expect(
      cookieName ? (response.cookies.get(cookieName)?.value ?? "") : "invalid",
    ).toBe("");
  });

  it("rejects a signed ID token with a mismatched nonce", async () => {
    await mockKeycloak("wrong-nonce");

    const response = await GET(callbackRequest());

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=invalid_transaction&returnTo=%2Fw%2Facme",
    );
    expect(response.cookies.get(OIDC_COOKIE_NAMES.accessToken)).toBeUndefined();
  });

  it("does not exchange an authorization code when state is invalid", async () => {
    const { fetchMock } = await mockKeycloak(nonce);
    const request = callbackRequest().clone();
    const url = new URL(request.url);
    url.searchParams.set("state", "attacker-state");

    const response = await GET(
      new NextRequest(url, { headers: request.headers }),
    );

    expect(response.headers.get("location")).toBe(
      "https://dashboard.example.test/auth/error?reason=invalid_transaction",
    );
    expect(fetchMock).not.toHaveBeenCalled();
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
  });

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
