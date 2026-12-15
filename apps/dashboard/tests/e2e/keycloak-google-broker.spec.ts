import { expect, test } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

test("Google broker starts OAuth and safely handles provider cancellation", async ({
  page,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");

  await page.goto(loginUrl!);
  const googleLink = page.locator("#social-google");
  await expect(googleLink).toBeVisible();
  const brokerLogin = new URL(
    (await googleLink.getAttribute("href"))!,
    page.url(),
  );
  const brokerCallback = new URL(
    brokerLogin.pathname.replace(/\/login$/, "/endpoint"),
    brokerLogin.origin,
  );

  await Promise.all([
    page.waitForURL(
      (url) =>
        url.hostname === "accounts.google.com" &&
        url.searchParams.get("response_type") === "code",
    ),
    googleLink.click(),
  ]);

  const googleAuthorization = new URL(page.url());
  expect(googleAuthorization.searchParams.get("client_id")).toBeTruthy();
  expect(googleAuthorization.searchParams.get("response_type")).toBe("code");
  expect(googleAuthorization.searchParams.get("scope")?.split(/\s+/)).toEqual(
    expect.arrayContaining(["openid", "email", "profile"]),
  );
  expect(googleAuthorization.searchParams.get("redirect_uri")).toBe(
    brokerCallback.toString(),
  );

  const brokerState = googleAuthorization.searchParams.get("state");
  expect(brokerState).toBeTruthy();
  brokerCallback.searchParams.set("error", "access_denied");
  brokerCallback.searchParams.set("state", brokerState!);
  await page.goto(brokerCallback.toString());

  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "Access denied when authenticating with Google",
  );
  const cancelledCallback = new URL(page.url());
  expect(cancelledCallback.pathname).toBe(brokerCallback.pathname);
  expect(cancelledCallback.searchParams.get("error")).toBe("access_denied");
});
