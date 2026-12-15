import { expect, test, type Page } from "@playwright/test";

const viewports = [320, 390, 768, 1024, 1440, 1920] as const;

async function expectSingleCenteredColumn(page: Page) {
  await expect(page.locator(".core-auth-shell")).toBeVisible();
  await expect(page.locator(".core-auth-visual")).toHaveCount(0);

  const layout = await page.locator(".core-auth-shell").evaluate((shell) => {
    const panel = shell.querySelector(".core-auth-panel");
    const content = shell.querySelector(".core-auth-content");
    const header = shell.querySelector(".core-auth-header");
    const brand = shell.querySelector(".core-brand");
    const themeToggle = shell.querySelector(".core-theme-toggle");
    const socialProviders = shell.querySelector(".core-auth-social ul");
    if (!panel || !content || !header || !brand || !themeToggle) {
      throw new Error("Keycloak authentication content is missing.");
    }

    const panelBounds = panel.getBoundingClientRect();
    const contentBounds = content.getBoundingClientRect();
    const headerBounds = header.getBoundingClientRect();
    const brandBounds = brand.getBoundingClientRect();
    const themeToggleBounds = themeToggle.getBoundingClientRect();
    return {
      columnCount: getComputedStyle(shell)
        .gridTemplateColumns.trim()
        .split(/\s+/).length,
      childCount: shell.children.length,
      panelWidth: panelBounds.width,
      contentWidth: contentBounds.width,
      panelCenter: panelBounds.left + panelBounds.width / 2,
      contentCenter: contentBounds.left + contentBounds.width / 2,
      viewportCenter: window.innerWidth / 2,
      viewportWidth: window.innerWidth,
      headerLeft: headerBounds.left,
      headerRight: headerBounds.right,
      headerTop: headerBounds.top,
      brandLeft: brandBounds.left,
      themeToggleRight: themeToggleBounds.right,
      socialColumnCount: socialProviders
        ? getComputedStyle(socialProviders)
            .gridTemplateColumns.trim()
            .split(/\s+/).length
        : 0,
      hasOverflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  expect(layout.columnCount).toBe(1);
  expect(layout.childCount).toBe(1);
  expect(layout.panelWidth).toBeCloseTo(layout.viewportWidth, 0);
  expect(layout.contentWidth).toBeLessThanOrEqual(400);
  expect(layout.panelCenter).toBeCloseTo(layout.viewportCenter, 0);
  expect(layout.contentCenter).toBeCloseTo(layout.viewportCenter, 0);
  expect(layout.headerLeft).toBeLessThanOrEqual(64);
  expect(layout.headerRight).toBeGreaterThanOrEqual(layout.viewportWidth - 64);
  expect(layout.headerTop).toBeLessThanOrEqual(40);
  expect(layout.brandLeft).toBeLessThanOrEqual(64);
  expect(layout.themeToggleRight).toBeGreaterThanOrEqual(
    layout.viewportWidth - 64,
  );
  expect(layout.socialColumnCount).toBeLessThanOrEqual(1);
  expect(layout.hasOverflow).toBe(false);
}

test("Keycloak login, registration, and recovery use one column and a full-width header", async ({
  page,
}) => {
  const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
  test.skip(!loginUrl, "Set CORE_KEYCLOAK_E2E_URL for local Keycloak.");
  test.setTimeout(180_000);

  for (const width of viewports) {
    await page.setViewportSize({ width, height: 900 });
    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await expect(page.locator("#kc-form-login")).toBeVisible();
    await expectSingleCenteredColumn(page);

    await page.getByRole("link", { name: "Create workspace account" }).click();
    await expect(page.locator("#kc-register-form")).toBeVisible();
    await expectSingleCenteredColumn(page);

    await page.context().clearCookies();
    await page.goto(loginUrl!);
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.locator("#kc-reset-password-form")).toBeVisible();
    await expectSingleCenteredColumn(page);
  }
});
