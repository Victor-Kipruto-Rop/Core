import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ trace: "off", screenshot: "off" });

async function localAdminCredentials() {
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
  return {
    username:
      process.env.KEYCLOAK_ADMIN_USERNAME ??
      entries.get("KEYCLOAK_ADMIN_USERNAME"),
    password:
      process.env.KEYCLOAK_ADMIN_PASSWORD ??
      entries.get("KEYCLOAK_ADMIN_PASSWORD"),
  };
}

function totp(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const character of secret.toUpperCase().replace(/[\s=-]/g, "")) {
    const index = alphabet.indexOf(character);
    if (index < 0) throw new Error("The TOTP setup secret was not Base32.");
    bits += index.toString(2).padStart(5, "0");
  }
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000)
    .toString()
    .padStart(6, "0");
}

function completedDashboardUrl(url: URL, dashboardOrigin: string) {
  return (
    url.origin === dashboardOrigin &&
    (url.pathname === "/" || url.pathname === "/w/development/overview")
  );
}

async function captureMfaMatrix(page: Page, stage: string, mask?: Locator) {
  const widths = [320, 360, 390, 430, 768, 1024, 1440, 1920];
  for (const theme of ["dark", "light"] as const) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const toggle = page.locator("[data-theme-toggle]");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if ((await toggle.getAttribute("data-theme-preference")) === theme)
          break;
        await toggle.click();
      }

      await expect(toggle).toHaveAttribute("data-theme-preference", theme);
      await expect(page.locator(".core-auth-content")).toHaveCSS(
        "opacity",
        "1",
      );
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `${stage} ${theme} ${width}px overflow`).toBe(false);
      const accessibility = await new AxeBuilder({ page })
        .include("#kc-content")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        accessibility.violations,
        `${stage} ${theme} ${width}px accessibility`,
      ).toEqual([]);
      await page.screenshot({
        path: `../../docs/authentication/screenshots/${stage}-${theme}-${width}.png`,
        fullPage: true,
        mask: mask ? [mask] : [],
        maskColor: "#73737c",
      });
    }
  }
}

test("a disposable local user signs in with TOTP and a recovery code", async ({
  page,
  request,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  const captureMatrix = process.env.CORE_KEYCLOAK_MFA_MATRIX === "1";
  test.setTimeout(captureMatrix ? 600_000 : 180_000);
  page.setDefaultTimeout(10_000);
  page.setDefaultNavigationTimeout(15_000);
  const dashboardOrigin = new URL(loginUrl!).origin;
  const admin = await localAdminCredentials();
  test.skip(
    !admin.username || !admin.password,
    "Local Keycloak admin access is unavailable.",
  );

  const tokenResponse = await request.post(
    "http://127.0.0.1:8080/realms/master/protocol/openid-connect/token",
    {
      form: {
        grant_type: "password",
        client_id: "admin-cli",
        username: admin.username!,
        password: admin.password!,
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
  const name = `core-mfa-${randomBytes(7).toString("hex")}`;
  const password = `${randomBytes(20).toString("base64url")}Aa1!`;
  const created = await request.post(collection, {
    headers,
    data: {
      username: name,
      email: `${name}@example.test`,
      emailVerified: true,
      enabled: true,
      requiredActions: ["CONFIGURE_TOTP", "CONFIGURE_RECOVERY_AUTHN_CODES"],
      credentials: [{ type: "password", value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl) throw new Error("Keycloak did not return the test user URL.");

  try {
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("link", { name: "Use a setup key instead" }).click();
    const form = page.locator("#kc-totp-settings-form");
    await expect(form).toBeVisible();
    if (captureMatrix) {
      await captureMfaMatrix(
        page,
        "totp-setup",
        page.locator("#kc-totp-secret-key, .core-totp-qr"),
      );
    }
    const secret = await page.locator("#kc-totp-secret-key").innerText();
    await page.locator("#kc-totp-secret-key").evaluate((element) => {
      element.textContent = "";
    });
    await form.locator('input[name="totp"]').fill(totp(secret));
    await form
      .locator('input[name="userLabel"]')
      .fill("Local test authenticator");
    await form.getByRole("button", { name: "Complete setup" }).click();
    const recoveryForm = page.locator("#kc-recovery-codes-settings-form");
    await expect(recoveryForm).toBeVisible({ timeout: 10_000 });
    if (captureMatrix) {
      await captureMfaMatrix(
        page,
        "recovery-setup",
        page.locator("#kc-recovery-codes-list code"),
      );
    }
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: "http://localhost:8080",
      });
    await page.getByRole("button", { name: "Copy codes" }).click();
    await expect(page.locator("#core-recovery-action-status")).toHaveText(
      "Recovery codes copied.",
    );
    const copiedCodes = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(copiedCodes.split("\n").length).toBe(12);
    await page.evaluate(() => navigator.clipboard.writeText(""));
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download codes" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("core-recovery-codes.txt");
    const recoveryCode = (
      await page.locator("#kc-recovery-codes-list li").first().innerText()
    )
      .replace(/\s/g, "")
      .replace(/^[0-9]+:/, "");
    await page.locator("#kc-recovery-codes-list").evaluate((element) => {
      element.textContent = "";
    });
    await page.locator("#kcRecoveryCodesConfirmationCheck").check();
    await recoveryForm.locator("#saveRecoveryAuthnCodesBtn").click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
    await expect(form).toHaveCount(0);
    const completedCounter = Math.floor(Date.now() / 30_000);

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await expect(page.getByLabel("Email address or username")).toBeVisible();
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#kc-otp-login-form")).toBeVisible();
    if (captureMatrix) await captureMfaMatrix(page, "totp-challenge");
    await expect
      .poll(() => Math.floor(Date.now() / 30_000), { timeout: 35_000 })
      .not.toBe(completedCounter);
    await expect
      .poll(() => Date.now() % 30_000 < 18_000, { timeout: 30_000 })
      .toBe(true);
    const digits = totp(secret).split("");
    for (const [index, digit] of digits.entries()) {
      await page.getByLabel(`Verification digit ${index + 1}`).fill(digit);
    }
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(500);
    if (await page.locator("#kc-otp-login-form").isVisible()) {
      const feedback = await page
        .locator("#kc-feedback, [role='alert']")
        .allTextContents();
      throw new Error(
        `TOTP challenge was rejected: ${JSON.stringify(feedback)}`,
      );
    }
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
    await expect(page.locator("#kc-otp-login-form")).toHaveCount(0);

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Try another way" }).click();
    await page
      .getByText("Recovery Authentication Code", { exact: true })
      .click();
    if (captureMatrix) await captureMfaMatrix(page, "recovery-challenge");
    await page.getByLabel("Recovery code #1").fill(recoveryCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
  } finally {
    const cleanupTokenResponse = await request.post(
      "http://127.0.0.1:8080/realms/master/protocol/openid-connect/token",
      {
        form: {
          grant_type: "password",
          client_id: "admin-cli",
          username: admin.username!,
          password: admin.password!,
        },
      },
    );
    expect(cleanupTokenResponse.status()).toBe(200);
    const cleanupTokenBody: unknown = await cleanupTokenResponse.json();
    if (
      typeof cleanupTokenBody !== "object" ||
      cleanupTokenBody === null ||
      !("access_token" in cleanupTokenBody) ||
      typeof cleanupTokenBody.access_token !== "string"
    ) {
      throw new Error("Keycloak did not return a cleanup admin token.");
    }
    const removed = await request.delete(userUrl, {
      headers: { Authorization: `Bearer ${cleanupTokenBody.access_token}` },
    });
    expect(removed.status()).toBe(204);
  }
});
