// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  acquire: vi.fn(),
  finish: vi.fn(),
  read: vi.fn(),
  release: vi.fn(),
}));
vi.mock("@/lib/auth/session-store", () => ({
  acquireAuthRefreshLock: mock.acquire,
  finishAuthRefresh: mock.finish,
  readAuthSession: mock.read,
  releaseAuthRefreshLock: mock.release,
}));
vi.mock("@/lib/auth/oidc", () => ({
  getKeycloakServerIssuer: () => "https://fixture.example.test",
}));

import { refreshStoredOidcSession } from "./token-refresh";
import type { AuthSession } from "./session-store";

const sessionId = "local-fixture";
const old = {
  accessToken: "synthetic-expired",
  refreshToken: "synthetic-before",
};
const next = { accessToken: "synthetic-new", refreshToken: "synthetic-after" };
const good = () =>
  Response.json({
    access_token: next.accessToken,
    refresh_token: next.refreshToken,
  });
const exchange = vi.fn();
let value: AuthSession | null;
let locked: boolean;

beforeEach(() => {
  vi.resetAllMocks();
  value = old;
  locked = false;
  mock.read.mockImplementation(async () => value);
  mock.acquire.mockImplementation(async () => {
    if (locked) return null;
    locked = true;
    return "local-owner";
  });
  mock.release.mockImplementation(async () => {
    locked = false;
  });
  mock.finish.mockImplementation(
    async (_id, _owner, updated: AuthSession | null) => {
      if (value === null) return "missing";
      value = updated;
      return "saved";
    },
  );
  exchange.mockImplementation(async () => good());
  vi.stubGlobal("fetch", exchange);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("shared Redis-backed OIDC refresh", () => {
  it("submits exactly one exchange and returns the stored result to both waiters", async () => {
    const results = await Promise.all([
      refreshStoredOidcSession(sessionId, old),
      refreshStoredOidcSession(sessionId, old),
    ]);
    expect(results).toEqual(
      Array(2).fill({ status: "refreshed", session: next }),
    );
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(mock.finish).toHaveBeenCalledExactlyOnceWith(
      sessionId,
      "local-owner",
      next,
    );
    expect(mock.release).toHaveBeenCalledExactlyOnceWith(
      sessionId,
      "local-owner",
    );
  });
  it("does not return stale provider data after losing its write lease", async () => {
    mock.finish.mockResolvedValue("lost");
    await expect(refreshStoredOidcSession(sessionId, old)).resolves.toEqual({
      status: "unavailable",
    });
    expect(mock.release).toHaveBeenCalledOnce();
  });
  it("does not recreate a logged-out session when an exchange finishes late", async () => {
    exchange.mockImplementation(async () => {
      value = null;
      return good();
    });
    await expect(refreshStoredOidcSession(sessionId, old)).resolves.toEqual({
      status: "expired",
    });
    expect(value).toBeNull();
  });
  it("retires a session only when the provider confirms invalid_grant", async () => {
    exchange.mockResolvedValueOnce(
      Response.json({ error: "invalid_client" }, { status: 400 }),
    );
    await expect(refreshStoredOidcSession(sessionId, old)).resolves.toEqual({
      status: "unavailable",
    });
    expect(mock.finish).not.toHaveBeenCalled();
    exchange.mockResolvedValueOnce(
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    );
    await expect(refreshStoredOidcSession(sessionId, old)).resolves.toEqual({
      status: "expired",
    });
    expect(mock.finish).toHaveBeenCalledExactlyOnceWith(
      sessionId,
      "local-owner",
      null,
    );
  });
  it("preserves committed success if releasing the lease encounters an outage", async () => {
    mock.release.mockRejectedValueOnce(new Error("fixture unavailable"));
    await expect(refreshStoredOidcSession(sessionId, old)).resolves.toEqual({
      status: "refreshed",
      session: next,
    });
    expect(value).toEqual(next);
  });
  it("times out without contacting the provider when another request holds the lock", async () => {
    vi.useFakeTimers();
    locked = true;
    const result = refreshStoredOidcSession(sessionId, old);
    await vi.advanceTimersByTimeAsync(12_000);
    await expect(result).resolves.toEqual({ status: "unavailable" });
    expect(exchange).not.toHaveBeenCalled();
    expect(mock.release).not.toHaveBeenCalled();
  });
});
