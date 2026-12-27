import { getServerEnvironment } from "./server-environment";
import { createHash, randomBytes } from "node:crypto";
import { createClient, type RedisClientType } from "redis";
import type { OidcTransaction } from "./oidc";

const SESSION_TTL_SECONDS = 1800;
const TRANSACTION_TTL_SECONDS = 600;
const SESSION_KEY_PREFIX = "core:auth:session:";
const TRANSACTION_KEY_PREFIX = "core:auth:oidc:transaction:";

type SessionPrincipal = { issuer: string; subject: string };

const GENERATION_PREFIX = "core:auth:issuer-subject-generation:";
const INVENTORY_PREFIX = "core:auth:session-inventory:";
const MAX_TRACKED_SESSIONS = 100;

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  owner?: string;
  generation?: string;
  createdAt?: number;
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
    value.refreshToken.length > 0 &&
    ("owner" in value || "generation" in value
      ? "owner" in value &&
        typeof value.owner === "string" &&
        /^[a-f0-9]{64}$/.test(value.owner) &&
        "generation" in value &&
        typeof value.generation === "string" &&
        /^(?:[A-Za-z0-9_-]{32})?$/.test(value.generation)
      : true)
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
  principal?: SessionPrincipal,
): Promise<string> {
  if (!isAuthSession(session)) {
    throw new Error("Authentication session data is invalid.");
  }
  const sessionId = randomBytes(32).toString("base64url");
  const key = sessionKey(sessionId);
  if (!key) throw new Error("Generated authentication session ID is invalid.");

  const redis = await connectedClient();
  if (principal) {
    if (!principal.issuer.trim() || !principal.subject.trim()) {
      throw new Error("Verified session identity is required.");
    }
    const owner = createHash("sha256")
      .update(JSON.stringify([principal.issuer, principal.subject]))
      .digest("hex");
    await redis.eval(
      `local value = cjson.decode(ARGV[1])
       value.owner = ARGV[2]
       value.generation = redis.call('get', KEYS[2]) or ''
       if value.generation ~= '' then redis.call('expire', KEYS[2], ARGV[3] * 2) end
       local index = ARGV[4] .. value.owner .. ':' .. value.generation
       local time = redis.call('time')
       local now = tonumber(time[1]) + tonumber(time[2]) / 1000000
       redis.call('zremrangebyscore', index, '-inf', now)
       for _, key in ipairs(redis.call('zrange', index, 0, -1)) do
         if redis.call('exists', key) == 0 then redis.call('zrem', index, key) end
       end
       if redis.call('zcard', index) >= tonumber(ARGV[5]) then
         return redis.error_reply('Too many active dashboard sessions')
       end
       value.createdAt = now
       redis.call('set', KEYS[1], cjson.encode(value), 'EX', ARGV[3])
       redis.call('zadd', index, now + tonumber(ARGV[3]) + 1, KEYS[1])
       redis.call('expire', index, ARGV[3] * 2)
       return 1`,
      {
        keys: [key, GENERATION_PREFIX + owner],
        arguments: [
          JSON.stringify({
            accessToken: session.accessToken,
            refreshToken: session.refreshToken,
          }),
          owner,
          String(SESSION_TTL_SECONDS),
          INVENTORY_PREFIX,
          String(MAX_TRACKED_SESSIONS),
        ],
      },
    );
  } else {
    // Legacy sessions cannot opt themselves into account-wide management.
    await redis.set(
      key,
      JSON.stringify({
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      }),
      {
        EX: SESSION_TTL_SECONDS,
      },
    );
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
  if (
    parsed.owner &&
    parsed.generation !==
      ((await redis.get(GENERATION_PREFIX + parsed.owner)) ?? "")
  ) {
    return null;
  }
  return parsed;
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
     local stored = redis.call('get', KEYS[2])
     if not stored then return 0 end
     local current = cjson.decode(stored)
     if current.owner and current.generation ~= (redis.call('get', ARGV[5] .. current.owner) or '') then return 0 end
     if ARGV[2] == 'delete' then
       redis.call('del', KEYS[2])
     else
       local replacement = cjson.decode(ARGV[3])
       replacement.owner = current.owner
       replacement.generation = current.generation
       replacement.createdAt = current.createdAt
       if current.owner and current.generation ~= '' then
         redis.call('expire', ARGV[5] .. current.owner, ARGV[4] * 2)
       end
       redis.call('set', KEYS[2], cjson.encode(replacement), 'EX', ARGV[4], 'XX')
       if current.owner and current.createdAt then
         local index = ARGV[6] .. current.owner .. ':' .. current.generation
         local time = redis.call('time')
       local now = tonumber(time[1]) + tonumber(time[2]) / 1000000
         redis.call('zadd', index, now + tonumber(ARGV[4]) + 1, KEYS[2])
         redis.call('expire', index, ARGV[4] * 2)
       end
     end
     return 1`,
    {
      keys: [`${key}:refresh`, key],
      arguments: [
        owner,
        updated ? "save" : "delete",
        updated ? JSON.stringify(updated) : "",
        String(SESSION_TTL_SECONDS),
        GENERATION_PREFIX,
        INVENTORY_PREFIX,
      ],
    },
  );
  if (result === 1) return "saved";
  return result === 0 ? "missing" : "lost";
}

/** Invalidate only sessions for the verified issuer and subject of the caller. */
export async function revokeAllAuthSessions(
  sessionId: string,
): Promise<"revoked" | "missing" | "legacy"> {
  const key = sessionKey(sessionId);
  if (!key) return "missing";
  const redis = await connectedClient();
  const result = await redis.eval(
    `local raw = redis.call('get', KEYS[1])
     if not raw then return 0 end
     local current = cjson.decode(raw)
     if not current.owner or not current.generation then return -1 end
     if not string.match(current.owner, '^[a-f0-9]+$') or string.len(current.owner) ~= 64 then return 0 end
     local generationKey = ARGV[1] .. current.owner
     if current.generation ~= (redis.call('get', generationKey) or '') then return 0 end
     redis.call('set', generationKey, ARGV[2], 'EX', ARGV[3])
     redis.call('del', KEYS[1])
     return 1`,
    {
      keys: [key],
      arguments: [
        GENERATION_PREFIX,
        randomBytes(24).toString("base64url"),
        String(SESSION_TTL_SECONDS * 2),
      ],
    },
  );
  if (result === 1) return "revoked";
  return result === -1 ? "legacy" : "missing";
}

export type SessionSummary = {
  id: string;
  current: boolean;
  createdAt: number;
  expiresAt: number;
};

// Execute owner and generation checks inside the same Redis operation as the
// inventory read or revocation. No browser-supplied subject or issuer is used.
const INVENTORY_AUTH = `
  local raw = redis.call('get', KEYS[1])
  if not raw then return cjson.encode({status='missing'}) end
  local current = cjson.decode(raw)
  if not current.owner or not current.generation then return cjson.encode({status='legacy'}) end
  if string.len(current.owner) ~= 64 or not string.match(current.owner, '^[a-f0-9]+$') then
    return cjson.encode({status='missing'})
  end
  if current.generation ~= (redis.call('get', ARGV[1] .. current.owner) or '') then
    return cjson.encode({status='missing'})
  end
  if not current.createdAt then return cjson.encode({status='legacy'}) end
  local index = ARGV[2] .. current.owner .. ':' .. current.generation
  local time = redis.call('time')
       local now = tonumber(time[1]) + tonumber(time[2]) / 1000000
  redis.call('zremrangebyscore', index, '-inf', now)
`;

type InventoryResult =
  | { status: "ok"; sessions: SessionSummary[] }
  | { status: "legacy" | "missing" };
export async function listAuthSessions(
  sessionId: string,
): Promise<InventoryResult> {
  const key = sessionKey(sessionId);
  if (!key) return { status: "missing" };
  const redis = await connectedClient();
  const result = await redis.eval(
    INVENTORY_AUTH +
      `
    local sessions = {}
    for _, candidate in ipairs(redis.call('zrange', index, 0, -1)) do
      local value = redis.call('get', candidate)
      local ttl = redis.call('pttl', candidate) / 1000
      if value and ttl > 0 then
        local session = cjson.decode(value)
        if session.owner == current.owner and session.generation == current.generation and session.createdAt then
          table.insert(sessions, {id=string.sub(candidate, string.len(ARGV[3])+1), current=candidate==KEYS[1],
            createdAt=session.createdAt, expiresAt=now+ttl})
        else redis.call('zrem', index, candidate) end
      else redis.call('zrem', index, candidate) end
    end
    return cjson.encode({status='ok', sessions=sessions})
  `,
    {
      keys: [key],
      arguments: [GENERATION_PREFIX, INVENTORY_PREFIX, SESSION_KEY_PREFIX],
    },
  );
  const parsed = JSON.parse(String(result)) as InventoryResult;
  if (parsed.status === "ok" && !Array.isArray(parsed.sessions))
    parsed.sessions = [];
  return parsed;
}

export async function revokeOtherAuthSession(
  sessionId: string,
  targetId: string,
): Promise<"revoked" | "missing" | "legacy" | "not_found" | "current"> {
  const key = sessionKey(sessionId);
  if (!key) return "missing";
  if (!/^[a-f0-9]{64}$/.test(targetId)) return "not_found";
  const target = SESSION_KEY_PREFIX + targetId;
  const redis = await connectedClient();
  const result = await redis.eval(
    INVENTORY_AUTH +
      `
    if KEYS[1] == KEYS[2] then return cjson.encode({status='current'}) end
    if not redis.call('zscore', index, KEYS[2]) then return cjson.encode({status='not_found'}) end
    local rawTarget = redis.call('get', KEYS[2])
    if not rawTarget then
      redis.call('zrem', index, KEYS[2])
      return cjson.encode({status='not_found'})
    end
    local target = cjson.decode(rawTarget)
    if target.owner ~= current.owner or target.generation ~= current.generation or not target.createdAt then
      return cjson.encode({status='not_found'})
    end
    redis.call('del', KEYS[2])
    redis.call('zrem', index, KEYS[2])
    return cjson.encode({status='revoked'})
  `,
    { keys: [key, target], arguments: [GENERATION_PREFIX, INVENTORY_PREFIX] },
  );
  return (
    JSON.parse(String(result)) as {
      status: "revoked" | "missing" | "legacy" | "not_found" | "current";
    }
  ).status;
}
