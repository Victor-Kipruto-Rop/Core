import { getServerEnvironment } from "./server-environment";
import { createHash, randomBytes } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { OidcTransaction } from "./oidc";

const SESSION_TTL_SECONDS = 1800;
const TRANSACTION_TTL_SECONDS = 600;
const SESSION_KEY_PREFIX = "core:auth:session:";
const TRANSACTION_KEY_PREFIX = "core:auth:oidc:transaction:";

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
};

let client: RedisClientType | undefined;
let connecting: Promise<void> | undefined;

function redisClient(): RedisClientType {
  if (client) return client;

  const configuredUrl = process.env.REDIS_URL?.trim();
  const appEnvironment = getServerEnvironment();
  const redisUrl =
    configuredUrl ||
    (appEnvironment === "development" || appEnvironment === "testing"
      ? "redis://localhost:6379"
      : "");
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
    value.refreshToken.length > 0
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

export async function createAuthSession(session: AuthSession): Promise<string> {
  if (!isAuthSession(session)) {
    throw new Error("Authentication session data is invalid.");
  }
  const sessionId = randomBytes(32).toString("base64url");
  const key = sessionKey(sessionId);
  if (!key) throw new Error("Generated authentication session ID is invalid.");

  const redis = await connectedClient();
  await redis.set(key, JSON.stringify(session), {
    EX: SESSION_TTL_SECONDS,
  });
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
  return parsed;
}

export async function updateAuthSession(
  sessionId: string,
  session: AuthSession,
): Promise<boolean> {
  const key = sessionKey(sessionId);
  if (!key || !isAuthSession(session)) return false;
  const redis = await connectedClient();
  const result = await redis.set(key, JSON.stringify(session), {
    EX: SESSION_TTL_SECONDS,
    XX: true,
  });
  return result === "OK";
}

export async function deleteAuthSession(sessionId: string): Promise<void> {
  const key = sessionKey(sessionId);
  if (!key) return;
  const redis = await connectedClient();
  await redis.del(key);
}

const REFRESH_LOCK_SECONDS = 25;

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

/** Commit only while this request still owns the lease, without reviving a logged-out session. */
export async function finishAuthRefresh(
  sessionId: string,
  owner: string,
  updated: AuthSession | null,
): Promise<"saved" | "missing" | "lost"> {
  const key = sessionKey(sessionId);
  if (!key || (updated !== null && !isAuthSession(updated))) return "missing";
  const redis = await connectedClient();
  const result = await redis.eval(
    `if redis.call('get', KEYS[1]) ~= ARGV[1] then return -1 end
     if redis.call('exists', KEYS[2]) == 0 then return 0 end
     if ARGV[2] == 'delete' then
       redis.call('del', KEYS[2])
     else
       redis.call('set', KEYS[2], ARGV[3], 'EX', ARGV[4], 'XX')
     end
     return 1`,
    {
      keys: [`${key}:refresh`, key],
      arguments: [
        owner,
        updated ? "save" : "delete",
        updated ? JSON.stringify(updated) : "",
        String(SESSION_TTL_SECONDS),
      ],
    },
  );
  if (result === 1) return "saved";
  return result === 0 ? "missing" : "lost";
}
