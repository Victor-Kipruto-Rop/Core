import { createHash, randomBytes } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { OidcTransaction } from "./oidc";
import { getServerEnvironment } from "./server-environment";

const SESSION_TTL_SECONDS = 1800;
const TRANSACTION_TTL_SECONDS = 600;
const SESSION_KEY_PREFIX = "core:auth:session:";
const TRANSACTION_KEY_PREFIX = "core:auth:oidc:transaction:";
const REFRESH_LOCK_SECONDS = 15;
const REVOCATION_KEY_PREFIX = "core:auth:user-revocation:";
const SESSION_INDEX_KEY_PREFIX = "core:auth:user-sessions:";

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  subject?: string;
  generation?: string;
  recordId?: string;
  createdAt?: string;
  lastSeenAt?: string;
  userAgent?: string;
};

export type AuthSessionSummary = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  userAgent: string | null;
  current: boolean;
};

let client: RedisClientType | undefined;
let connecting: Promise<void> | undefined;

function redisClient(): RedisClientType {
  if (client) return client;

  const configuredUrl = process.env.REDIS_URL?.trim();
  const appEnvironment = getServerEnvironment();
  const redisUrl =
    configuredUrl ||
    (appEnvironment === "production" ? "" : "redis://localhost:6379");
  if (!redisUrl) {
    throw new Error("REDIS_URL is required for authentication sessions.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(redisUrl);
  } catch {
    throw new Error("REDIS_URL is invalid.");
  }
  if (
    !["redis:", "rediss:"].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname
  ) {
    throw new Error("REDIS_URL must use redis:// or rediss://.");
  }

  client = createClient({ url: parsedUrl.href });
  client.on("error", () => {
    console.error("Authentication Redis connection error.");
  });
  return client;
}

async function connectedClient(): Promise<RedisClientType> {
  const redis = redisClient();
  if (!redis.isOpen) {
    connecting ??= redis
      .connect()
      .then(() => undefined)
      .finally(() => {
        connecting = undefined;
      });
    await connecting;
  }
  return redis;
}

function isState(value: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(value);
}

function sessionKey(sessionId: string): string | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(sessionId)) return null;
  const digest = createHash("sha256").update(sessionId).digest("hex");
  return `${SESSION_KEY_PREFIX}${digest}`;
}

function revocationKey(subject: string): string {
  return `${REVOCATION_KEY_PREFIX}${createHash("sha256").update(subject).digest("hex")}`;
}

function sessionIndexKey(subject: string): string {
  return `${SESSION_INDEX_KEY_PREFIX}${createHash("sha256").update(subject).digest("hex")}`;
}

function isOidcTransaction(value: unknown): value is OidcTransaction {
  return (
    typeof value === "object" &&
    value !== null &&
    "state" in value &&
    typeof value.state === "string" &&
    "verifier" in value &&
    typeof value.verifier === "string" &&
    "nonce" in value &&
    typeof value.nonce === "string" &&
    "returnTo" in value &&
    typeof value.returnTo === "string"
  );
}

function isAuthSession(value: unknown): value is AuthSession {
  return (
    typeof value === "object" &&
    value !== null &&
    "accessToken" in value &&
    typeof value.accessToken === "string" &&
    value.accessToken.length > 0 &&
    "refreshToken" in value &&
    typeof value.refreshToken === "string" &&
    value.refreshToken.length > 0 &&
    (!("subject" in value) ||
      (typeof value.subject === "string" && value.subject.length > 0)) &&
    (!("generation" in value) || typeof value.generation === "string") &&
    (!("recordId" in value) ||
      (typeof value.recordId === "string" &&
        /^[A-Za-z0-9_-]{24}$/.test(value.recordId))) &&
    (!("createdAt" in value) || typeof value.createdAt === "string") &&
    (!("lastSeenAt" in value) || typeof value.lastSeenAt === "string") &&
    (!("userAgent" in value) ||
      (typeof value.userAgent === "string" && value.userAgent.length <= 256))
  );
}

export async function storeOidcTransaction(
  state: string,
  transaction: OidcTransaction,
): Promise<void> {
  if (!isState(state) || transaction.state !== state) {
    throw new Error("OIDC transaction state is invalid.");
  }
  const redis = await connectedClient();
  const result = await redis.set(
    `${TRANSACTION_KEY_PREFIX}${state}`,
    JSON.stringify(transaction),
    { EX: TRANSACTION_TTL_SECONDS, NX: true },
  );
  if (result !== "OK") {
    throw new Error("OIDC transaction state already exists.");
  }
}

export async function consumeOidcTransaction(
  state: string,
): Promise<OidcTransaction | null> {
  if (!isState(state)) return null;
  const redis = await connectedClient();
  const value = await redis.getDel(`${TRANSACTION_KEY_PREFIX}${state}`);
  if (value === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Stored OIDC transaction is invalid.");
  }
  if (!isOidcTransaction(parsed) || parsed.state !== state) {
    throw new Error("Stored OIDC transaction is invalid.");
  }
  return parsed;
}

export async function createAuthSession(
  session: AuthSession,
  userAgent?: string | null,
): Promise<string> {
  if (!isAuthSession(session)) {
    throw new Error("Authentication session data is invalid.");
  }
  const sessionId = randomBytes(32).toString("base64url");
  const recordId = randomBytes(18).toString("base64url");
  const key = sessionKey(sessionId);
  if (!key) throw new Error("Generated authentication session ID is invalid.");

  const redis = await connectedClient();
  const generation = session.subject
    ? await redis.get(revocationKey(session.subject))
    : null;
  const now = new Date().toISOString();
  const normalizedUserAgent = userAgent
    ? userAgent.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 256)
    : "";
  const stored: AuthSession = {
    ...session,
    recordId,
    createdAt: now,
    lastSeenAt: now,
    ...(normalizedUserAgent ? { userAgent: normalizedUserAgent } : {}),
    ...(generation ? { generation } : {}),
  };
  await redis.set(key, JSON.stringify(stored), {
    EX: SESSION_TTL_SECONDS,
  });
  if (session.subject) {
    const indexKey = sessionIndexKey(session.subject);
    await redis.hSet(indexKey, recordId, key);
    await redis.expire(indexKey, SESSION_TTL_SECONDS);
  }
  return sessionId;
}

export async function readAuthSession(
  sessionId: string,
): Promise<AuthSession | null> {
  const key = sessionKey(sessionId);
  if (!key) return null;
  const redis = await connectedClient();
  const value = await redis.get(key);
  if (value === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Stored authentication session is invalid.");
  }
  if (!isAuthSession(parsed)) {
    throw new Error("Stored authentication session is invalid.");
  }
  if (parsed.subject) {
    const current = await redis.get(revocationKey(parsed.subject));
    if (current && current !== parsed.generation) {
      await redis.del(key);
      return null;
    }
  }
  return parsed;
}

export async function updateAuthSession(
  sessionId: string,
  session: AuthSession,
): Promise<boolean> {
  const key = sessionKey(sessionId);
  if (!key || !isAuthSession(session)) return false;
  const redis = await connectedClient();
  const previous = await redis.get(key);
  if (previous === null) return false;
  let storedPrevious: unknown;
  try {
    storedPrevious = JSON.parse(previous);
  } catch {
    throw new Error("Stored authentication session is invalid.");
  }
  if (!isAuthSession(storedPrevious)) {
    throw new Error("Stored authentication session is invalid.");
  }
  const stored: AuthSession = {
    ...session,
    ...(storedPrevious.recordId ? { recordId: storedPrevious.recordId } : {}),
    ...(storedPrevious.createdAt
      ? { createdAt: storedPrevious.createdAt }
      : {}),
    lastSeenAt: new Date().toISOString(),
    ...(storedPrevious.userAgent
      ? { userAgent: storedPrevious.userAgent }
      : {}),
    ...(storedPrevious.generation
      ? { generation: storedPrevious.generation }
      : {}),
  };
  const result = await redis.set(key, JSON.stringify(stored), {
    EX: SESSION_TTL_SECONDS,
    XX: true,
  });
  if (result === "OK" && stored.subject && stored.recordId) {
    const indexKey = sessionIndexKey(stored.subject);
    await redis.hSet(indexKey, stored.recordId, key);
    await redis.expire(indexKey, SESSION_TTL_SECONDS);
  }
  return result === "OK";
}

export async function listAuthSessions(
  subject: string,
  currentSessionId: string,
): Promise<AuthSessionSummary[]> {
  if (!subject) throw new Error("An identity subject is required.");
  const currentKey = sessionKey(currentSessionId);
  if (!currentKey) return [];
  const redis = await connectedClient();
  const indexKey = sessionIndexKey(subject);
  const indexedSessions = await redis.hGetAll(indexKey);
  const sessions: AuthSessionSummary[] = [];

  for (const [recordId, key] of Object.entries(indexedSessions)) {
    if (
      !/^[A-Za-z0-9_-]{24}$/.test(recordId) ||
      !/^core:auth:session:[a-f0-9]{64}$/.test(key)
    ) {
      await redis.hDel(indexKey, recordId);
      continue;
    }
    const value = await redis.get(key);
    if (value === null) {
      await redis.hDel(indexKey, recordId);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error("Stored authentication session is invalid.");
    }
    if (
      !isAuthSession(parsed) ||
      parsed.subject !== subject ||
      parsed.recordId !== recordId
    ) {
      await redis.hDel(indexKey, recordId);
      continue;
    }
    const currentGeneration = await redis.get(revocationKey(subject));
    if (currentGeneration && currentGeneration !== parsed.generation) {
      await redis.del(key);
      await redis.hDel(indexKey, recordId);
      continue;
    }
    sessions.push({
      id: recordId,
      createdAt: parsed.createdAt ?? "",
      lastSeenAt: parsed.lastSeenAt ?? parsed.createdAt ?? "",
      userAgent: parsed.userAgent ?? null,
      current: key === currentKey,
    });
  }
  return sessions.sort((left, right) =>
    right.lastSeenAt.localeCompare(left.lastSeenAt),
  );
}

export async function revokeAuthSession(
  subject: string,
  recordId: string,
): Promise<boolean> {
  if (!subject || !/^[A-Za-z0-9_-]{24}$/.test(recordId)) return false;
  const redis = await connectedClient();
  const indexKey = sessionIndexKey(subject);
  const key = await redis.hGet(indexKey, recordId);
  if (!key || !/^core:auth:session:[a-f0-9]{64}$/.test(key)) return false;
  const value = await redis.get(key);
  await redis.hDel(indexKey, recordId);
  if (value === null) return false;

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Stored authentication session is invalid.");
  }
  if (
    !isAuthSession(parsed) ||
    parsed.subject !== subject ||
    parsed.recordId !== recordId
  ) {
    return false;
  }
  await redis.del(key);
  return true;
}

export async function deleteAuthSession(sessionId: string): Promise<void> {
  const key = sessionKey(sessionId);
  if (!key) return;
  const redis = await connectedClient();
  await redis.del(key);
}

export async function revokeAllAuthSessions(subject: string): Promise<void> {
  if (!subject) throw new Error("An identity subject is required.");
  const redis = await connectedClient();
  await redis.set(
    revocationKey(subject),
    randomBytes(24).toString("base64url"),
    {
      EX: SESSION_TTL_SECONDS,
    },
  );
}

export async function acquireAuthRefreshLock(
  sessionId: string,
): Promise<string | null> {
  const key = sessionKey(sessionId);
  if (!key) return null;
  const owner = randomBytes(24).toString("base64url");
  const redis = await connectedClient();
  const result = await redis.set(`${key}:refresh`, owner, {
    EX: REFRESH_LOCK_SECONDS,
    NX: true,
  });
  return result === "OK" ? owner : null;
}

export async function releaseAuthRefreshLock(
  sessionId: string,
  owner: string,
): Promise<void> {
  const key = sessionKey(sessionId);
  if (!key) return;
  const redis = await connectedClient();
  await redis.eval(
    "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    { keys: [`${key}:refresh`], arguments: [owner] },
  );
}
