import { expect, test } from "@playwright/test";

test.setTimeout(90_000);

test("demonstration resources stay isolated by workspace and survive navigation", async ({
  page,
}) => {
  await page.goto("/demo/data-sources");
  await expect(page.getByRole("note")).toContainText(
    "All data and actions are simulated",
  );
  await page.getByRole("button", { name: /New data source/i }).click();
  const wizard = page.getByRole("dialog");
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByLabel("Source name").fill("Browser source");
  await wizard
    .getByLabel("Endpoint URL")
    .fill("https://example.invalid/orders");
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByLabel("Scenario").selectOption("failure");
  await wizard.getByRole("button", { name: "Run demonstration test" }).click();
  await expect(wizard.getByRole("status")).toContainText("failed");
  await wizard.getByLabel("Scenario").selectOption("success");
  await wizard.getByRole("button", { name: "Run demonstration test" }).click();
  await expect(wizard.getByRole("status")).toContainText("success");
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard.getByRole("button", { name: "Continue" }).click();
  await wizard
    .getByRole("button", { name: "Create demonstration source" })
    .click();
  await expect(page.getByRole("table")).toContainText("Browser source");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("table")).toContainText("Browser source");
  await page.getByLabel("Workspace", { exact: true }).selectOption("research");
  await expect(page.getByText("Browser source")).toHaveCount(0);
  await page.getByLabel("Workspace", { exact: true }).selectOption("northstar");
  await expect(page.getByRole("table")).toContainText("Browser source");
});

test("search, theme and navigation work in the demonstration", async ({
  page,
}) => {
  await page.goto("/demo/overview");
  await page
    .getByRole("button", { name: /Search pages and resources/i })
    .click();
  const search = page.getByPlaceholder("Search pages and resources");
  await expect(search).toBeVisible();
  await search.fill("knowledge bases");
  await page.getByRole("button", { name: /Knowledge Bases Page/i }).click();
  await expect(
    page.getByRole("heading", { name: "Knowledge Bases", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Toggle theme" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
});

test("captures the demonstration in both themes and mobile layout", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo/overview");
  await expect(
    page.getByRole("heading", { name: "Workspace Overview" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Workspace activity over 7 days" }),
  ).toBeVisible();
  await page.screenshot({
    path: "../../docs/frontend/screenshots/demo-dark-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Toggle theme" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await page.screenshot({
    path: "../../docs/frontend/screenshots/demo-light-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Open navigation" }).click();
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
  await expect(
    page.getByRole("navigation", { name: "Demonstration navigation" }),
  ).toBeVisible();
  await expect(page.locator(".demo-sidebar")).toHaveCSS(
    "transform",
    "matrix(1, 0, 0, 1, 0, 0)",
  );
  await page.screenshot({
    path: "../../docs/frontend/screenshots/demo-light-mobile.png",
    fullPage: false,
  });
  expect(pageErrors).toEqual([]);
});

test("simulated failure creates related alert and log records", async ({
  page,
}) => {
  await page.goto("/demo/pipelines");
  await page.getByRole("button", { name: "Fail demo" }).click();
  await expect(page.getByText("Simulated pipeline run failed.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Demonstration navigation" })
    .getByRole("link", { name: "Alerts" })
    .click();
  await expect(page.getByRole("table")).toContainText(
    "Orders to analytics failed",
  );
  await page
    .getByRole("navigation", { name: "Demonstration navigation" })
    .getByRole("link", { name: "Logs", exact: true })
    .click();
  await expect(page.getByRole("table")).toContainText(
    "Orders to analytics failed",
  );
});

test("all demonstration navigation routes render their own page", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/demo/overview");
  const links = page
    .getByRole("navigation", { name: "Demonstration navigation" })
    .getByRole("link");
  const count = await links.count();
  for (let index = 0; index < count; index++) {
    const label = (await links.nth(index).textContent())?.trim() ?? "";
    await links.nth(index).click();
    await expect(
      page
        .getByRole("heading", {
          level: 1,
          name: label === "Overview" ? "Workspace Overview" : label,
          exact: true,
        })
        .first(),
    ).toBeVisible();
  }
});
