import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => {
  const state = { values: new Map<string, string>() };
  const hashes = new Map<string, Map<string, string>>();
  const client = {
    isOpen: false,
    connect: vi.fn(async () => {
      client.isOpen = true;
    }),
    on: vi.fn(),
    set: vi.fn(
      async (
        key: string,
        value: string,
        options?: { EX?: number; NX?: boolean; XX?: boolean },
      ) => {
        if (options?.NX && state.values.has(key)) return null;
        if (options?.XX && !state.values.has(key)) return null;
        state.values.set(key, value);
        return "OK";
      },
    ),
    getDel: vi.fn(async (key: string) => {
      const value = state.values.get(key) ?? null;
      state.values.delete(key);
      return value;
    }),
    get: vi.fn(async (key: string) => state.values.get(key) ?? null),
    del: vi.fn(async (key: string) => Number(state.values.delete(key))),
    hSet: vi.fn(async (key: string, field: string, value: string) => {
      const hash = hashes.get(key) ?? new Map<string, string>();
      const isNew = !hash.has(field);
      hash.set(field, value);
      hashes.set(key, hash);
      return Number(isNew);
    }),
    hGet: vi.fn(
      async (key: string, field: string) => hashes.get(key)?.get(field) ?? null,
    ),
    hGetAll: vi.fn(async (key: string) =>
      Object.fromEntries(hashes.get(key) ?? []),
    ),
    hDel: vi.fn(async (key: string, field: string) =>
      Number(hashes.get(key)?.delete(field) ?? false),
    ),
    expire: vi.fn(async () => true),
    eval: vi.fn(
      async (
        _script: string,
        options: { keys: string[]; arguments: string[] },
      ) => {
        const key = options.keys[0];
        if (state.values.get(key) !== options.arguments[0]) return 0;
        return Number(state.values.delete(key));
      },
    ),
  };
  return { client, state, hashes };
});

vi.mock("redis", () => ({
  createClient: vi.fn(() => redisMock.client),
}));

import {
  createAuthSession,
  deleteAuthSession,
  readAuthSession,
  storeOidcTransaction,
  consumeOidcTransaction,
  updateAuthSession,
  acquireAuthRefreshLock,
  releaseAuthRefreshLock,
  revokeAllAuthSessions,
  listAuthSessions,
  revokeAuthSession,
} from "./session-store";

beforeEach(() => {
  redisMock.state.values.clear();
  redisMock.hashes.clear();
  redisMock.client.isOpen = false;
  vi.clearAllMocks();
});

describe("Redis authentication session store", () => {
  it("stores OIDC transactions with a short TTL and consumes them once", async () => {
    const transaction = {
      state: "S".repeat(32),
      verifier: "V".repeat(43),
      nonce: "N".repeat(43),
      returnTo: "/w/analytics",
    };

    await storeOidcTransaction(transaction.state, transaction);
    const consumed = await consumeOidcTransaction(transaction.state);

    expect(redisMock.client.set).toHaveBeenCalledWith(
      `core:auth:oidc:transaction:${transaction.state}`,
      JSON.stringify(transaction),
      { EX: 600, NX: true },
    );
    expect(consumed).toEqual(transaction);
    await expect(consumeOidcTransaction(transaction.state)).resolves.toBeNull();
  });

  it("stores tokens under a hashed opaque session key with a bounded lifetime", async () => {
    const session = {
      accessToken: "access-token",
      refreshToken: "refresh-token",
    };

    const sessionId = await createAuthSession(session);
    const sessionKey = `core:auth:session:${createHash("sha256")
      .update(sessionId)
      .digest("hex")}`;

    expect(sessionId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(redisMock.client.set).toHaveBeenCalledWith(
      sessionKey,
      expect.stringContaining('"accessToken":"access-token"'),
      { EX: 1800 },
    );
    const stored = await readAuthSession(sessionId);
    expect(stored).toMatchObject(session);
    expect(stored?.recordId).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(stored?.createdAt).toBeTruthy();
    await expect(updateAuthSession(sessionId, session)).resolves.toBe(true);

    await deleteAuthSession(sessionId);
    await expect(readAuthSession(sessionId)).resolves.toBeNull();
  });

  it("does not query Redis for malformed opaque session IDs", async () => {
    await expect(readAuthSession("not-a-session")).resolves.toBeNull();

    expect(redisMock.client.get).not.toHaveBeenCalled();
  });

  it("lets only the lock owner release a session refresh lock", async () => {
    const sessionId = await createAuthSession({
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });
    const owner = await acquireAuthRefreshLock(sessionId);
    expect(owner).toMatch(/^[A-Za-z0-9_-]+$/);
    if (!owner) throw new Error("Expected refresh lock ownership");
    await expect(acquireAuthRefreshLock(sessionId)).resolves.toBeNull();
    await releaseAuthRefreshLock(sessionId, "other-owner");
    await expect(acquireAuthRefreshLock(sessionId)).resolves.toBeNull();
    await releaseAuthRefreshLock(sessionId, owner);
    await expect(acquireAuthRefreshLock(sessionId)).resolves.not.toBeNull();
  });

  it("revokes all prior sessions for an identity without exposing its subject in Redis keys", async () => {
    const session = {
      accessToken: "access-token",
      refreshToken: "refresh-token",
      subject: "keycloak-user-1",
    };
    const first = await createAuthSession(session);
    const second = await createAuthSession(session);
    await revokeAllAuthSessions(session.subject);

    await expect(readAuthSession(first)).resolves.toBeNull();
    await expect(readAuthSession(second)).resolves.toBeNull();
    expect(
      [...redisMock.state.values.keys()].some((key) =>
        key.includes(session.subject),
      ),
    ).toBe(false);
    const newSession = await createAuthSession(session);
    await expect(readAuthSession(newSession)).resolves.toMatchObject(session);
  });

  it("lists session metadata and selectively revokes only the chosen session", async () => {
    const subject = "keycloak-user-1";
    const first = await createAuthSession(
      { accessToken: "first-access", refreshToken: "first-refresh", subject },
      "Browser One",
    );
    const second = await createAuthSession(
      { accessToken: "second-access", refreshToken: "second-refresh", subject },
      "Browser Two",
    );
    const firstSession = await readAuthSession(first);
    const secondSession = await readAuthSession(second);

    expect(firstSession?.recordId).toBeTruthy();
    expect(secondSession?.recordId).toBeTruthy();
    const sessions = await listAuthSessions(subject, first);
    expect(sessions).toHaveLength(2);
    expect(sessions.find((session) => session.current)?.id).toBe(
      firstSession?.recordId,
    );
    expect(
      sessions.find((session) => session.id === secondSession?.recordId)
        ?.userAgent,
    ).toBe("Browser Two");

    if (!secondSession?.recordId) {
      throw new Error("Expected session record identifier");
    }
    await expect(
      revokeAuthSession("another-identity", secondSession.recordId),
    ).resolves.toBe(false);
    await expect(
      revokeAuthSession(subject, secondSession.recordId),
    ).resolves.toBe(true);
    await expect(readAuthSession(second)).resolves.toBeNull();
    await expect(readAuthSession(first)).resolves.toMatchObject({
      accessToken: "first-access",
    });
  });
});
