import { expect, test } from "@playwright/test";
import { expectSingleColumn } from "./auth-layout-assertions";

test("dashboard verification and error recovery use one responsive form column", async ({
  page,
}) => {
  for (const route of [
    "/auth/verify",
    "/auth/error?reason=restart_cookie",
    "/auth/error?reason=provider_unavailable",
  ]) {
    await page.goto(route);
    await expect(page.locator(".auth-theme-toggle")).toBeVisible();
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 832 });
      await expectSingleColumn(page, false);
      await expect(page.locator(".auth-submit")).toBeVisible();
    }
  }
});
