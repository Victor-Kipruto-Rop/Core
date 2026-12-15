import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ trace: "off", screenshot: "off" });

test("real dependency outage appears in authenticated dashboard and recovers", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.CORE_E2E_ISOLATED_FAULT_INJECTION !== "1" ||
      !process.env.CORE_KEYCLOAK_E2E_URL ||
      !process.env.CORE_KEYCLOAK_TEST_USERNAME ||
      !process.env.CORE_KEYCLOAK_TEST_PASSWORD,
    "Requires an isolated Compose stack, fault-injection opt-in, and disposable Keycloak credentials.",
  );
  test.setTimeout(180_000);
  await page.goto(process.env.CORE_KEYCLOAK_E2E_URL!);
  await page
    .getByLabel("Email address or username")
    .fill(process.env.CORE_KEYCLOAK_TEST_USERNAME!);
  await page
    .locator('input[name="password"]')
    .fill(process.env.CORE_KEYCLOAK_TEST_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/overview/);
  await expect(
    page.getByText("Platform dependencies are healthy."),
  ).toBeVisible({ timeout: 20_000 });
  await page.screenshot({
    path: "../../docs/frontend/screenshots/phase01-healthy-desktop.png",
    fullPage: true,
  });
  execFileSync("docker", ["compose", "stop", "qdrant"], {
    cwd: "../..",
    timeout: 30_000,
  });
  try {
    await expect
      .poll(
        async () =>
          (await request.get("http://localhost:8000/health/ready")).status(),
        { timeout: 20_000 },
      )
      .toBe(503);
    await page.getByRole("button", { name: "Retry readiness check" }).click();
    await expect(
      page.getByText("Platform dependencies are degraded."),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/qdrant:/)).toBeVisible();
    for (const [width, name] of [
      [1440, "desktop"],
      [390, "mobile"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: `../../docs/frontend/screenshots/phase01-degraded-${name}.png`,
        fullPage: true,
      });
    }
  } finally {
    execFileSync("docker", ["compose", "start", "qdrant"], {
      cwd: "../..",
      timeout: 30_000,
    });
  }
  await expect
    .poll(
      async () =>
        (await request.get("http://localhost:8000/health/ready")).status(),
      { timeout: 30_000 },
    )
    .toBe(200);
  await page.getByRole("button", { name: "Retry readiness check" }).click();
  await expect(
    page.getByText("Platform dependencies are healthy."),
  ).toBeVisible({ timeout: 20_000 });
});
