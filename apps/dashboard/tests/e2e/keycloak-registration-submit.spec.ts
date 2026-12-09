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

test("registration accepts one password field and can resend verification", async ({
  page,
  request,
}) => {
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
  try {
    await page.goto(loginUrl!);
    await page.getByRole("link", { name: "Create workspace account" }).click();
    const form = page.locator("#kc-register-form");
    await expect(form.locator('input[name="password-confirm"]')).toBeHidden();
    await form.locator('input[name="firstName"]').fill("Local Test");
    await form.locator('input[name="email"]').fill(email);
    await form
      .locator('input[name="password"]')
      .fill(`${randomBytes(16).toString("base64url")}Aa1!`);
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
