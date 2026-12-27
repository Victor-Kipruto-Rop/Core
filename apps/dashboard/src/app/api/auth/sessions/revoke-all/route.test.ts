// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const revoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/session-store", () => ({ revokeAllAuthSessions: revoke }));
import { POST } from "./route";

function request(
  origin = "https://core.example.test",
  cookie = "fixture-session",
) {
  return new NextRequest(
    "https://core.example.test/api/auth/sessions/revoke-all",
    {
      method: "POST",
      headers: { origin, cookie: "dp_session=" + cookie },
      body: JSON.stringify({ subject: "not-trusted", issuer: "not-trusted" }),
    },
  );
}

describe("account-scoped Core dashboard revocation", () => {
  beforeEach(() => revoke.mockReset());
  it("does not take ownership from the request body or expose it in the response", async () => {
    revoke.mockResolvedValue("revoked");
    const response = await POST(request());
    expect(revoke).toHaveBeenCalledExactlyOnceWith("fixture-session");
    expect(await response.json()).toEqual({
      revoked: true,
      scope: "core_dashboard",
    });
    expect(response.cookies.get("dp_session")?.value).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("rejects cross-site requests before accessing the store", async () => {
    expect((await POST(request("https://different.example.test"))).status).toBe(
      403,
    );
    expect(revoke).not.toHaveBeenCalled();
  });
  it("requires a new sign-in for legacy sessions without verified ownership", async () => {
    revoke.mockResolvedValue("legacy");
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "SIGN_IN_AGAIN_REQUIRED" });
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("does not claim success for an expired session", async () => {
    revoke.mockResolvedValue("missing");
    expect((await POST(request())).status).toBe(401);
  });
});
