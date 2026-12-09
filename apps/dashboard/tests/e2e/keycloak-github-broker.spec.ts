import { expect, test } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

test("GitHub broker starts OAuth and safely handles provider cancellation", async ({
  page,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");

  await page.goto(loginUrl!);
  const initialAuthorization = new URL(page.url());
  expect(initialAuthorization.pathname).toMatch(
    /\/protocol\/openid-connect\/auth$/,
  );
  expect(initialAuthorization.searchParams.get("state")).toBeTruthy();

  const githubLink = page.locator("#social-github");
  await expect(githubLink).toBeVisible();
  await page.getByRole("link", { name: "Create workspace account" }).click();
  await expect(
    page.getByRole("heading", { name: "Create account" }),
  ).toBeVisible();
  await expect(page.locator("#social-github")).toBeVisible();

  await page.goto(loginUrl!);
  const signInGithubLink = page.locator("#social-github");
  await expect(signInGithubLink).toBeVisible();
  const brokerLogin = new URL(
    (await signInGithubLink.getAttribute("href"))!,
    page.url(),
  );
  const brokerCallback = new URL(
    brokerLogin.pathname.replace(/\/login$/, "/endpoint"),
    brokerLogin.origin,
  );

  await Promise.all([
    page.waitForURL(
      (url) =>
        url.hostname === "github.com" &&
        ["/login/oauth/authorize", "/login"].includes(url.pathname),
    ),
    signInGithubLink.click(),
  ]);

  const githubPage = new URL(page.url());
  const authorizationUrl =
    githubPage.pathname === "/login"
      ? githubPage.searchParams.get("return_to")
      : githubPage.toString();
  if (!authorizationUrl) {
    throw new Error("GitHub did not preserve the OAuth authorization request.");
  }
  const githubAuthorization = new URL(authorizationUrl, "https://github.com");
  expect(githubAuthorization.pathname).toBe("/login/oauth/authorize");
  expect(githubAuthorization.searchParams.get("client_id")).toBeTruthy();
  expect(githubAuthorization.searchParams.get("response_type")).toBe("code");
  expect(githubAuthorization.searchParams.get("scope")?.split(/\s+/)).toEqual(
    expect.arrayContaining(["read:user", "user:email"]),
  );
  expect(githubAuthorization.searchParams.get("redirect_uri")).toBe(
    brokerCallback.toString(),
  );

  const brokerState = githubAuthorization.searchParams.get("state");
  expect(brokerState).toBeTruthy();
  brokerCallback.searchParams.set("error", "access_denied");
  brokerCallback.searchParams.set("state", brokerState!);
  await page.goto(brokerCallback.toString());

  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "Access denied when authenticating with GitHub",
  );
  await expect(githubLink).toBeVisible();
  const cancelledCallback = new URL(page.url());
  expect(cancelledCallback.pathname).toBe(brokerCallback.pathname);
  expect(cancelledCallback.searchParams.get("error")).toBe("access_denied");
});
