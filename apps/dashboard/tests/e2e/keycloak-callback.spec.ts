import { expect, test } from "@playwright/test";

// Credential-bearing browser sessions must not be persisted in artifacts.
test.use({ trace: "off", screenshot: "off" });

test("provisions a user and creates an opaque Redis-backed session", async ({
  page,
  context,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  const username = process.env.CORE_KEYCLOAK_TEST_USERNAME;
  const password = process.env.CORE_KEYCLOAK_TEST_PASSWORD;
  test.skip(
    !loginUrl || !username || !password,
    "Set local Keycloak test credentials to run the OIDC callback test.",
  );

  await page.goto(loginUrl!);
  await page.getByLabel("Email address or username").fill(username!);
  await page.locator('input[name="password"]').fill(password!);

  const callbackResponse = page.waitForResponse((response) => {
    return new URL(response.url()).pathname === "/api/auth/callback";
  });
  await page.getByRole("button", { name: "Sign in" }).click();
  const response = await callbackResponse;
  expect(response.status()).toBe(307);
  expect(
    new URL(response.headers().location ?? "/", response.url()).search,
  ).not.toContain("auth=error");

  const cookieNames = new Set(
    (await context.cookies()).map(({ name }) => name),
  );
  expect(cookieNames.has("dp_session")).toBe(true);
  expect(cookieNames.has("dp_access")).toBe(false);
  expect(cookieNames.has("dp_refresh")).toBe(false);
});
