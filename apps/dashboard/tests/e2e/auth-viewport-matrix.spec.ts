import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectSingleColumn } from "./auth-layout-assertions";

const widths = [320, 360, 390, 430, 768, 1024, 1440, 1920] as const;
const pages = ["login", "registration", "recovery"] as const;

for (const authPage of pages) {
  for (const theme of ["dark", "light"] as const) {
    test(`${authPage} ${theme} meets the viewport matrix`, async ({
      page,
    }, testInfo) => {
      const loginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
      test.skip(
        !loginUrl,
        "Set CORE_KEYCLOAK_E2E_URL for the live local realm.",
      );
      test.skip(
        testInfo.project.name !== "chromium",
        "Capture one Chromium matrix.",
      );
      test.setTimeout(180_000);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await page.context().clearCookies();
        await page.goto(loginUrl!);
        if (authPage === "registration") {
          await page
            .getByRole("link", { name: "Create workspace account" })
            .click();
        } else if (authPage === "recovery") {
          await page.getByRole("link", { name: "Forgot password?" }).click();
        }

        const toggle = page.locator("[data-theme-toggle]");
        await expect(toggle).toBeVisible();
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if ((await toggle.getAttribute("data-theme-preference")) === theme) {
            break;
          }
          await toggle.click();
        }
        await expect(toggle).toHaveAttribute("data-theme-preference", theme);
        await expect(page.locator("html")).toHaveClass(new RegExp(theme));
        await expect(page.locator(".core-auth-content")).toHaveCSS(
          "opacity",
          "1",
        );

        await expectSingleColumn(page);

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow, `${authPage} ${theme} ${width}px overflow`).toBe(
          false,
        );

        const accessibility = await new AxeBuilder({ page })
          .include("#kc-content")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          accessibility.violations,
          `${authPage} ${theme} ${width}px accessibility`,
        ).toEqual([]);

        await page.screenshot({
          path: `../../docs/authentication/screenshots/${authPage}-${theme}-${width}.png`,
          fullPage: true,
        });
      }
    });
  }
}
