import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;

test("authentication recovery starts with its heading and no decorative icon", async ({
  page,
}) => {
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for the local dashboard.");

  await page.goto(
    new URL("/auth/error?reason=restart_cookie", loginUrl).toString(),
  );
  const error = page.locator(".auth-error");
  const heading = error.getByRole("heading", { name: "Restart your sign-in" });
  await expect(heading).toBeVisible();
  await expect(
    error.locator(".auth-error-icon, [aria-hidden='true'] > svg"),
  ).toHaveCount(0);
  await expect(error.locator(":scope > :first-child")).toHaveAttribute(
    "id",
    "auth-title",
  );
  await expect(
    page.getByRole("link", { name: "Restart sign-in" }),
  ).toBeVisible();
});

test("live Keycloak login renders and keeps real form controls usable", async ({
  page,
}) => {
  test.skip(
    !loginUrl,
    "Set CORE_KEYCLOAK_E2E_URL for the local Keycloak login flow.",
  );

  await page.setViewportSize({ width: 1538, height: 832 });
  await page.goto(loginUrl!);
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({
    path: "../../docs/frontend/screenshots/core-keycloak-login-dark.png",
    fullPage: true,
  });
  const loginAccessibility = await new AxeBuilder({ page })
    .include("#kc-content")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(loginAccessibility.violations).toEqual([]);
  await expect(page.getByLabel("Email address or username")).toBeVisible();
  const password = page.locator('input[name="password"]');
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveAttribute("placeholder", "Enter your password");

  const iconLayout = await page.evaluate(() => {
    const centered = (container: Element, icon: Element) => {
      const outer = container.getBoundingClientRect();
      const inner = icon.getBoundingClientRect();
      return (
        Math.abs(inner.left + inner.width / 2 - outer.left - outer.width / 2) <=
          1 &&
        Math.abs(inner.top + inner.height / 2 - outer.top - outer.height / 2) <=
          1
      );
    };
    const theme = document.querySelector(".core-theme-track");
    const themeIcon = document.querySelector(
      '.core-theme-toggle[data-theme-preference="dark"] .core-theme-moon',
    );
    const eye = document.querySelector(".pf-v5-c-input-group .pf-m-control");
    const eyeIcon = eye?.querySelector("i");
    const nodes = [...document.querySelectorAll(".core-node")];
    return {
      themeCentered: !!theme && !!themeIcon && centered(theme, themeIcon),
      themeTransparent:
        !!theme &&
        getComputedStyle(theme).backgroundColor === "rgba(0, 0, 0, 0)",
      eyeCentered: !!eye && !!eyeIcon && centered(eye, eyeIcon),
      eyeTransparent:
        !!eye && getComputedStyle(eye).backgroundColor === "rgba(0, 0, 0, 0)",
      nodes: nodes.map((node) => {
        const tile = node.querySelector("rect");
        const icon = node.querySelector("svg");
        const centeredInSvgSlot =
          !!tile &&
          !!icon &&
          Number(icon.getAttribute("x")) +
            Number(icon.getAttribute("width")) / 2 ===
            Number(tile.getAttribute("x")) +
              Number(tile.getAttribute("width")) / 2 &&
          Number(icon.getAttribute("y")) +
            Number(icon.getAttribute("height")) / 2 ===
            Number(tile.getAttribute("y")) +
              Number(tile.getAttribute("height")) / 2;
        return {
          centered: centeredInSvgSlot,
          surfaceHidden:
            !!tile &&
            getComputedStyle(tile).fill === "none" &&
            getComputedStyle(tile).stroke === "none",
        };
      }),
    };
  });
  expect(iconLayout.themeCentered).toBe(true);
  expect(iconLayout.themeTransparent).toBe(true);
  expect(iconLayout.eyeCentered).toBe(true);
  expect(iconLayout.eyeTransparent).toBe(true);
  expect(iconLayout.nodes).toHaveLength(10);

  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Email address or username")).toBeFocused();
  await expect(page.getByLabel("Email address or username")).toHaveAttribute(
    "required",
    "",
  );

  await expect(
    page.getByRole("link", { name: "Forgot password?" }),
  ).toHaveAttribute("href", /login-actions\/reset-credentials/);
  await expect(
    page.getByRole("link", { name: "Create workspace account" }),
  ).toHaveAttribute("href", /login-actions\/registration/);

  const providers = page.locator("#kc-social-providers a");
  const aliases = await providers.evaluateAll((links) =>
    links.map((link) => link.id.replace("social-", "")),
  );
  expect(aliases).toEqual(
    aliases.filter((alias) => alias === "google" || alias === "github"),
  );
  expect(new Set(aliases).size).toBe(aliases.length);
  expect(aliases.length).toBeLessThanOrEqual(2);
  for (const provider of await providers.all()) {
    await expect(provider).toHaveAttribute(
      "href",
      /\/broker\/(google|github)\/login/,
    );
  }

  const themeToggle = page.locator("[data-theme-toggle]");
  await themeToggle.click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/light/);

  for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 832 });
    await expect(
      page.getByRole("heading", { name: "Welcome back" }),
    ).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow, `horizontal overflow at ${width}px`).toBe(
      false,
    );
    if (width === 390) {
      await page.screenshot({
        path: "../../docs/frontend/screenshots/core-keycloak-login-light-mobile.png",
        fullPage: true,
      });
    }
  }
});

test("live login rejects an invalid password without losing the identifier", async ({
  page,
}) => {
  test.skip(
    !loginUrl,
    "Set CORE_KEYCLOAK_E2E_URL for the local Keycloak login flow.",
  );

  await page.goto(loginUrl!);
  await page
    .getByLabel("Email address or username")
    .fill("nobody@example.test");
  await page.locator('input[name="password"]').fill("DefinitelyInvalid123");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByLabel("Email address or username")).toHaveValue(
    "nobody@example.test",
  );
  await expect(page.locator('input[name="password"]')).toHaveAttribute(
    "type",
    "password",
  );
  await expect(page).toHaveURL(/login-actions\/authenticate/);
});

test("live registration and recovery fields use the shared textbox layout", async ({
  page,
}) => {
  test.skip(
    !loginUrl,
    "Set CORE_KEYCLOAK_E2E_URL for the local Keycloak login flow.",
  );

  await page.setViewportSize({ width: 1538, height: 832 });
  await page.goto(loginUrl!);
  await page.getByRole("link", { name: "Create workspace account" }).click();
  await expect(page.locator("#kc-register-form")).toBeVisible();
  await page.waitForTimeout(2000);
  await page.screenshot({
    path: "../../docs/frontend/screenshots/core-keycloak-registration-dark.png",
    fullPage: true,
  });
  const registrationAccessibility = await new AxeBuilder({ page })
    .include("#kc-register-form")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(registrationAccessibility.violations).toEqual([]);
  const placeholders = [
    ["firstName", "Enter your full name"],
    ["email", "name@company.com"],
    ["password", "Create a password"],
  ] as const;
  for (const [name, placeholder] of placeholders) {
    const field = page.locator(`#kc-register-form input[name="${name}"]`);
    await expect(field).toBeVisible();
    await expect(field).toHaveAttribute("placeholder", placeholder);
  }

  const password = page.locator('#kc-register-form input[name="password"]');
  const toggles = page.locator("#kc-register-form [data-password-toggle]");
  await expect(
    page.locator('#kc-register-form input[name="password-confirm"]'),
  ).toBeHidden();
  await expect(toggles).toHaveCount(1);
  await password.fill("ValidPassword123");
  await toggles.nth(0).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("ValidPassword123");

  for (const name of ["password"]) {
    const geometry = await page
      .locator(`#kc-register-form input[name="${name}"]`)
      .evaluate((input) => {
        const wrapper = input.closest(".pf-v5-c-input-group");
        const button = wrapper?.querySelector("[data-password-toggle]");
        if (!wrapper || !button) return null;
        const field = wrapper.getBoundingClientRect();
        const toggle = button.getBoundingClientRect();
        return {
          fieldWidth: field.width,
          fieldHeight: field.height,
          radius: getComputedStyle(wrapper).borderRadius,
          buttonInside: toggle.left > field.left && toggle.right < field.right,
          buttonCentered:
            Math.abs(
              toggle.y + toggle.height / 2 - (field.y + field.height / 2),
            ) < 1,
          buttonBorder: getComputedStyle(button).borderWidth,
        };
      });
    expect(geometry).toMatchObject({
      fieldHeight: 48,
      radius: "8px",
      buttonInside: true,
      buttonCentered: true,
      buttonBorder: "0px",
    });
    expect(geometry?.fieldWidth).toBeGreaterThan(300);
  }

  await page
    .locator('#kc-register-form input[name="firstName"]')
    .fill("Ada Lovelace");
  await page
    .locator('#kc-register-form input[name="email"]')
    .fill("ada@example.com");
  for (const width of [320, 390, 768, 1538]) {
    await page.setViewportSize({ width, height: 832 });
    await expect(password).toBeVisible();
    const overflows = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflows, `registration overflow at ${width}px`).toBe(false);
    if (width === 390) {
      await page.screenshot({
        path: "../../docs/frontend/screenshots/core-keycloak-registration-mobile.png",
        fullPage: true,
      });
    }
  }

  await page.goto(loginUrl!);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  const recovery = page.locator(
    '#kc-reset-password-form input[name="username"]',
  );
  await expect(recovery).toBeVisible();
  await page.waitForTimeout(800);
  await expect(recovery).toHaveAttribute(
    "placeholder",
    "Enter your email or username",
  );
  await expect(recovery.locator("xpath=..")).toHaveCSS("border-radius", "8px");
  await page.screenshot({
    path: "../../docs/frontend/screenshots/core-keycloak-recovery-dark.png",
    fullPage: true,
  });
});

test("workspace onboarding fields share the authentication textbox tokens", async ({
  page,
}) => {
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for the local dashboard.");
  await page.setViewportSize({ width: 1538, height: 832 });
  await page.goto(new URL("/workspaces/new", loginUrl).toString());
  const form = page.locator(".workspace-form");
  await expect(form).toBeVisible();
  const name = form.getByRole("textbox", { name: "Workspace name" });
  await expect(name).toHaveAttribute("placeholder", "Enter workspace name");
  await expect(name).toHaveCSS("border-radius", "8px");
  await expect(name).toHaveCSS("min-height", "48px");
  await expect(name).toHaveCSS("background-color", "rgb(30, 30, 32)");
  await page.screenshot({
    path: "../../docs/frontend/screenshots/core-workspace-fields-dark.png",
    fullPage: true,
  });

  await name.fill("Research Data");
  await expect(
    form.getByRole("textbox", { name: "Workspace URL slug" }),
  ).toHaveValue("research-data");
  await page.setViewportSize({ width: 390, height: 832 });
  await expect(name).toHaveCSS("min-height", "50px");
  await expect(name).toHaveCSS("font-size", "16px");
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
});
