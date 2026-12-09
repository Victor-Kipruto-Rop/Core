import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redisMock = vi.hoisted(() => {
  const state = { values: new Map<string, string>() };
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
  };
  return { client, state };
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
} from "./session-store";

beforeEach(() => {
  redisMock.state.values.clear();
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
      JSON.stringify(session),
      { EX: 1800 },
    );
    await expect(readAuthSession(sessionId)).resolves.toEqual(session);
    await expect(updateAuthSession(sessionId, session)).resolves.toBe(true);

    await deleteAuthSession(sessionId);
    await expect(readAuthSession(sessionId)).resolves.toBeNull();
  });

  it("does not query Redis for malformed opaque session IDs", async () => {
    await expect(readAuthSession("not-a-session")).resolves.toBeNull();

    expect(redisMock.client.get).not.toHaveBeenCalled();
  });
});
