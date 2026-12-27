// Credential-bearing browser acceptance; never write traces, screenshots or storage state.
import { chromium } from "@playwright/test";
import { stagingAuthConfig, totp } from "./staging-auth-config.mjs";

let stage = "configuration";
let browser;
function check(condition, message) {
  if (!condition) throw new Error(message);
}
async function getStatus(context, url) {
  const response = await context.request.get(url, {
    maxRedirects: 0,
    timeout: 15_000,
  });
  const status = response.status();
  await response.dispose();
  return status;
}
async function getData(context, url) {
  const response = await context.request.get(url, {
    maxRedirects: 0,
    timeout: 15_000,
  });
  try {
    check(response.status() === 200, "Expected a successful authorized GET");
    const result = await response.json();
    check(
      result && typeof result === "object" && "data" in result,
      "Missing real API data",
    );
    return result.data;
  } finally {
    await response.dispose();
  }
}

try {
  const config = stagingAuthConfig(process.env);
  const { dashboard, identity, api } = config;
  const backend = `${dashboard}/api/backend`;
  const allowed = new Set([dashboard, identity, api]);
  stage = "browser startup";
  browser = await chromium.launch();
  async function newContext() {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return allowed.has(url.origin)
        ? route.continue()
        : route.abort("blockedbyclient");
    });
    return context;
  }
  const anonymous = await newContext();
  stage = "anonymous BFF denial";
  check(
    (await getStatus(anonymous, `${backend}/auth/me`)) === 401,
    "Anonymous access was not denied",
  );
  await anonymous.close();
  console.log("PASS anonymous BFF denial");

  for (const [fixture, foreign] of [
    [config.owner, config.viewer],
    [config.viewer, config.owner],
  ]) {
    const context = await newContext();
    const page = await context.newPage();
    const root = `${backend}/workspaces/${fixture.workspace}`;
    const foreignRoot = `${backend}/workspaces/${foreign.workspace}`;
    const overview = `${dashboard}/w/${fixture.slug}/overview`;
    try {
      stage = `${fixture.role} login and MFA`;
      await page.goto(`${dashboard}/api/auth/login`, {
        waitUntil: "domcontentloaded",
      });
      check(
        new URL(page.url()).origin === identity,
        "Unexpected identity origin",
      );
      await page.getByLabel("Email address or username").fill(fixture.email);
      await page.locator('input[name="password"]').fill(fixture.password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.locator("#kc-otp-login-form").waitFor({ state: "visible" });
      check(new URL(page.url()).origin === identity, "Unexpected MFA origin");
      // Use a fresh time window so a code does not expire between submit and verification.
      while (Date.now() % 30_000 > 18_000)
        await new Promise((resolve) => setTimeout(resolve, 500));
      await page.locator("[data-otp-digit]").first().fill(totp(fixture.secret));
      await page.getByRole("button", { name: "Verify", exact: true }).click();
      await page.waitForURL(
        (url) =>
          url.origin === dashboard && !url.pathname.startsWith("/api/auth/"),
        {
          timeout: 25_000,
        },
      );
      const profile = await getData(context, `${backend}/auth/me`);
      check(
        profile.email === fixture.email &&
          profile.email_verified === true &&
          profile.status === "active",
        "Wrong or unverified identity",
      );
      const cookies = await context.cookies(dashboard);
      const session = cookies.find((cookie) => cookie.name === "dp_session");
      check(
        session &&
          session.httpOnly &&
          session.secure &&
          session.sameSite === "Lax",
        "Session cookie not protected",
      );
      check(
        !cookies.some(({ name }) => ["dp_access", "dp_refresh"].includes(name)),
        "Token cookie exposed",
      );
      console.log(`PASS ${fixture.role} real login, MFA and protected cookie`);

      stage = `${fixture.role} membership and RBAC`;
      const membership = await getData(context, `${root}/context`);
      check(
        membership.workspace_id === fixture.workspace &&
          membership.role === fixture.role &&
          membership.onboarding_completed === true &&
          Array.isArray(membership.permissions),
        "Wrong role, workspace or incomplete onboarding",
      );
      const workspaces = await getData(
        context,
        `${backend}/workspaces?page=1&page_size=100`,
      );
      check(
        Array.isArray(workspaces) &&
          workspaces.some((item) => item.id === fixture.workspace) &&
          !workspaces.some((item) => item.id === foreign.workspace),
        "Workspace inventory not isolated",
      );
      check(
        (await getStatus(context, `${foreignRoot}/context`)) === 403,
        "Foreign context not denied",
      );
      check(
        (await getStatus(context, `${foreignRoot}/datasets`)) === 403,
        "Foreign dataset listing not denied",
      );
      for (const section of ["credentials", "api-keys", "service-accounts"]) {
        check(
          (await getStatus(context, `${root}/${section}`)) ===
            (fixture.role === "owner" ? 200 : 403),
          "Security metadata permission mismatch",
        );
      }
      if (fixture.role === "owner") {
        const metadata = await getData(context, `${root}/credentials`);
        check(
          Array.isArray(metadata) &&
            metadata.every((row) =>
              Object.keys(row).every((key) =>
                ["id", "name", "credential_type", "status"].includes(key),
              ),
            ),
          "Credential list exposed unexpected fields",
        );
      }
      check(
        (await getStatus(context, `${root}/datasets`)) === 200,
        "Own dataset listing failed",
      );
      console.log(
        `PASS ${fixture.role} scoped workspace, dataset and credential permissions`,
      );

      stage = `${fixture.role} desktop and mobile navigation`;
      await page.goto(overview);
      const nav = page.getByRole("navigation", { name: "Primary navigation" });
      await nav
        .getByRole("link", { name: "Overview", exact: true })
        .waitFor({ state: "visible" });
      const creds = nav.getByRole("link", { name: "Credentials", exact: true });
      check(
        (await creds.count()) === (fixture.role === "owner" ? 1 : 0),
        "Navigation permission mismatch",
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Open navigation" }).click();
      const mobile = page.getByRole("dialog", { name: "Mobile navigation" });
      await mobile.getByRole("link", { name: "Datasets", exact: true }).click();
      await page.waitForURL(`${dashboard}/w/${fixture.slug}/datasets`);
      await page
        .getByRole("heading", { name: "Datasets", exact: true })
        .first()
        .waitFor({ state: "visible" });
      if (fixture.role === "viewer") {
        await page.goto(`${dashboard}/w/${fixture.slug}/credentials`);
        await page
          .getByRole("heading", { name: "Access restricted" })
          .waitFor({ state: "visible" });
      }
      console.log(
        `PASS ${fixture.role} desktop/mobile navigation and permission gating`,
      );

      stage = `${fixture.role} logout and revoked session replay`;
      const rejected = await context.request.post(
        `${dashboard}/api/auth/logout`,
        {
          headers: {
            Origin: "https://foreign.core.test",
            Accept: "application/json",
          },
          maxRedirects: 0,
          timeout: 15_000,
        },
      );
      check(rejected.status() === 403, "Foreign-origin logout accepted");
      await rejected.dispose();
      check(
        (await getStatus(context, `${backend}/auth/me`)) === 200,
        "Rejected logout changed the session",
      );
      const activeSession = (await context.cookies(dashboard)).find(
        ({ name }) => name === "dp_session",
      );
      check(
        activeSession && activeSession.value,
        "Missing active session before logout",
      );
      const logout = await context.request.post(
        `${dashboard}/api/auth/logout`,
        {
          headers: { Origin: dashboard, Accept: "application/json" },
          maxRedirects: 0,
          timeout: 15_000,
        },
      );
      check(logout.status() === 200, "Core logout failed");
      const payload = await logout.json();
      const logoutUrl = new URL(payload.logout_url);
      check(
        logoutUrl.origin === identity &&
          logoutUrl.pathname ===
            "/realms/data-platform/protocol/openid-connect/logout" &&
          logoutUrl.searchParams.get("post_logout_redirect_uri") === dashboard,
        "Unsafe logout destination",
      );
      await logout.dispose();
      check(
        (await getStatus(context, `${backend}/auth/me`)) === 401,
        "Logged-out context still authenticated",
      );
      // Replay only this test fixture's revoked opaque cookie in a fresh in-memory context.
      const replay = await newContext();
      try {
        await replay.addCookies([activeSession]);
        check(
          (await getStatus(replay, `${backend}/auth/me`)) === 401,
          "Revoked session accepted",
        );
      } finally {
        await replay.close();
      }
      // Follow the provider logout destination, but do not authenticate again in this smoke.
      await page.goto(logoutUrl.href);
      console.log(
        `PASS ${fixture.role} Core logout and revoked opaque session replay denial`,
      );
    } finally {
      await context.close();
    }
  }
  console.log(
    "PASS private staging auth/RBAC smoke; remaining lifecycle and full route gates still required",
  );
} catch {
  // Browser and HTTP error messages can include URLs, action tokens or selectors with secrets.
  // Record only a fixed step label; inspect locally under protected operator access if necessary.
  console.error(`FAIL private staging auth smoke: ${stage}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
