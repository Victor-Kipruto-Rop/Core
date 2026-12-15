import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

const keycloak = "http://127.0.0.1:8080";
const mailpit = "http://127.0.0.1:8025";

async function adminToken(request: APIRequestContext): Promise<string> {
  const file = await readFile(
    path.resolve(process.cwd(), "../../.env"),
    "utf8",
  );
  const values = new Map(
    file.split(/\r?\n/).flatMap((line) => {
      const match = /^([A-Z_]+)=(.*)$/.exec(line);
      return match
        ? [[match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]]
        : [];
    }),
  );
  const username =
    process.env.KEYCLOAK_ADMIN_USERNAME ??
    values.get("KEYCLOAK_ADMIN_USERNAME");
  const password =
    process.env.KEYCLOAK_ADMIN_PASSWORD ??
    values.get("KEYCLOAK_ADMIN_PASSWORD");
  if (!username || !password) {
    throw new Error("Local Keycloak admin access is unavailable.");
  }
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
    throw new Error("Keycloak did not return an admin token.");
  }
  return body.access_token;
}

async function mailMessages(
  request: APIRequestContext,
  email: string,
): Promise<Array<{ ID: string; Subject: string }>> {
  const response = await request.get(`${mailpit}/api/v1/search`, {
    params: { query: `to:${email}` },
  });
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("messages" in body) ||
    !Array.isArray(body.messages)
  ) {
    throw new Error("Mailpit returned an invalid search response.");
  }
  return body.messages.filter(
    (item: unknown): item is { ID: string; Subject: string } =>
      typeof item === "object" &&
      item !== null &&
      "Subject" in item &&
      typeof item.Subject === "string" &&
      "ID" in item &&
      typeof item.ID === "string",
  );
}

async function verificationMessages(
  request: APIRequestContext,
  email: string,
): Promise<Array<{ ID: string; Subject: string }>> {
  return (await mailMessages(request, email)).filter(
    (item) => item.Subject === "Verify email",
  );
}

async function actionLink(
  request: APIRequestContext,
  id: string,
): Promise<string> {
  const response = await request.get(
    `${mailpit}/api/v1/message/${encodeURIComponent(id)}`,
  );
  expect(response.status()).toBe(200);
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("Text" in body) ||
    typeof body.Text !== "string"
  ) {
    throw new Error("Mailpit returned an invalid verification message.");
  }
  const link = body.Text.match(
    /https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/i,
  )?.[0];
  if (!link)
    throw new Error("Verification email did not include an action link.");
  return link;
}

test("expired verification recovers through a fresh link and sign-in in another tab", async ({
  page,
  request,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  test.setTimeout(120_000);

  const name = `core-expired-${randomBytes(7).toString("hex")}`;
  const email = `${name}@example.test`;
  const password = `${randomBytes(18).toString("base64url")}Aa1!`;
  const admin = await adminToken(request);
  const headers = { Authorization: `Bearer ${admin}` };
  const created = await request.post(
    `${keycloak}/admin/realms/data-platform/users`,
    {
      headers,
      data: {
        username: name,
        email,
        emailVerified: false,
        enabled: true,
        credentials: [{ type: "password", value: password, temporary: false }],
      },
    },
  );
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl) throw new Error("Keycloak did not return the test user URL.");

  try {
    const expiredSend = await request.put(`${userUrl}/send-verify-email`, {
      headers,
      params: { lifespan: "1", client_id: "data-platform-dashboard" },
    });
    expect(expiredSend.status()).toBe(204);
    await expect
      .poll(() => verificationMessages(request, email), { timeout: 20_000 })
      .toHaveLength(1);
    const first = (await verificationMessages(request, email))[0];
    const expiredLink = await actionLink(request, first.ID);
    await page.waitForTimeout(2_100);
    await page.goto(expiredLink);
    await expect(
      page.getByRole("heading", {
        name: "This recovery link is no longer valid",
      }),
    ).toBeVisible();

    const freshSend = await request.put(`${userUrl}/send-verify-email`, {
      headers,
      params: { lifespan: "300", client_id: "data-platform-dashboard" },
    });
    expect(freshSend.status()).toBe(204);
    await expect
      .poll(() => verificationMessages(request, email), { timeout: 20_000 })
      .toHaveLength(2);
    const messages = await verificationMessages(request, email);
    const fresh = messages.find((message) => message.ID !== first.ID);
    if (!fresh) throw new Error("The fresh verification email was not found.");

    const secondTab = await page.context().newPage();
    await secondTab.goto(await actionLink(request, fresh.ID));
    await expect(
      secondTab.getByText("Confirm validity of e-mail address", {
        exact: false,
      }),
    ).toBeVisible();
    await secondTab.getByRole("link", { name: "Continue" }).click({
      noWaitAfter: true,
      timeout: 10_000,
    });
    await expect
      .poll(
        async () => {
          const user = await request.get(userUrl, { headers });
          expect(user.status()).toBe(200);
          const data: unknown = await user.json();
          return (
            typeof data === "object" &&
            data !== null &&
            "emailVerified" in data &&
            data.emailVerified === true
          );
        },
        { timeout: 15_000 },
      )
      .toBe(true);
    await secondTab.close();

    await page.getByRole("link", { name: "Back to sign in" }).click({
      noWaitAfter: true,
      timeout: 10_000,
    });
    await expect(page.getByLabel("Email address or username")).toBeVisible();
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(
      (url) => url.origin === new URL(loginUrl!).origin && url.pathname === "/",
      { timeout: 20_000 },
    );
  } finally {
    const removed = await request.delete(userUrl, {
      headers,
    });
    expect(removed.status()).toBe(204);
  }
});

test("expired password action offers a fresh recovery request", async ({
  page,
  request,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  test.setTimeout(90_000);

  const name = `core-expired-${randomBytes(7).toString("hex")}`;
  const email = `${name}@example.test`;
  const password = `${randomBytes(18).toString("base64url")}Aa1!`;
  const admin = await adminToken(request);
  const headers = { Authorization: `Bearer ${admin}` };
  const created = await request.post(
    `${keycloak}/admin/realms/data-platform/users`,
    {
      headers,
      data: {
        username: name,
        email,
        emailVerified: true,
        enabled: true,
        credentials: [{ type: "password", value: password, temporary: false }],
      },
    },
  );
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl) throw new Error("Keycloak did not return the test user URL.");

  try {
    const sent = await request.put(`${userUrl}/execute-actions-email`, {
      headers,
      params: { lifespan: "1", client_id: "data-platform-dashboard" },
      data: ["UPDATE_PASSWORD"],
    });
    expect(sent.status()).toBe(204);
    await expect
      .poll(() => mailMessages(request, email), { timeout: 20_000 })
      .toHaveLength(1);
    const first = (await mailMessages(request, email))[0];
    await page.waitForTimeout(2_100);
    await page.goto(await actionLink(request, first.ID));
    await expect(
      page.getByRole("heading", {
        name: "This recovery link is no longer valid",
      }),
    ).toBeVisible();
    await expect(page.locator("[data-auth-restart]")).toHaveAttribute(
      "href",
      /\/api\/auth\/login\?returnTo=%2F$/,
    );

    await page.getByRole("link", { name: "Forgot password?" }).click({
      noWaitAfter: true,
      timeout: 10_000,
    });
    await expect(page.getByLabel("Email address or username")).toBeVisible();
    await page.getByLabel("Email address or username").fill(email);
    await page.getByRole("button", { name: "Send recovery link" }).click();
    await expect
      .poll(() => mailMessages(request, email), { timeout: 20_000 })
      .toHaveLength(2);
    const messages = await mailMessages(request, email);
    const fresh = messages.find((message) => message.ID !== first.ID);
    if (!fresh) throw new Error("The fresh recovery email was not found.");
    const freshTab = await page.context().newPage();
    await freshTab.goto(await actionLink(request, fresh.ID));
    await expect(freshTab.locator("#kc-passwd-update-form")).toBeVisible();
    await freshTab.close();
  } finally {
    const removed = await request.delete(userUrl, { headers });
    expect(removed.status()).toBe(204);
  }
});

test("a lost Keycloak restart cookie offers a fresh sign-in", async ({
  page,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  test.setTimeout(45_000);

  await page.goto(loginUrl!);
  await page
    .getByLabel("Email address or username")
    .fill("missing@example.test");
  await page.locator('input[name="password"]').fill("IncorrectPassword123!");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login-actions\/authenticate/);
  await page.context().clearCookies();
  await page.reload();

  await expect(
    page.getByRole("heading", {
      name: /Restart your sign-in|Your sign-in session has expired/,
    }),
  ).toBeVisible();
  const restart = await page
    .locator("[data-auth-restart]")
    .getAttribute("href");
  if (!restart) throw new Error("The recovery page has no restart URL.");
  await page.goto(restart);
  await expect(page.getByLabel("Email address or username")).toBeVisible({
    timeout: 20_000,
  });
});
