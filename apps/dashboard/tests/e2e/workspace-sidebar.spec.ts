import { expect, test } from "@playwright/test";
import type {
  Pipeline,
  PipelineSchedule,
  Workspace,
} from "../../src/lib/api/client";

const workspace = {
  id: "sidebar-fixture-workspace",
  slug: "sidebar-fixture",
  name: "Sidebar test workspace",
  description: null,
  status: "active",
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} satisfies Workspace;

const pipeline = {
  id: "orders",
  workspace_id: workspace.id,
  name: "Orders",
  description: null,
  status: "published",
  current_version_id: "version-one",
  published_version_id: "version-one",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} satisfies Pipeline;

const schedule = {
  id: "daily",
  pipeline_id: pipeline.id,
  schedule_type: "cron",
  cron_expression: "0 6 * * *",
  timezone: "Africa/Nairobi",
  enabled: true,
  start_at: null,
  end_at: null,
  next_run_at: null,
  last_run_at: null,
  misfire_policy: "skip",
  overlap_policy: "skip",
  max_catch_up: 3,
  skipped_occurrences: 0,
  execution_parameters: {},
} satisfies PipelineSchedule;

test("opens authorized sidebar records and scopes all requests to the chosen workspace", async ({
  page,
}, testInfo) => {
  const requests: string[] = [];
  await page.route("**/api/backend/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/backend/", "");
    requests.push(path);
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "auth/me") return reply({ display_name: "Sidebar analyst" });
    if (path === "workspaces") return reply([workspace]);
    const root = `workspaces/${workspace.id}`;
    if (path === `${root}/context`)
      return reply({
        workspace_id: workspace.id,
        role: "analyst",
        permissions: ["workspace.read", "pipelines.read", "api_keys.read"],
        onboarding_completed: true,
      });
    if (path.endsWith("/notifications/stream")) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": ready\n\n",
      });
    }
    if (path.endsWith("/notifications/unread-count"))
      return reply({ count: 0 });
    if (path.endsWith("/notifications"))
      return reply({ items: [], total: 0, limit: 5, offset: 0 });
    if (path === `${root}/summary`)
      return reply({
        data_sources: 0,
        pipelines: 1,
        datasets: 0,
        pipeline_runs: 0,
        failed_runs: 0,
      });
    if (path === `${root}/pipelines/orders`) return reply(pipeline);
    if (path === `${root}/pipelines/orders/schedules`) return reply([schedule]);
    if (path === `${root}/api-keys`)
      return reply([
        {
          id: "key-1",
          name: "Orders worker",
          key_prefix: "core_fixture",
          status: "active",
          permission_keys: ["pipelines.read"],
          expires_at: null,
          last_used_at: null,
        },
      ]);
    if (path === `${root}/pipelines` || path === `${root}/pipeline-runs`)
      return route.fulfill({
        json: {
          data: path.endsWith("/pipelines") ? [pipeline] : [],
          pagination: {
            page: 1,
            page_size: 25,
            total_items: 1,
            total_pages: 1,
          },
        },
      });
    return route.fulfill({
      status: 404,
      json: { error: { code: "RESOURCE_NOT_FOUND" } },
    });
  });

  await page.goto(`/w/${workspace.slug}/overview`);
  const sidebar = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(
    sidebar.getByRole("link", { name: "Overview", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    sidebar.getByRole("link", { name: "Onboarding", exact: true }),
  ).toHaveCount(0);
  await expect(
    sidebar.getByRole("link", { name: "Credentials", exact: true }),
  ).toHaveCount(0);

  await sidebar.getByRole("link", { name: "Schedules", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Schedules", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Choose a pipeline", exact: true }),
  ).toBeVisible();
  expect(requests).not.toContain(
    `workspaces/${workspace.id}/pipelines/orders/schedules`,
  );
  await page
    .getByRole("combobox", { name: "Pipeline", exact: true })
    .selectOption("orders");
  await expect(page.getByText("0 6 * * *")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open pipeline" }),
  ).toHaveAttribute("href", `/w/${workspace.slug}/pipelines/orders#schedules`);

  if (process.env.CORE_SIDEBAR_CAPTURE === "1")
    await page.screenshot({
      path: testInfo.outputPath("Core-sidebar-desktop.png"),
    });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  const navigation = page.getByRole("dialog", { name: "Mobile navigation" });
  await navigation.getByRole("link", { name: "API keys", exact: true }).click();
  await expect(navigation).not.toBeVisible();
  await page.waitForURL(`**/w/${workspace.slug}/api-keys`, { timeout: 30_000 });
  await expect(page.getByText("Orders worker")).toBeVisible();
  expect(requests).toContain(`workspaces/${workspace.id}/api-keys`);
  if (process.env.CORE_SIDEBAR_CAPTURE === "1")
    await page.screenshot({
      path: testInfo.outputPath("Core-sidebar-mobile.png"),
    });

  await page.goto(`/w/${workspace.slug}/credentials`);
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  expect(requests).not.toContain(`workspaces/${workspace.id}/credentials`);
});
