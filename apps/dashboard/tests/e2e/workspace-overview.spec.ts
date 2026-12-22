import { expect, test, type Page } from "@playwright/test";

const workspace = {
  id: "overview-test",
  name: "Commerce analytics",
  slug: "commerce",
  description: null,
  status: "active",
  settings: {},
};

async function useOverviewFixture(page: Page, canRead: boolean) {
  let fetched = 0;
  const requests = new Set<string>();
  await page.route("**/api/backend/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(
      "/api/backend/".length,
    );
    requests.add(path);
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "auth/me") return reply({ display_name: "Fixture analyst" });
    if (path === "workspaces") return reply([workspace]);
    const scope = `workspaces/${workspace.id}`;
    if (path === `${scope}/context`)
      return reply({
        workspace_id: workspace.id,
        role: "member",
        onboarding_completed: true,
        permissions: canRead
          ? [
              "workspace.read",
              "datasets.read",
              "pipelines.read",
              "data_sources.read",
            ]
          : ["workspace.read"],
      });
    if (path === `${scope}/summary`) {
      fetched += 1;
      return reply({
        data_sources: canRead ? fetched : null,
        pipelines: canRead ? 1 : null,
        datasets: canRead ? 3 : null,
        pipeline_runs: canRead ? 1 : null,
        failed_runs: canRead ? 0 : null,
      });
    }
    if (path === `${scope}/knowledge-bases`)
      return route.fulfill({
        json: { items: [], total: 12, limit: 25, offset: 0 },
      });
    if (path === `${scope}/pipeline-runs`)
      return route.fulfill({
        json: {
          data: [
            {
              id: "run-alpha",
              pipeline_name: "Checkout import",
              status: "cancelled",
              created_at: "2026-12-20T12:00:00Z",
            },
          ],
          pagination: {
            page: 1,
            page_size: 25,
            total_items: 1,
            total_pages: 1,
          },
        },
      });
    if (path.endsWith("/notifications/stream"))
      return route.fulfill({
        contentType: "text/event-stream",
        body: ": ready\n\n",
      });
    if (path.endsWith("/notifications/unread-count"))
      return reply({ count: 0 });
    if (path.endsWith("/notifications"))
      return reply({ items: [], total: 0, offset: 0, limit: 5 });
    return route.fulfill({
      status: 404,
      json: { error: { message: "Unexpected resource" } },
    });
  });
  return requests;
}

test("overview uses scoped inventory and run status, refreshes, and keeps the phone layout inside the viewport", async ({
  page,
}) => {
  test.setTimeout(50_000);
  await useOverviewFixture(page, true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/w/commerce/overview");
  await expect(
    page.getByRole("heading", { name: "Overview", exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("link", { name: /Knowledge bases 12/ }),
  ).toHaveAttribute("href", "/w/commerce/knowledge-bases");
  const run = page.getByRole("complementary", { name: "Latest pipeline run" });
  await expect(run.getByText(/^cancelled$/i)).toBeVisible();
  await expect(run.getByRole("link", { name: "Inspect run" })).toHaveAttribute(
    "href",
    "/w/commerce/pipeline-runs/run-alpha",
  );
  await expect(page.getByRole("img", { name: /cancelled 1/ })).toBeVisible();
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Data sources 2 Registered sources/ }),
  ).toBeVisible();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
    await expect(run.getByRole("link", { name: "Inspect run" })).toBeVisible();
  }
});

test("restricted overview neither invents totals nor fetches restricted datasets, runs or audit data", async ({
  page,
}) => {
  test.setTimeout(50_000);
  const requests = await useOverviewFixture(page, false);
  await page.goto("/w/commerce/overview");
  await expect(
    page.getByRole("heading", { name: "Workspace at a glance" }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page
      .locator(".overview-inventory-grid")
      .getByText("Restricted", { exact: true }),
  ).toHaveCount(6);
  await expect(page.getByRole("link", { name: "Inspect run" })).toHaveCount(0);
  expect(
    [...requests].filter((path) =>
      /knowledge-bases|pipeline-runs|audit-logs/.test(path),
    ),
  ).toEqual([]);
});
