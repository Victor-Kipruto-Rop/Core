import { execFile } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

import { expectSingleColumn } from "./auth-layout-assertions";

test.use({ trace: "off", screenshot: "off" });

const execFileAsync = promisify(execFile);

async function hasMfaSecurityNotification(
  request: APIRequestContext,
  email: string,
): Promise<boolean> {
  const search = await request.get("http://127.0.0.1:8025/api/v1/search", {
    params: { query: `to:${email}` },
  });
  if (!search.ok()) return false;
  const result: unknown = await search.json();
  if (
    !result ||
    typeof result !== "object" ||
    !("messages" in result) ||
    !Array.isArray(result.messages)
  ) {
    return false;
  }
  for (const item of result.messages) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("Subject" in item) ||
      item.Subject !== "Core account security notification" ||
      !("ID" in item) ||
      typeof item.ID !== "string"
    ) {
      continue;
    }
    const detail = await request.get(
      `http://127.0.0.1:8025/api/v1/message/${encodeURIComponent(item.ID)}`,
    );
    if (!detail.ok()) continue;
    const message: unknown = await detail.json();
    if (
      message &&
      typeof message === "object" &&
      "Text" in message &&
      typeof message.Text === "string" &&
      message.Text.includes("A multi-factor authentication method was added.")
    ) {
      return true;
    }
  }
  return false;
}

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
    (url.pathname === "/" ||
      url.pathname === "/onboarding" ||
      url.pathname === "/w/development/overview")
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
      await expectSingleColumn(page);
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
}, testInfo) => {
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
  let noMfaUserUrl: string | undefined;
  const created = await request.post(collection, {
    headers,
    data: {
      username: name,
      email: `${name}@example.test`,
      emailVerified: true,
      firstName: "Core",
      lastName: "MFA Fixture",
      enabled: true,
      requiredActions: ["CONFIGURE_TOTP", "CONFIGURE_RECOVERY_AUTHN_CODES"],
      credentials: [{ type: "password", value: password, temporary: false }],
    },
  });
  expect(created.status()).toBe(201);
  const userUrl = created.headers().location;
  if (!userUrl) throw new Error("Keycloak did not return the test user URL.");

  try {
    const noMfaName = `core-no-mfa-${randomBytes(7).toString("hex")}`;
    const noMfaPassword = `${randomBytes(20).toString("base64url")}Cc3!`;
    const noMfaCreated = await request.post(collection, {
      headers,
      data: {
        username: noMfaName,
        email: `${noMfaName}@example.test`,
        emailVerified: true,
        firstName: "Core",
        lastName: "Login Fixture",
        enabled: true,
        credentials: [
          { type: "password", value: noMfaPassword, temporary: false },
        ],
      },
    });
    expect(noMfaCreated.status()).toBe(201);
    noMfaUserUrl = noMfaCreated.headers().location;
    if (!noMfaUserUrl) {
      throw new Error("Keycloak did not return the non-MFA test user URL.");
    }
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(noMfaName);
    await page.locator('input[name="password"]').fill(noMfaPassword);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
    await expect(
      page.locator("#kc-totp-settings-form, #kc-otp-login-form"),
    ).toHaveCount(0);
    await page.context().clearCookies();

    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("link", { name: "Use a setup key instead" }).click();
    const form = page.locator("#kc-totp-settings-form");
    await expect(form).toBeVisible();
    await expectSingleColumn(page);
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
    const currentSetupCode = totp(secret);
    const invalidSetupCode = `${(Number(currentSetupCode.charAt(0)) + 1) % 10}${currentSetupCode.slice(1)}`;
    await form.locator('input[name="totp"]').fill(invalidSetupCode);
    await form
      .locator('input[name="userLabel"]')
      .fill("Local test authenticator");
    await form.getByRole("button", { name: "Complete setup" }).click();
    await expect(form).toBeVisible();
    const setupCodeField = form.getByLabel("Authenticator code");
    await expect(setupCodeField).toHaveAttribute("aria-invalid", "true");
    await expect(setupCodeField).toHaveAttribute("aria-describedby", /\S/);
    await expect(
      page.getByText("Invalid authenticator code.", { exact: true }),
    ).toBeVisible();
    const setupErrorAccessibility = await new AxeBuilder({ page })
      .include("#kc-content")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(setupErrorAccessibility.violations).toEqual([]);
    await form.locator('input[name="totp"]').fill(totp(secret));
    await form
      .locator('input[name="userLabel"]')
      .fill("Local test authenticator");
    await form.getByRole("button", { name: "Complete setup" }).click();
    const recoveryForm = page.locator("#kc-recovery-codes-settings-form");
    await expect(recoveryForm).toBeVisible({ timeout: 10_000 });
    await expectSingleColumn(page);
    if (captureMatrix) {
      await captureMfaMatrix(
        page,
        "recovery-setup",
        page.locator("#kc-recovery-codes-list code"),
      );
    }
    if (testInfo.project.name !== "webkit") {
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
    }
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
    const recoveryConfirmation = page.locator(
      "#kcRecoveryCodesConfirmationCheck",
    );
    await recoveryForm.locator("#saveRecoveryAuthnCodesBtn").click();
    await expect(recoveryForm).toBeVisible();
    await expect(recoveryConfirmation).not.toBeChecked();
    await recoveryConfirmation.check();
    await recoveryForm.locator("#saveRecoveryAuthnCodesBtn").click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
    await expect(form).toHaveCount(0);
    const userId = userUrl.split("/").at(-1);
    if (!userId) throw new Error("Keycloak returned an invalid user URL.");
    const mfaEventResponse = await request.get(
      "http://127.0.0.1:8080/admin/realms/data-platform/events",
      {
        headers,
        params: { type: "UPDATE_TOTP", user: userId, max: "20" },
      },
    );
    expect(mfaEventResponse.status()).toBe(200);
    const mfaEvents: unknown = await mfaEventResponse.json();
    if (!Array.isArray(mfaEvents)) {
      throw new Error("Keycloak returned an invalid MFA audit-event list.");
    }
    expect(
      mfaEvents.some(
        (event: unknown) =>
          typeof event === "object" &&
          event !== null &&
          "type" in event &&
          event.type === "UPDATE_TOTP" &&
          "userId" in event &&
          event.userId === userId,
      ),
    ).toBe(true);
    await expect
      .poll(() => hasMfaSecurityNotification(request, `${name}@example.test`), {
        timeout: 20_000,
      })
      .toBe(true);
    expect(JSON.stringify(mfaEvents)).not.toContain(secret);
    expect(JSON.stringify(mfaEvents)).not.toContain(recoveryCode);
    const enrolledCredentialsResponse = await request.get(
      `${userUrl}/credentials`,
      { headers },
    );
    expect(enrolledCredentialsResponse.status()).toBe(200);
    const enrolledCredentials: unknown =
      await enrolledCredentialsResponse.json();
    if (!Array.isArray(enrolledCredentials)) {
      throw new Error("Keycloak returned an invalid enrolled credential list.");
    }
    const enrolledCredentialTypes = enrolledCredentials.flatMap(
      (credential: unknown) =>
        typeof credential === "object" &&
        credential !== null &&
        "type" in credential &&
        typeof credential.type === "string"
          ? [credential.type]
          : [],
    );
    expect(enrolledCredentialTypes).toEqual(
      expect.arrayContaining(["otp", "recovery-authn-codes"]),
    );
    const completedCounter = Math.floor(Date.now() / 30_000);

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await expect(page.getByLabel("Email address or username")).toBeVisible();
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#kc-otp-login-form")).toBeVisible();
    await expectSingleColumn(page);
    if (captureMatrix) await captureMfaMatrix(page, "totp-challenge");
    await expect
      .poll(() => Math.floor(Date.now() / 30_000), { timeout: 35_000 })
      .not.toBe(completedCounter);
    await expect
      .poll(() => Date.now() % 30_000 < 18_000, { timeout: 30_000 })
      .toBe(true);
    const challengeCode = totp(secret);
    const invalidChallengeCode = `${(Number(challengeCode[0]) + 1) % 10}${challengeCode.slice(1)}`;
    const otpDigits = page.locator("[data-otp-digit]");
    await otpDigits.first().fill(invalidChallengeCode);
    await page.getByRole("button", { name: "Verify", exact: true }).click();
    await expect(page.locator("#kc-otp-login-form")).toBeVisible();
    await expect(page.locator("#input-error-totp[role='alert']")).toBeVisible();
    await expect(otpDigits.first()).toHaveAttribute("aria-invalid", "true");
    await expect(otpDigits.first()).toHaveAttribute(
      "aria-describedby",
      /input-error-totp/,
    );
    const challengeErrorAccessibility = await new AxeBuilder({ page })
      .include("#kc-content")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(challengeErrorAccessibility.violations).toEqual([]);
    await expect
      .poll(() => Date.now() % 30_000 < 18_000, { timeout: 30_000 })
      .toBe(true);
    const currentChallengeCode = totp(secret);
    await otpDigits.first().fill(currentChallengeCode);
    await expect(page.locator("#otp")).toHaveValue(currentChallengeCode);
    for (const [index, digit] of currentChallengeCode.split("").entries()) {
      await expect(otpDigits.nth(index)).toHaveValue(digit);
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
    const recoveryCodeField = page.getByLabel("Recovery code #1");
    const invalidRecoveryCode = `${(Number(recoveryCode[0]) + 1) % 10}${recoveryCode.slice(1)}`;
    await recoveryCodeField.fill(invalidRecoveryCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(recoveryCodeField).toHaveAttribute("aria-invalid", "true");
    await expect(recoveryCodeField).toHaveAttribute(
      "aria-describedby",
      /input-error-recoveryCodeInput/,
    );
    await expect(page.locator("#input-error-recoveryCodeInput")).toContainText(
      "Invalid recovery authentication code",
    );
    const recoveryErrorAccessibility = await new AxeBuilder({ page })
      .include("#kc-content")
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(recoveryErrorAccessibility.violations).toEqual([]);
    await recoveryCodeField.fill(recoveryCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Try another way" }).click();
    await page
      .getByText("Recovery Authentication Code", { exact: true })
      .click();
    const consumedCodeField = page.getByLabel(/Recovery code #\d+/);
    await consumedCodeField.fill(recoveryCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(consumedCodeField).toHaveAttribute("aria-invalid", "true");

    const repositoryRoot = path.resolve(process.cwd(), "../..");
    const recoveryCase = `E2E-${randomBytes(6).toString("hex")}`;
    const recoveryResult = await execFileAsync(
      "uv",
      [
        "run",
        "--quiet",
        "python",
        "infrastructure/keycloak/recover_lost_mfa.py",
        "--username",
        name,
        "--case-reference",
        recoveryCase,
        "--identity-verified",
        "--recovery-authorized",
      ],
      { cwd: repositoryRoot, timeout: 60_000, encoding: "utf8" },
    );
    const recoveryAudit: unknown = JSON.parse(recoveryResult.stdout);
    expect(recoveryAudit).toMatchObject({
      event: "mfa_recovery.completed",
      case_reference: recoveryCase,
      target_username: name,
      required_actions: ["CONFIGURE_TOTP", "CONFIGURE_RECOVERY_AUTHN_CODES"],
    });

    const recoveredUserResponse = await request.get(userUrl, { headers });
    expect(recoveredUserResponse.status()).toBe(200);
    const recoveredUser: unknown = await recoveredUserResponse.json();
    expect(recoveredUser).toMatchObject({
      enabled: true,
      emailVerified: true,
      requiredActions: expect.arrayContaining([
        "CONFIGURE_TOTP",
        "CONFIGURE_RECOVERY_AUTHN_CODES",
      ]),
    });
    const recoveredCredentialsResponse = await request.get(
      `${userUrl}/credentials`,
      { headers },
    );
    expect(recoveredCredentialsResponse.status()).toBe(200);
    const recoveredCredentials: unknown =
      await recoveredCredentialsResponse.json();
    if (!Array.isArray(recoveredCredentials)) {
      throw new Error(
        "Keycloak returned an invalid recovered credential list.",
      );
    }
    expect(
      recoveredCredentials.some(
        (credential: unknown) =>
          typeof credential === "object" &&
          credential !== null &&
          "type" in credential &&
          (credential.type === "otp" ||
            credential.type === "recovery-authn-codes"),
      ),
    ).toBe(false);

    const realmConfigResponse = await request.get(
      "http://127.0.0.1:8080/admin/realms/data-platform",
      { headers },
    );
    expect(realmConfigResponse.status()).toBe(200);
    const realmConfig: unknown = await realmConfigResponse.json();
    expect(realmConfig).toMatchObject({
      adminEventsEnabled: true,
      adminEventsDetailsEnabled: false,
    });
    const adminEventsResponse = await request.get(
      "http://127.0.0.1:8080/admin/realms/data-platform/admin-events",
      { headers, params: { resourcePath: `users/${userId}`, max: "50" } },
    );
    expect(adminEventsResponse.status()).toBe(200);
    const adminEvents: unknown = await adminEventsResponse.json();
    if (!Array.isArray(adminEvents)) {
      throw new Error("Keycloak returned an invalid MFA recovery audit list.");
    }
    expect(
      adminEvents.some(
        (event: unknown) =>
          typeof event === "object" &&
          event !== null &&
          "operationType" in event &&
          event.operationType === "UPDATE" &&
          "resourcePath" in event &&
          event.resourcePath === `users/${userId}`,
      ),
    ).toBe(true);
    expect(JSON.stringify(adminEvents)).not.toContain(secret);
    expect(JSON.stringify(adminEvents)).not.toContain(recoveryCode);

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    const configureTotp = async () => {
      const reenrollmentForm = page.locator("#kc-totp-settings-form");
      await expect(reenrollmentForm).toBeVisible({ timeout: 10_000 });
      await page.getByRole("link", { name: "Use a setup key instead" }).click();
      const newSecret = await page.locator("#kc-totp-secret-key").innerText();
      await page.locator("#kc-totp-secret-key").evaluate((element) => {
        element.textContent = "";
      });
      await reenrollmentForm
        .locator('input[name="totp"]')
        .fill(totp(newSecret));
      await reenrollmentForm
        .locator('input[name="userLabel"]')
        .fill("Recovered test authenticator");
      await reenrollmentForm
        .getByRole("button", { name: "Complete setup" })
        .click();
      return newSecret;
    };
    const configureRecoveryCodes = async () => {
      const reissuedCodesForm = page.locator(
        "#kc-recovery-codes-settings-form",
      );
      await expect(reissuedCodesForm).toBeVisible({ timeout: 10_000 });
      const newRecoveryCode = (
        await page.locator("#kc-recovery-codes-list li").first().innerText()
      )
        .replace(/\s/g, "")
        .replace(/^[0-9]+:/, "");
      await page.locator("#kc-recovery-codes-list").evaluate((element) => {
        element.textContent = "";
      });
      await reissuedCodesForm
        .locator("#kcRecoveryCodesConfirmationCheck")
        .check();
      await reissuedCodesForm.locator("#saveRecoveryAuthnCodesBtn").click();
      return newRecoveryCode;
    };
    await expect(
      page
        .locator("#kc-totp-settings-form, #kc-recovery-codes-settings-form")
        .first(),
    ).toBeVisible({ timeout: 10_000 });
    let newSecret: string;
    let newRecoveryCode: string;
    if (await page.locator("#kc-recovery-codes-settings-form").isVisible()) {
      newRecoveryCode = await configureRecoveryCodes();
      newSecret = await configureTotp();
    } else {
      newSecret = await configureTotp();
      newRecoveryCode = await configureRecoveryCodes();
    }
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#kc-otp-login-form")).toBeVisible();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect
        .poll(() => Date.now() % 30_000 < 10_000, { timeout: 35_000 })
        .toBe(true);
      const newChallengeCode = totp(newSecret);
      await page.locator("[data-otp-digit]").first().fill(newChallengeCode);
      await page.getByRole("button", { name: "Verify", exact: true }).click();
      await page.waitForLoadState("domcontentloaded");
      if (completedDashboardUrl(new URL(page.url()), dashboardOrigin)) break;
      await expect(page.locator("#input-error-totp")).toBeVisible();
    }
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByLabel("Email address or username").fill(name);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("button", { name: "Try another way" }).click();
    await page
      .getByText("Recovery Authentication Code", { exact: true })
      .click();
    await page.getByLabel("Recovery code #1").fill(newRecoveryCode);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(
      (url) => completedDashboardUrl(url, dashboardOrigin),
      { timeout: 20_000 },
    );
    const activeRefreshStatus = await page.evaluate(async () => {
      const response = await fetch("/api/auth/refresh", { method: "POST" });
      return response.status;
    });
    expect(activeRefreshStatus).toBe(200);

    const secondRecoveryCase = `E2E-${randomBytes(6).toString("hex")}`;
    await execFileAsync(
      "uv",
      [
        "run",
        "--quiet",
        "python",
        "infrastructure/keycloak/recover_lost_mfa.py",
        "--username",
        name,
        "--case-reference",
        secondRecoveryCase,
        "--identity-verified",
        "--recovery-authorized",
      ],
      { cwd: repositoryRoot, timeout: 60_000, encoding: "utf8" },
    );
    const revokedRefreshStatus = await page.evaluate(async () => {
      const response = await fetch("/api/auth/refresh", { method: "POST" });
      return response.status;
    });
    expect(revokedRefreshStatus).toBe(401);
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
    if (noMfaUserUrl) {
      const noMfaRemoved = await request.delete(noMfaUserUrl, {
        headers: { Authorization: `Bearer ${cleanupTokenBody.access_token}` },
      });
      expect(noMfaRemoved.status()).toBe(204);
    }
  }
});
