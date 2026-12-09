import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const keycloakLoginUrl = process.env.CORE_KEYCLOAK_E2E_URL;
const privacyMode = process.env.CORE_E2E_LEGAL_MODE ?? "draft";

test("public legal routes show unpublished status without authentication", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const overview = await page.goto("/legal", { timeout: 60_000 });
  expect(overview?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Legal information" }),
  ).toBeVisible();
  for (const [path, title] of [
    ["/privacy", "Privacy Policy"],
    ["/terms", "Terms of Service"],
  ] as const) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: title, level: 1 }),
    ).toBeVisible();
    const pageTitle = await page.title();
    expect(pageTitle).toBe(
      path === "/privacy"
        ? privacyMode === "status"
          ? "Privacy Policy | Core"
          : "Privacy Policy draft | Core"
        : "Terms of Service | Core",
    );
    await expect(
      page.getByText("Not published", { exact: true }),
    ).toBeVisible();
    if (path === "/privacy" && privacyMode === "draft") {
      await expect(
        page.getByRole("heading", {
          name: "Draft only. Not approved or effective.",
        }),
      ).toBeVisible();
      await expect(
        page.getByText(/Version 1\.0\.0 draft · Updated December 8, 2026/),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "28. Contact us" }),
      ).toBeVisible();
      await expect(page.getByText(/\[[^\]]+\]/)).toHaveCount(0);
      await expect(
        page.getByText(
          "Pending owner verification; no public privacy email is verified",
        ),
      ).toBeVisible();
    } else if (path === "/privacy") {
      await expect(
        page.getByText(
          "Core has not published an approved Privacy Policy. No document version or effective date is available for acceptance.",
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "28. Contact us" }),
      ).toHaveCount(0);
    }
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      /noindex/,
    );
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/api/auth/login?returnTo=%2F",
    );
    await page
      .getByRole("link", { name: "Before publication" })
      .first()
      .click();
    await expect(page).toHaveURL(/#before-publication$/);
    await expect(
      page.getByRole("heading", { name: "Before publication" }),
    ).toBeVisible();
  }
  await page.getByRole("link", { name: "Legal", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Legal information" }),
  ).toBeVisible();
});

test("legal pages remain readable in dark and light mobile layouts", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/privacy");
  await page.screenshot({
    path: "../../docs/legal/screenshots/privacy-draft-preview-desktop-dark.png",
    fullPage: true,
  });
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);

  const themeToggle = page.getByRole("button", { name: /Current theme: dark/ });
  await expect(themeToggle).toBeEnabled({ timeout: 60_000 });
  await themeToggle.click();
  await expect(page.locator("html")).toHaveClass(/light/);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(
      page.getByRole("heading", {
        name: "Privacy Policy",
        level: 1,
        exact: true,
      }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    if (width === 390) {
      await page.locator(".legal-mobile-contents summary").click();
      await expect(
        page.locator(".legal-mobile-contents a[href='#before-publication']"),
      ).toBeVisible();
      await page.screenshot({
        path: "../../docs/legal/screenshots/privacy-draft-preview-mobile-light.png",
        fullPage: false,
      });
    }
  }
});

test("Keycloak footer opens the dashboard legal routes without leaving the form", async ({
  page,
  context,
}) => {
  test.skip(
    !keycloakLoginUrl,
    "Set CORE_KEYCLOAK_E2E_URL for the local realm.",
  );

  await context.route(/\/(?:privacy|terms)(?:\?.*)?$/, (route) => {
    const url = new URL(route.request().url());
    url.host = `127.0.0.1:${process.env.CORE_E2E_PORT ?? "3100"}`;
    return route.continue({ url: url.toString() });
  });
  await page.goto(keycloakLoginUrl!);
  for (const [label, path] of [
    ["Privacy", "/privacy"],
    ["Terms", "/terms"],
  ] as const) {
    const link = page.locator(".core-auth-footer-links").getByRole("link", {
      name: label,
    });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    const href = await link.getAttribute("href");
    expect(href).not.toBeNull();
    expect(new URL(href!, page.url()).pathname).toBe(path);
    const popupPromise = page.waitForEvent("popup");
    await link.click();
    const popup = await popupPromise;
    await expect(
      popup.getByRole("heading", {
        level: 1,
        name: label === "Privacy" ? "Privacy Policy" : "Terms of Service",
      }),
    ).toBeVisible();
    await popup.close();
  }
});
