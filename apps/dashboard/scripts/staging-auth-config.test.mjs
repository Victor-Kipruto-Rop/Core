import assert from "node:assert/strict";
import { test } from "vitest";
import {
  privateOrigin,
  stagingAuthConfig,
  totp,
} from "./staging-auth-config.mjs";

function fixtureEnv() {
  return {
    CORE_STAGE_AUTH_ACCEPTANCE: "1",
    CORE_STAGE_DASHBOARD: "https://dashboard.core.test",
    CORE_STAGE_IDENTITY: "https://id.core.test",
    CORE_STAGE_API: "https://api.core.test",
    CORE_STAGE_OWNER_EMAIL: "core-stage-owner@core.test",
    CORE_STAGE_OWNER_PASSWORD: "synthetic-owner-pass",
    CORE_STAGE_OWNER_TOTP_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    CORE_STAGE_OWNER_WORKSPACE_ID: "00000000-0000-4000-8000-000000000001",
    CORE_STAGE_OWNER_WORKSPACE_SLUG: "core-stage-owner",
    CORE_STAGE_VIEWER_EMAIL: "core-stage-viewer@core.test",
    CORE_STAGE_VIEWER_PASSWORD: "synthetic-viewer-pass",
    CORE_STAGE_VIEWER_TOTP_SECRET: "MFRGGZDFMZTWQ2LK",
    CORE_STAGE_VIEWER_WORKSPACE_ID: "00000000-0000-4000-8000-000000000002",
    CORE_STAGE_VIEWER_WORKSPACE_SLUG: "core-stage-viewer",
  };
}

test("valid explicitly opted-in synthetic configuration", () => {
  const config = stagingAuthConfig(fixtureEnv());
  assert.equal(config.owner.role, "owner");
  assert.equal(config.viewer.role, "viewer");
});

for (const invalid of [
  "http://dashboard.core.test",
  "https://app.pesaguard.co.ke",
  "https://localhost",
  "https://127.0.0.1",
  "https://dashboard.core.test:443",
  "https://dashboard.core.test/",
  "https://dashboard.core.test\n",
  "https://dashboard.core.test?x=1",
  "https://user:pass@dashboard.core.test",
  "https://*.core.test",
  "https://dashboard.core.test.evil.com",
]) {
  test(`rejects nonprivate or malformed origin: ${invalid}`, () => {
    assert.throws(() => privateOrigin(invalid));
  });
}

for (const [key, value] of [
  ["CORE_STAGE_AUTH_ACCEPTANCE", "0"],
  ["CORE_STAGE_VIEWER_EMAIL", "person@gmail.com"],
  ["CORE_STAGE_VIEWER_EMAIL", "core-stage-owner@core.test"],
  ["CORE_STAGE_VIEWER_WORKSPACE_ID", "00000000-0000-4000-8000-000000000001"],
  ["CORE_STAGE_VIEWER_WORKSPACE_SLUG", "core-stage-owner"],
  ["CORE_STAGE_VIEWER_PASSWORD", "synthetic-owner-pass"],
  ["CORE_STAGE_VIEWER_TOTP_SECRET", "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"],
  ["CORE_STAGE_OWNER_TOTP_SECRET", "invalid"],
  ["CORE_STAGE_OWNER_PASSWORD", ""],
  ["CORE_STAGE_IDENTITY", "https://dashboard.core.test"],
]) {
  test(`fails closed for invalid ${key}`, () => {
    assert.throws(() => stagingAuthConfig({ ...fixtureEnv(), [key]: value }));
  });
}

test("TOTP matches the final six digits of public RFC 6238 SHA1 test vectors", () => {
  const key = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totp(key, 59_000), "287082");
  assert.equal(totp(key, 1_111_111_109_000), "081804");
  assert.equal(totp(key, 1_111_111_111_000), "050471");
});
