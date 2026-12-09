import { expect, test, type Page, type Route } from "@playwright/test";

const workspace = {
  id: "workspace-analytics",
  name: "Analytics",
  slug: "analytics",
  description: null,
  status: "active",
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const summary = {
  period: "24h",
  observed_at: "2026-12-09T10:00:00Z",
  source: "workspace_database_records",
  pipeline: {
    run_count: 40,
    by_status: { succeeded: 39, failed: 1 },
    success_rate: 0.975,
    records_extracted: 20000,
    records_processed: 18900,
    records_failed: 100,
    average_execution_ms: 1200,
  },
  ingestion: {
    run_count: 3,
    by_status: { succeeded: 3 },
    records_extracted: 20000,
    batches_written: 12,
  },
  processing: {
    run_count: 2,
    by_status: { succeeded: 2 },
    input_records: 20000,
    valid_records: 19800,
    quarantined_records: 200,
  },
  storage: { catalogued_objects: 8, catalogued_bytes: 4096 },
  catalog: { datasets: 4, classified_fields: 16, schema_changes: 1 },
};

type WorkspaceAlert = {
  fingerprint: string;
  alert_name: string;
  summary: string;
  resource_id: string;
  resource_type: "pipeline_run" | "ingestion_run" | "processing_run";
  status: string;
  created_at: string;
  acknowledged: boolean;
  acknowledged_at: string | null;
  acknowledgement_note: string | null;
};

async function mockMonitoringApi(
  page: Page,
  options: { platformAccess?: boolean } = {},
) {
  const permissions = ["workspace.read", "monitoring.read"];
  if (options.platformAccess !== false)
    permissions.push("monitoring.alerts.manage");

  const alerts: WorkspaceAlert[] = [
    {
      fingerprint: "pipeline_run:run-analytics",
      alert_name: "PipelineRunFailed",
      summary: "Pipeline run failed: Customer refresh",
      resource_id: "run-analytics",
      resource_type: "pipeline_run",
      status: "failed",
      created_at: "2026-12-09T10:00:00Z",
      acknowledged: false,
      acknowledged_at: null,
      acknowledgement_note: null,
    },
  ];
  const acknowledgements: string[] = [];
  const respond = (data: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify({ data, meta: { request_id: "monitoring-e2e" } }),
  });

  await page.route("**/api/backend/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/backend/", "");
    const method = route.request().method();

    if (path === "auth/me") {
      return route.fulfill(
        respond({
          id: "user-analyst",
          email: "analyst@example.test",
          display_name: "Monitoring Analyst",
          status: "active",
          email_verified: true,
        }),
      );
    }
    if (path === "workspaces") return route.fulfill(respond([workspace]));
    if (path === `workspaces/${workspace.id}/context`) {
      return route.fulfill(
        respond({
          workspace_id: workspace.id,
          role: "editor",
          permissions,
          onboarding_completed: true,
        }),
      );
    }
    if (path === `workspaces/${workspace.id}/monitoring/summary`) {
      return route.fulfill(respond(summary));
    }
    if (path === `workspaces/${workspace.id}/monitoring/alerts`) {
      return route.fulfill(respond(alerts));
    }
    if (
      path ===
        `workspaces/${workspace.id}/monitoring/alerts/pipeline_run/run-analytics/acknowledge` &&
      method === "POST"
    ) {
      acknowledgements.push("run-analytics");
      alerts[0] = {
        ...alerts[0],
        acknowledged: true,
        acknowledged_at: "2026-12-09T10:05:00Z",
        acknowledgement_note: "Reviewed in browser acceptance.",
      };
      return route.fulfill(
        respond({
          fingerprint: alerts[0].fingerprint,
          action: "acknowledged",
          acknowledged_at: alerts[0].acknowledged_at,
          note: alerts[0].acknowledgement_note,
        }),
      );
    }
    if (path.startsWith("monitoring/platform/")) {
      return options.platformAccess === false
        ? route.fulfill(respond({ detail: "Not permitted." }, 403))
        : route.fulfill(respond({}));
    }
    return route.fulfill(
      respond({ detail: "Not mocked by monitoring E2E." }, 404),
    );
  });

  return { acknowledgements };
}

test("workspace monitoring renders live summary and acknowledges a failed run", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const api = await mockMonitoringApi(page);
  await page.goto("/w/analytics/monitoring");

  await expect(page.getByRole("heading", { name: "Monitoring" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "97.5%" })).toBeVisible();
  await expect(page.getByText("18,900")).toBeVisible();

  await expect(
    page
      .getByRole("navigation", { name: "Monitoring pages" })
      .getByRole("link", { name: "Alerts" }),
  ).toHaveAttribute("href", "/w/analytics/monitoring/alerts");
  await page.goto("/w/analytics/monitoring/alerts", {
    waitUntil: "domcontentloaded",
  });
  await expect(page).toHaveURL(/\/w\/analytics\/monitoring\/alerts$/);
  await expect(page.getByRole("heading", { name: "Alerts" })).toBeVisible();
  await expect(
    page.getByText("PipelineRunFailed", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Acknowledge" }).click();
  await expect(
    page.getByText("Reviewed in browser acceptance.", { exact: true }),
  ).toBeVisible();
  expect(api.acknowledgements).toEqual(["run-analytics"]);
});

test("non-admin browser sessions cannot view platform infrastructure", async ({
  page,
}) => {
  await mockMonitoringApi(page, { platformAccess: false });
  await page.route("**/api/backend/workspaces", async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        meta: { request_id: "monitoring-e2e" },
      }),
    });
  });
  await page.goto("/platform/monitoring");

  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Return to overview" }),
  ).toHaveAttribute("href", "/");
});
