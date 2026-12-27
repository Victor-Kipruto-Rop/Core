// An explicit synthetic/private staging contract. No public host or real user.
import { createHmac } from "node:crypto";

export function privateOrigin(value) {
  if (
    typeof value !== "string" ||
    !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+test$/.test(
      value,
    ) ||
    value.length > 261 ||
    new URL(value).origin !== value
  ) {
    throw new Error("Expected canonical HTTPS .test origin");
  }
  return value;
}

export function decodeTotpSecret(value) {
  if (
    typeof value !== "string" ||
    value.trim() !== value ||
    !/^[A-Z2-7]{16,128}$/.test(value)
  ) {
    throw new Error("Expected synthetic Base32 TOTP secret");
  }
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const letter of value) {
    bits += alphabet.indexOf(letter).toString(2).padStart(5, "0");
  }
  return Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
  );
}

export function totp(secret, now = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const digest = createHmac("sha1", decodeTotpSecret(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 15;
  return String(
    (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000,
  ).padStart(6, "0");
}

export function stagingAuthConfig(env) {
  if (env.CORE_STAGE_AUTH_ACCEPTANCE !== "1") {
    throw new Error("Explicit synthetic staging opt-in required");
  }
  const dashboard = privateOrigin(env.CORE_STAGE_DASHBOARD);
  const identity = privateOrigin(env.CORE_STAGE_IDENTITY);
  const api = privateOrigin(env.CORE_STAGE_API);
  if (new Set([dashboard, identity, api]).size !== 3) {
    throw new Error("Use three separate private staging origins");
  }
  function fixture(role) {
    const prefix = `CORE_STAGE_${role.toUpperCase()}_`;
    const email = env[prefix + "EMAIL"];
    const password = env[prefix + "PASSWORD"];
    const secret = env[prefix + "TOTP_SECRET"];
    const workspace = env[prefix + "WORKSPACE_ID"];
    const slug = env[prefix + "WORKSPACE_SLUG"];
    if (
      typeof email !== "string" ||
      email.trim() !== email ||
      !/^core-stage-[a-z0-9-]+@(?:[a-z0-9-]+\.)+test$/.test(email) ||
      typeof password !== "string" ||
      password.length < 12 ||
      typeof workspace !== "string" ||
      workspace.trim() !== workspace ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(workspace) ||
      typeof slug !== "string" ||
      slug.trim() !== slug ||
      !/^core-stage-[a-z0-9-]+$/.test(slug)
    ) {
      throw new Error(
        `Invalid or missing synthetic ${role} fixture configuration`,
      );
    }
    decodeTotpSecret(secret);
    return { role, email, password, secret, workspace, slug };
  }
  const owner = fixture("owner");
  const viewer = fixture("viewer");
  if (
    owner.email === viewer.email ||
    owner.workspace === viewer.workspace ||
    owner.slug === viewer.slug ||
    owner.secret === viewer.secret ||
    owner.password === viewer.password
  ) {
    throw new Error(
      "Owner and viewer require distinct identities, secrets and workspaces",
    );
  }
  return { dashboard, identity, api, owner, viewer };
}
