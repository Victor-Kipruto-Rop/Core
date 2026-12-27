import { Buffer } from "node:buffer";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectSingleColumn } from "./auth-layout-assertions";

test.use({ trace: "off", screenshot: "off" });

const keycloak = "http://127.0.0.1:8080";
const mailpit = "http://127.0.0.1:8025";

async function adminToken(request: APIRequestContext): Promise<string> {
  const file = await readFile(
    path.resolve(process.cwd(), "../../.env"),
    "utf8",
  );
  const entries = new Map(
    file.split(/\r?\n/).flatMap((line) => {
      const match = /^([A-Z_]+)=(.*)$/.exec(line);
      return match
        ? [[match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]]
        : [];
    }),
  );
  const username =
    process.env.KEYCLOAK_ADMIN_USERNAME ??
    entries.get("KEYCLOAK_ADMIN_USERNAME");
  const password =
    process.env.KEYCLOAK_ADMIN_PASSWORD ??
    entries.get("KEYCLOAK_ADMIN_PASSWORD");
  if (!username || !password)
    throw new Error("Local Keycloak admin access is unavailable.");
  const response = await request.post(
    `${keycloak}/realms/master/protocol/openid-connect/token`,
    {
      form: {
        grant_type: "password",
        client_id: "admin-cli",
        username,
        password,
      },
    },
  );
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("access_token" in body) ||
    typeof body.access_token !== "string"
  ) {
    throw new Error("Keycloak did not return an admin access token.");
  }
  return body.access_token;
}

async function resetLink(
  request: APIRequestContext,
  recipient: string,
): Promise<string> {
  let id = "";
  await expect
    .poll(
      async () => {
        const response = await request.get(`${mailpit}/api/v1/search`, {
          params: { query: `to:${recipient}` },
        });
        if (!response.ok()) return false;
        const result: unknown = await response.json();
        if (
          !result ||
          typeof result !== "object" ||
          !("messages" in result) ||
          !Array.isArray(result.messages)
        )
          return false;
        const message = result.messages.find(
          (entry: unknown) =>
            typeof entry === "object" &&
            entry !== null &&
            "To" in entry &&
            Array.isArray(entry.To) &&
            entry.To.some(
              (to: unknown) =>
                typeof to === "object" &&
                to !== null &&
                "Address" in to &&
                to.Address === recipient,
            ),
        );
        if (
          !message ||
          typeof message !== "object" ||
          !("ID" in message) ||
          typeof message.ID !== "string"
        )
          return false;
        id = message.ID;
        return true;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  const response = await request.get(
    `${mailpit}/api/v1/message/${encodeURIComponent(id)}`,
  );
  expect(response.status()).toBe(200);
  const message: unknown = await response.json();
  if (
    !message ||
    typeof message !== "object" ||
    !("Text" in message) ||
    typeof message.Text !== "string"
  ) {
    throw new Error("Mailpit did not return reset-email text.");
  }
  const link = message.Text.match(
    /https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/i,
  )?.[0];
  if (!link)
    throw new Error(
      "Password-reset email did not contain a Keycloak action link.",
    );
  return link;
}

async function recoveryMailCount(
  request: APIRequestContext,
  recipient: string,
): Promise<number> {
  const response = await request.get(`${mailpit}/api/v1/search`, {
    params: { query: `to:${recipient}` },
  });
  expect(response.status()).toBe(200);
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error("Mailpit returned an invalid recovery search result.");
  }
  return result.messages.filter(
    (message: unknown) =>
      typeof message === "object" &&
      message !== null &&
      "To" in message &&
      Array.isArray(message.To) &&
      message.To.some(
        (to: unknown) =>
          typeof to === "object" &&
          to !== null &&
          "Address" in to &&
          to.Address === recipient,
      ),
  ).length;
}

async function securityNotificationCount(
  request: APIRequestContext,
  recipient: string,
): Promise<number> {
  const response = await request.get(`${mailpit}/api/v1/search`, {
    params: { query: `to:${recipient}` },
  });
  expect(response.status()).toBe(200);
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error("Mailpit returned an invalid notification search result.");
  }
  return result.messages.filter(
    (message: unknown) =>
      typeof message === "object" &&
      message !== null &&
      "Subject" in message &&
      message.Subject === "Core account security notification",
  ).length;
}

async function submitRecoveryRequest(
  page: import("@playwright/test").Page,
  loginUrl: string,
  identifier: string,
): Promise<string> {
  await page.goto(loginUrl);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await page.getByLabel("Email address or username").fill(identifier);
  await page.getByRole("button", { name: "Send recovery link" }).click();
  await expect(page.locator("#kc-reset-password-form")).toHaveCount(0);
  return (await page.locator("#kc-content").innerText())
    .replace(/\s+/g, " ")
    .trim();
}

test("password recovery uses an email link once and requires a fresh sign-in", async ({
  page,
  request,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  test.setTimeout(180_000);
  const name = `core-reset-${randomBytes(7).toString("hex")}`;
  const email = `${name}@example.test`;
  const oldPassword = `${randomBytes(18).toString("base64url")}Aa1!`;
  const newPassword = `${randomBytes(18).toString("base64url")}Bb2!`;
  const collection = `${keycloak}/admin/realms/data-platform/users`;
  const token = await adminToken(request);
  const created = await request.post(collection, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      username: name,
      email,
      emailVerified: true,
      firstName: "Core",
      lastName: "Recovery Fixture",
      enabled: true,
      credentials: [{ type: "password", value: oldPassword, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl)
    throw new Error("Keycloak did not return the disposable user URL.");
  const testClientId = `core-recovery-test-${randomBytes(7).toString("hex")}`;
  let testClientUrl: string | undefined;
  try {
    const testClient = await request.post(
      `${keycloak}/admin/realms/data-platform/clients`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          clientId: testClientId,
          enabled: true,
          publicClient: true,
          standardFlowEnabled: false,
          directAccessGrantsEnabled: true,
          serviceAccountsEnabled: false,
        },
      },
    );
    expect(testClient.status()).toBe(201);
    testClientUrl = testClient.headers().location;
    if (!testClientUrl)
      throw new Error("Keycloak did not return the disposable client URL.");
    const existingSession = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "password",
          client_id: testClientId,
          username: name,
          password: oldPassword,
        },
      },
    );
    expect(existingSession.status()).toBe(200);
    const sessionBody: unknown = await existingSession.json();
    if (
      !sessionBody ||
      typeof sessionBody !== "object" ||
      !("refresh_token" in sessionBody) ||
      typeof sessionBody.refresh_token !== "string"
    ) {
      throw new Error(
        "Keycloak did not return a disposable session refresh token.",
      );
    }
    const oldRefreshToken = sessionBody.refresh_token;
    const offlineSession = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "password",
          client_id: testClientId,
          scope: "openid offline_access",
          username: name,
          password: oldPassword,
        },
      },
    );
    expect(offlineSession.status()).toBe(200);
    const offlineBody: unknown = await offlineSession.json();
    if (
      !offlineBody ||
      typeof offlineBody !== "object" ||
      !("refresh_token" in offlineBody) ||
      typeof offlineBody.refresh_token !== "string" ||
      !("scope" in offlineBody) ||
      typeof offlineBody.scope !== "string" ||
      !offlineBody.scope.split(" ").includes("offline_access")
    ) {
      throw new Error("Keycloak did not grant a disposable offline session.");
    }
    const oldOfflineToken = offlineBody.refresh_token;

    const unknownEmail = `missing-${randomBytes(7).toString("hex")}@example.test`;
    const unknownConfirmation = await submitRecoveryRequest(
      page,
      loginUrl!,
      unknownEmail,
    );
    expect(unknownConfirmation).toMatch(/email|instructions/i);
    expect(await recoveryMailCount(request, unknownEmail)).toBe(0);

    const knownConfirmation = await submitRecoveryRequest(
      page,
      loginUrl!,
      email,
    );
    expect(knownConfirmation).toBe(unknownConfirmation);
    await submitRecoveryRequest(page, loginUrl!, email);
    await submitRecoveryRequest(page, loginUrl!, email);
    await submitRecoveryRequest(page, loginUrl!, email);
    expect(await recoveryMailCount(request, email)).toBe(3);

    const link = await resetLink(request, email);
    const resetToken = new URL(link).searchParams.get("key");
    const tokenParts = resetToken?.split(".");
    const tokenPayload = tokenParts?.[1];
    if (!tokenPayload)
      throw new Error("Password-reset email did not contain a signed token.");
    const resetClaims: unknown = JSON.parse(
      Buffer.from(tokenPayload, "base64url").toString("utf8"),
    );
    if (
      !resetClaims ||
      typeof resetClaims !== "object" ||
      !("iat" in resetClaims) ||
      typeof resetClaims.iat !== "number" ||
      !("exp" in resetClaims) ||
      typeof resetClaims.exp !== "number"
    ) {
      throw new Error("Password-reset token has no valid issued/expiry times.");
    }
    expect(resetClaims.exp - resetClaims.iat).toBe(900);
    const invalid = new URL(link);
    invalid.searchParams.set("key", "invalid-token");
    const invalidTab = await page.context().newPage();
    await invalidTab.goto(invalid.toString());
    await expect(invalidTab.locator("#kc-page-title")).toBeVisible();
    await expect(
      invalidTab.getByRole("link", { name: "Forgot password?" }),
    ).toHaveAttribute("href", /login-actions\/reset-credentials/);
    await expect(
      invalidTab.getByText(
        /If a verification or password-recovery link expired, restart sign-in to request a new link\./,
      ),
    ).toBeVisible();
    await expect(invalidTab.locator("[data-auth-restart]")).toHaveAttribute(
      "href",
      /\/api\/auth\/login\?returnTo=%2F$/,
    );
    await invalidTab.close();

    await page.goto(link);
    await expect(page.locator("#kc-passwd-update-form")).toBeVisible();
    await expectSingleColumn(page);
    await expect(
      page.getByText(
        "Use at least 12 characters with an uppercase letter, a lowercase letter, and a digit.",
      ),
    ).toBeVisible();
    await page.locator('input[name="password-new"]').fill("short");
    await page.locator('input[name="password-confirm"]').fill("short");
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.locator("#kc-passwd-update-form")).toBeVisible();
    await expect(
      page.locator("#kc-feedback, [role='alert']").first(),
    ).toBeVisible();

    await page.locator('input[name="password-new"]').fill(newPassword);
    await page.locator('input[name="password-confirm"]').fill(oldPassword);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.locator("#kc-passwd-update-form")).toBeVisible();
    await expect(page.getByText("Passwords don't match.")).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Confirm password" }),
    ).toHaveAttribute("aria-invalid", "true");

    await page.locator('input[name="password-new"]').fill(newPassword);
    await page.locator('input[name="password-confirm"]').fill(newPassword);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.locator("#kc-passwd-update-form")).toHaveCount(0);
    await expect(page).not.toHaveURL(/\/api\/auth\/callback\?/);
    await expect
      .poll(() => securityNotificationCount(request, email), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);

    const userId = userUrl.split("/").at(-1);
    if (!userId) throw new Error("Keycloak returned an invalid user URL.");
    const auditToken = await adminToken(request);
    const auditResponse = await request.get(
      `${keycloak}/admin/realms/data-platform/events`,
      {
        headers: { Authorization: `Bearer ${auditToken}` },
        params: { type: "UPDATE_PASSWORD", user: userId, max: "20" },
      },
    );
    expect(auditResponse.status()).toBe(200);
    const auditEvents: unknown = await auditResponse.json();
    if (!Array.isArray(auditEvents)) {
      throw new Error("Keycloak returned an invalid audit-event list.");
    }
    expect(
      auditEvents.some(
        (event: unknown) =>
          typeof event === "object" &&
          event !== null &&
          "type" in event &&
          event.type === "UPDATE_PASSWORD" &&
          "userId" in event &&
          event.userId === userId,
      ),
    ).toBe(true);

    const oldSessionRefresh = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "refresh_token",
          client_id: testClientId,
          refresh_token: oldRefreshToken,
        },
      },
    );
    expect([400, 401]).toContain(oldSessionRefresh.status());
    const oldOfflineRefresh = await request.post(
      `${keycloak}/realms/data-platform/protocol/openid-connect/token`,
      {
        form: {
          grant_type: "refresh_token",
          client_id: testClientId,
          refresh_token: oldOfflineToken,
        },
      },
    );
    expect([400, 401]).toContain(oldOfflineRefresh.status());

    const replayTab = await page.context().newPage();
    await replayTab.goto(link);
    await expect(
      replayTab.getByRole("heading", {
        name: "This recovery link is no longer valid",
      }),
    ).toBeVisible();
    await expect(replayTab.locator("#kc-passwd-update-form")).toHaveCount(0);
    await replayTab.close();

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(newPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(
      (url) => url.origin === new URL(loginUrl!).origin && url.pathname === "/",
      { timeout: 20_000 },
    );
  } finally {
    const cleanupToken = await adminToken(request);
    if (testClientUrl) {
      const removedClient = await request.delete(testClientUrl, {
        headers: { Authorization: `Bearer ${cleanupToken}` },
      });
      expect(removedClient.status()).toBe(204);
    }
    const removed = await request.delete(userUrl, {
      headers: { Authorization: `Bearer ${cleanupToken}` },
    });
    expect(removed.status()).toBe(204);
  }
});
