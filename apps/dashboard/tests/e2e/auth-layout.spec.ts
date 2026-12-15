import { expect, test } from "@playwright/test";

const authPages = [
  {
    path: "/",
    heading: "Welcome back",
  },
  {
    path: "/auth/verify",
    heading: "Verify your email",
  },
  {
    path: "/auth/error?reason=invalid_transaction",
    heading: "We couldn't complete your sign-in",
  },
] as const;

const viewports = [
  { width: 320, height: 760 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
  { width: 1024, height: 900 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

test("dashboard authentication pages use one column and a full-width header", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await page.route("**/api/backend/auth/me", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "AUTHENTICATION_REQUIRED",
          message: "Please sign in.",
        },
      }),
    }),
  );

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const authPage of authPages) {
      await page.goto(authPage.path);
      await expect(
        page.getByRole("heading", { name: authPage.heading }),
      ).toBeVisible();
      await expect(page.locator(".auth-visual")).toHaveCount(0);

      const layout = await page.locator(".auth-shell").evaluate((shell) => {
        const panel = shell.querySelector(".auth-panel");
        const form = shell.querySelector(".auth-form");
        const header = shell.querySelector(".auth-header");
        const brand = shell.querySelector(".auth-brand");
        const themeToggle = shell.querySelector(".auth-theme-toggle");
        if (!panel || !form || !header || !brand || !themeToggle) {
          throw new Error("Authentication content is missing.");
        }

        const panelBounds = panel.getBoundingClientRect();
        const formBounds = form.getBoundingClientRect();
        const headerBounds = header.getBoundingClientRect();
        const brandBounds = brand.getBoundingClientRect();
        const themeToggleBounds = themeToggle.getBoundingClientRect();

        return {
          columns: getComputedStyle(shell)
            .gridTemplateColumns.trim()
            .split(/\s+/).length,
          childCount: shell.children.length,
          panelCenter: panelBounds.left + panelBounds.width / 2,
          panelWidth: panelBounds.width,
          formCenter: formBounds.left + formBounds.width / 2,
          headerLeft: headerBounds.left,
          headerRight: headerBounds.right,
          headerTop: headerBounds.top,
          brandLeft: brandBounds.left,
          themeToggleRight: themeToggleBounds.right,
          viewportCenter: window.innerWidth / 2,
          viewportWidth: window.innerWidth,
          hasOverflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });

      expect(layout.columns).toBe(1);
      expect(layout.childCount).toBe(1);
      expect(layout.panelWidth).toBeCloseTo(layout.viewportWidth, 0);
      expect(layout.panelCenter).toBeCloseTo(layout.viewportCenter, 0);
      expect(layout.formCenter).toBeCloseTo(layout.viewportCenter, 0);
      expect(layout.headerLeft).toBeLessThanOrEqual(64);
      expect(layout.headerRight).toBeGreaterThanOrEqual(
        layout.viewportWidth - 64,
      );
      expect(layout.headerTop).toBeLessThanOrEqual(40);
      expect(layout.brandLeft).toBeLessThanOrEqual(64);
      expect(layout.themeToggleRight).toBeGreaterThanOrEqual(
        layout.viewportWidth - 64,
      );
      expect(layout.hasOverflow).toBe(false);
    }
  }
});
