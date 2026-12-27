// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createAuthSession,
  listAuthSessions,
  revokeOtherAuthSession,
  readAuthSession,
  acquireAuthRefreshLock,
  finishAuthRefresh,
  releaseAuthRefreshLock,
  revokeAllAuthSessions,
  deleteAuthSession,
} from "./session-store";

// Explicit opt-in for a dedicated, disposable Redis instance. No live accounts.
const enabled = process.env.CORE_TEST_SESSION_INVENTORY === "1";
const digest = (id: string) => createHash("sha256").update(id).digest("hex");
const tokens = {
  accessToken: "synthetic-access",
  refreshToken: "synthetic-refresh",
};

describe.skipIf(!enabled)("Redis dashboard session inventory", () => {
  it("isolates issuer and subject, hides tokens, and fences a target refresh", async () => {
    const principal = {
      issuer: "https://fixture.invalid/" + randomUUID(),
      subject: "shared",
    };
    const caller = await createAuthSession(tokens, principal);
    const target = await createAuthSession(tokens, principal);
    const foreign = await createAuthSession(tokens, {
      ...principal,
      subject: "other",
    });
    const issuer = await createAuthSession(tokens, {
      ...principal,
      issuer: principal.issuer + "/other",
    });
    const old = await createAuthSession(tokens);
    try {
      const inventory = await listAuthSessions(caller);
      expect(inventory.status).toBe("ok");
      if (inventory.status !== "ok") throw new Error("Inventory unavailable");
      expect(inventory.sessions.map((s) => s.id).sort()).toEqual(
        [digest(caller), digest(target)].sort(),
      );
      expect(inventory.sessions.find((s) => s.current)?.id).toBe(
        digest(caller),
      );
      expect(JSON.stringify(inventory)).not.toContain(tokens.accessToken);
      expect(JSON.stringify(inventory)).not.toContain(caller);
      expect(await listAuthSessions(old)).toEqual({ status: "legacy" });
      expect(await revokeOtherAuthSession(caller, digest(foreign))).toBe(
        "not_found",
      );
      expect(await revokeOtherAuthSession(caller, digest(issuer))).toBe(
        "not_found",
      );
      expect(await revokeOtherAuthSession(caller, digest(caller))).toBe(
        "current",
      );
      const lease = await acquireAuthRefreshLock(target);
      expect(lease).not.toBeNull();
      expect(await revokeOtherAuthSession(caller, digest(target))).toBe(
        "revoked",
      );
      expect(await finishAuthRefresh(target, lease!, tokens)).toBe("missing");
      await releaseAuthRefreshLock(target, lease!);
      expect(await readAuthSession(target)).toBeNull();
      expect(await revokeOtherAuthSession(caller, digest(target))).toBe(
        "not_found",
      );
      expect(await readAuthSession(foreign)).not.toBeNull();
      expect(await readAuthSession(issuer)).not.toBeNull();
      expect(await revokeAllAuthSessions(caller)).toBe("revoked");
      expect(await listAuthSessions(caller)).toEqual({ status: "missing" });
      const fresh = await createAuthSession(tokens, principal);
      try {
        expect(await listAuthSessions(fresh)).toMatchObject({
          status: "ok",
          sessions: [{ id: digest(fresh), current: true }],
        });
      } finally {
        await deleteAuthSession(fresh);
      }
    } finally {
      for (const id of [caller, target, foreign, issuer, old])
        await deleteAuthSession(id);
    }
  });
  it("keeps metadata across refresh, removes signed-out records, and bounds inventory", async () => {
    const principal = {
      issuer: "https://fixture.invalid",
      subject: randomUUID(),
    };
    const ids: string[] = [];
    try {
      for (let i = 0; i < 100; i++)
        ids.push(await createAuthSession(tokens, principal));
      await expect(createAuthSession(tokens, principal)).rejects.toThrow(
        "Too many active dashboard sessions",
      );
      const initial = await listAuthSessions(ids[0]);
      expect(initial.status).toBe("ok");
      const lease = await acquireAuthRefreshLock(ids[1]);
      expect(
        await finishAuthRefresh(ids[1], lease!, {
          accessToken: "new",
          refreshToken: "new-refresh",
        }),
      ).toBe("saved");
      await releaseAuthRefreshLock(ids[1], lease!);
      const after = await listAuthSessions(ids[0]);
      if (initial.status !== "ok" || after.status !== "ok")
        throw new Error("Inventory unavailable");
      expect(
        after.sessions.find((s) => s.id === digest(ids[1]))?.createdAt,
      ).toBe(initial.sessions.find((s) => s.id === digest(ids[1]))?.createdAt);
      await deleteAuthSession(ids[2]);
      ids.push(await createAuthSession(tokens, principal));
      const final = await listAuthSessions(ids[0]);
      if (final.status !== "ok") throw new Error("Inventory unavailable");
      expect(final.sessions).toHaveLength(100);
      expect(final.sessions.some((s) => s.id === digest(ids[2]))).toBe(false);
    } finally {
      for (const id of ids) await deleteAuthSession(id);
    }
  });
});
