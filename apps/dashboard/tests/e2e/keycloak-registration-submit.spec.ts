import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

async function verificationEmailCount(
  request: APIRequestContext,
  email: string,
): Promise<number> {
  const response = await request.get("http://127.0.0.1:8025/api/v1/search", {
    params: { query: `to:${email}` },
  });
  expect(response.status()).toBe(200);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error("Mailpit returned an invalid verification search result.");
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
          to.Address === email,
      ),
  ).length;
}

async function verificationLink(
  request: APIRequestContext,
  email: string,
): Promise<string> {
  const search = await request.get("http://127.0.0.1:8025/api/v1/search", {
    params: { query: `to:${email}` },
  });
  expect(search.status()).toBe(200);
  const result: unknown = await search.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error("Mailpit returned an invalid verification search result.");
  }
  const message = result.messages.find(
    (item: unknown) =>
      typeof item === "object" &&
      item !== null &&
      "Subject" in item &&
      item.Subject === "Verify email" &&
      "ID" in item &&
      typeof item.ID === "string",
  );
  if (!message || typeof message.ID !== "string") {
    throw new Error("Verification email was not found.");
  }
  const response = await request.get(
    `http://127.0.0.1:8025/api/v1/message/${encodeURIComponent(message.ID)}`,
  );
  expect(response.status()).toBe(200);
  const detail: unknown = await response.json();
  if (
    typeof detail !== "object" ||
    detail === null ||
    !("Text" in detail) ||
    typeof detail.Text !== "string"
  ) {
    throw new Error("Mailpit returned an invalid verification message.");
  }
  const link = detail.Text.match(
    /https?:\/\/[^\s]+\/login-actions\/action-token\?[^\s]+/,
  )?.[0];
  if (!link) {
    throw new Error("Verification email has no action link.");
  }
  return link;
}

async function securityNotificationCount(
  request: APIRequestContext,
  email: string,
): Promise<number> {
  const response = await request.get("http://127.0.0.1:8025/api/v1/search", {
    params: { query: `to:${email}` },
  });
  expect(response.status()).toBe(200);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    throw new Error(
      "Mailpit returned an invalid security notification search result.",
    );
  }
  return result.messages.filter(
    (message: unknown) =>
      typeof message === "object" &&
      message !== null &&
      "Subject" in message &&
      message.Subject === "Core account security notification",
  ).length;
}

test("registration accepts one password field and can resend verification", async ({
  page,
  request,
}) => {
  if (process.env.CORE_VERIFY_ACCOUNT_DELETION === "1") {
    test.setTimeout(120_000);
  }
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  const env = await readFile(path.resolve(process.cwd(), "../../.env"), "utf8");
  const entries = new Map(
    env.split(/\r?\n/).flatMap((line) => {
      const match = /^([A-Z_]+)=(.*)$/.exec(line);
      return match
        ? [[match[1], match[2].replace(/^(\"|')(.*)\1$/, "$2")]]
        : [];
    }),
  );
  const adminUsername =
    process.env.KEYCLOAK_ADMIN_USERNAME ??
    entries.get("KEYCLOAK_ADMIN_USERNAME");
  const adminPassword =
    process.env.KEYCLOAK_ADMIN_PASSWORD ??
    entries.get("KEYCLOAK_ADMIN_PASSWORD");
  test.skip(
    !adminUsername || !adminPassword,
    "Local Keycloak admin access is unavailable.",
  );

  const email = `core-registration-${randomBytes(8).toString("hex")}@example.test`;
  const password = `${randomBytes(16).toString("base64url")}Aa1!`;
  let testClientUrl: string | undefined;
  try {
    await page.goto(loginUrl!);
    await page.getByRole("link", { name: "Create workspace account" }).click();
    const form = page.locator("#kc-register-form");
    await expect(form.locator('input[name="password-confirm"]')).toBeHidden();
    await form.locator('input[name="firstName"]').fill("Local Test");
    await form.locator('input[name="email"]').fill(email);
    await form.locator('input[name="password"]').fill(password);
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1000);
    if (await form.isVisible()) {
      const feedback = await page
        .locator("#kc-feedback, .kc-feedback-text, [role='alert']")
        .allTextContents();
      const invalidNames = await form
        .locator("input:invalid")
        .evaluateAll((inputs) =>
          inputs.map((input) => input.getAttribute("name")),
        );
      const visible = (
        await page.locator("#kc-content").innerText()
      ).replaceAll(email, "[test email]");
      throw new Error(
        `Registration stayed on the form: feedback=${JSON.stringify(feedback)}, invalidFields=${JSON.stringify(invalidNames)}, visible=${JSON.stringify(visible.slice(0, 900))}`,
      );
    }
    await expect(form).toHaveCount(0);
    await expect(
      page.getByText(/verify your email|check your email/i).first(),
    ).toBeVisible();
    const resendVerification = page.getByRole("button", {
      name: "Send a new verification email",
    });
    await expect(resendVerification).toBeVisible();
    await resendVerification.click();
    await expect(resendVerification).toBeVisible();
    await expect
      .poll(() => verificationEmailCount(request, email), { timeout: 20_000 })
      .toBeGreaterThan(1);
    await page.goto(await verificationLink(request, email));
    await expect
      .poll(() => securityNotificationCount(request, email), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    if (process.env.CORE_VERIFY_ACCOUNT_DELETION === "1") {
      const adminTokenResponse = await request.post(
        "http://127.0.0.1:8080/realms/master/protocol/openid-connect/token",
        {
          form: {
            grant_type: "password",
            client_id: "admin-cli",
            username: adminUsername!,
            password: adminPassword!,
          },
        },
      );
      expect(adminTokenResponse.status()).toBe(200);
      const adminTokenBody: unknown = await adminTokenResponse.json();
      if (
        !adminTokenBody ||
        typeof adminTokenBody !== "object" ||
        !("access_token" in adminTokenBody) ||
        typeof adminTokenBody.access_token !== "string"
      ) {
        throw new Error("Keycloak did not return an admin token.");
      }
      const testClientId = `core-deletion-test-${randomBytes(7).toString("hex")}`;
      const testClient = await request.post(
        "http://127.0.0.1:8080/admin/realms/data-platform/clients",
        {
          headers: { Authorization: `Bearer ${adminTokenBody.access_token}` },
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
        throw new Error("Keycloak did not return the test client URL.");
      const session = await request.post(
        "http://127.0.0.1:8080/realms/data-platform/protocol/openid-connect/token",
        {
          form: {
            grant_type: "password",
            client_id: testClientId,
            username: email,
            password,
          },
        },
      );
      expect(session.status()).toBe(200);
      const sessionBody: unknown = await session.json();
      if (
        !sessionBody ||
        typeof sessionBody !== "object" ||
        !("refresh_token" in sessionBody) ||
        typeof sessionBody.refresh_token !== "string"
      ) {
        throw new Error("Keycloak did not return a test refresh token.");
      }
      const oldRefreshToken = sessionBody.refresh_token;
      const origin = new URL(page.url()).origin;
      const deletion = await page.request.post(`${origin}/api/auth/account`, {
        headers: { Origin: origin },
        data: { confirmation: "DELETE" },
      });
      expect(deletion.status()).toBe(200);
      await expect
        .poll(
          async () => {
            const token = await request.post(
              "http://127.0.0.1:8080/realms/master/protocol/openid-connect/token",
              {
                form: {
                  grant_type: "password",
                  client_id: "admin-cli",
                  username: adminUsername!,
                  password: adminPassword!,
                },
              },
            );
            expect(token.status()).toBe(200);
            const tokenBody: unknown = await token.json();
            if (
              typeof tokenBody !== "object" ||
              tokenBody === null ||
              !("access_token" in tokenBody) ||
              typeof tokenBody.access_token !== "string"
            ) {
              throw new Error("Keycloak did not return an admin access token.");
            }
            const users = await request.get(
              `http://127.0.0.1:8080/admin/realms/data-platform/users?email=${encodeURIComponent(email)}&exact=true`,
              {
                headers: { Authorization: `Bearer ${tokenBody.access_token}` },
              },
            );
            expect(users.status()).toBe(200);
            const result: unknown = await users.json();
            if (!Array.isArray(result)) {
              throw new Error("Keycloak did not return a user list.");
            }
            return result.length;
          },
          { timeout: 90_000, intervals: [2_000] },
        )
        .toBe(0);
      const oldRefresh = await request.post(
        "http://127.0.0.1:8080/realms/data-platform/protocol/openid-connect/token",
        {
          form: {
            grant_type: "refresh_token",
            client_id: testClientId,
            refresh_token: oldRefreshToken,
          },
        },
      );
      expect([400, 401]).toContain(oldRefresh.status());
    }
  } finally {
    const tokenResponse = await request.post(
      "http://127.0.0.1:8080/realms/master/protocol/openid-connect/token",
      {
        form: {
          grant_type: "password",
          client_id: "admin-cli",
          username: adminUsername!,
          password: adminPassword!,
        },
      },
    );
    expect(tokenResponse.status()).toBe(200);
    const tokenBody: unknown = await tokenResponse.json();
    if (
      typeof tokenBody !== "object" ||
      tokenBody === null ||
      !("access_token" in tokenBody) ||
      typeof tokenBody.access_token !== "string"
    ) {
      throw new Error("Keycloak did not return an admin access token.");
    }
    const headers = { Authorization: `Bearer ${tokenBody.access_token}` };
    if (testClientUrl) {
      const removedClient = await request.delete(testClientUrl, { headers });
      expect(removedClient.status()).toBe(204);
    }
    const collection = "http://127.0.0.1:8080/admin/realms/data-platform/users";
    const list = await request.get(
      `${collection}?email=${encodeURIComponent(email)}&exact=true`,
      { headers },
    );
    expect(list.status()).toBe(200);
    const users: unknown = await list.json();
    if (!Array.isArray(users))
      throw new Error("Keycloak did not return a user list.");
    for (const user of users) {
      if (
        typeof user === "object" &&
        user !== null &&
        "id" in user &&
        typeof user.id === "string" &&
        "email" in user &&
        user.email === email
      ) {
        const removed = await request.delete(`${collection}/${user.id}`, {
          headers,
        });
        expect(removed.status()).toBe(204);
      }
    }
  }
});
