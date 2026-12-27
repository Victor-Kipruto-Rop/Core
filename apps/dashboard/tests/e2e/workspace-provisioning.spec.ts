import { expect, test } from "@playwright/test";

const workspace = {
  id: "workspace-analytics",
  name: "Analytics",
  slug: "analytics",
  description: "Synthetic workspace used by browser tests.",
  status: "active",
  workspace_type: "individual",
  settings: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

type SetupState = {
  is_owner: boolean;
  ai_connection_enabled: boolean;
  ai_connection: null;
  preferences: {
    default_sync_mode: "full_refresh" | "incremental" | "streaming";
  };
  preferences_completed: boolean;
  team_status: "not_started" | "invited" | "skipped";
  source_status: "not_started" | "pending" | "connected" | "skipped";
  source_id: string | null;
};

test("owner can resume setup, test a source, verify readiness and enter the workspace", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const setup: SetupState = {
    is_owner: true,
    ai_connection_enabled: true,
    ai_connection: null,
    preferences: { default_sync_mode: "full_refresh" },
    preferences_completed: false,
    team_status: "not_started",
    source_status: "not_started",
    source_id: null,
  };
  let onboardingCompleted = false;
  let connectionTestPassed = false;
  let providerSetupCalls = 0;
  let savedPreferences: unknown;
  let savedSource: unknown;
  let savedProject: Record<string, unknown> | undefined;
  let savedProjectPayload: unknown;
  let onboardingConfig: Record<string, unknown> = {};
  const source = {
    id: "source-browser",
    workspace_id: workspace.id,
    connector_id: "connector-rest",
    credential_id: null,
    name: "Browser source",
    description: null,
    configuration: {},
    sync_mode: "incremental",
    status: "active",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  await page.route("**/api/backend/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/backend/", "");
    const respond = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ data, meta: { request_id: "setup-e2e" } }),
      });
    const pageData = (data: unknown[]) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data,
          pagination: {
            page: 1,
            page_size: 25,
            total_items: data.length,
            total_pages: data.length ? 1 : 0,
          },
          meta: { request_id: "setup-e2e" },
        }),
      });

    if (path === "auth/me") {
      return respond({
        id: "user-owner",
        email: "owner@example.test",
        display_name: "Workspace Owner",
        status: "active",
        email_verified: true,
      });
    }
    if (path === "workspaces") return respond([workspace]);
    if (path === "invitations/pending") return respond([]);
    if (path.endsWith("/context")) {
      return respond({
        workspace_id: workspace.id,
        role: "owner",
        permissions: [
          "workspace.read",
          "workspace.update",
          "members.read",
          "members.invite",
          "data_sources.read",
          "data_sources.create",
          "data_sources.update",
          "credentials.read_metadata",
          "credentials.use",
          "storage.connections.read",
          "pipelines.read",
        ],
        onboarding_completed: onboardingCompleted,
      });
    }
    if (
      path.endsWith("/onboarding/preferences") &&
      request.method() === "PUT"
    ) {
      const body = request.postDataJSON() as SetupState["preferences"];
      savedPreferences = body;
      setup.preferences = body;
      setup.preferences_completed = true;
      return respond({
        preferences: setup.preferences,
        preferences_completed: true,
      });
    }
    if (path === `workspaces/${workspace.id}` && request.method() === "PATCH") {
      const body = request.postDataJSON() as {
        settings?: { onboarding?: Record<string, unknown> };
      };
      onboardingConfig = body.settings?.onboarding ?? onboardingConfig;
      workspace.settings = body.settings ?? workspace.settings;
      return respond(workspace);
    }
    if (path.endsWith("/onboarding/steps") && request.method() === "POST") {
      const body = request.postDataJSON() as
        | { step: "team"; status: "invited" | "skipped" }
        | {
            step: "source";
            status: "pending" | "connected" | "skipped";
            source_id?: string;
          };
      if (body.step === "team") setup.team_status = body.status;
      else {
        setup.source_status = body.status;
        setup.source_id = body.source_id ?? null;
      }
      return respond(setup);
    }
    if (path.endsWith("/onboarding/readiness")) {
      const ready =
        setup.preferences_completed &&
        setup.team_status !== "not_started" &&
        Boolean(savedProject) &&
        typeof onboardingConfig.infrastructure_provider === "string" &&
        (setup.source_status === "skipped" ||
          (setup.source_status === "connected" && connectionTestPassed)) &&
        onboardingConfig.destination_skipped === true &&
        onboardingConfig.pipeline_skipped === true;
      return respond({
        ready,
        blockers: ready
          ? []
          : [{ step: "project", message: "Finish required setup." }],
      });
    }
    if (path.endsWith("/onboarding/complete") && request.method() === "POST") {
      onboardingCompleted = true;
      return respond({
        workspace_id: workspace.id,
        onboarding_completed: true,
      });
    }
    if (path.includes("/onboarding/ai")) {
      providerSetupCalls += 1;
      return respond({ message: "Unexpected provider setup request" }, 500);
    }
    if (path.endsWith("/projects") && request.method() === "POST") {
      savedProjectPayload = request.postDataJSON();
      const payload = savedProjectPayload as {
        name: string;
        description?: string | null;
      };
      savedProject = {
        id: "project-first",
        workspace_id: workspace.id,
        name: payload.name,
        description: payload.description ?? null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      return respond(savedProject, 201);
    }
    if (path.endsWith("/projects")) {
      return respond(savedProject ? [savedProject] : []);
    }
    if (path.endsWith("/storage/connections")) return respond([]);
    if (path.endsWith("/pipelines")) return pageData([]);
    if (path.endsWith("/onboarding")) return respond(setup);
    if (path.endsWith("/roles")) {
      return respond([
        { id: "role-owner", key: "owner", name: "Owner" },
        { id: "role-analyst", key: "analyst", name: "Analyst" },
      ]);
    }
    if (path.endsWith("/invitations")) return respond([]);
    if (path === "connectors") {
      return respond([
        {
          id: "connector-rest",
          key: "rest",
          name: "REST API",
          category: "api",
          version: "1",
          description: null,
          configuration_schema: {},
          status: "implemented",
          capabilities: {
            test: true,
            discover: true,
            preview: true,
            full_refresh: true,
            incremental: true,
          },
        },
      ]);
    }
    if (path.endsWith("/credentials")) return respond([]);
    if (path.endsWith("/data-sources") && request.method() === "POST") {
      savedSource = request.postDataJSON();
      return respond(source, 201);
    }
    if (path.endsWith("/data-sources") && request.method() === "GET") {
      return pageData([]);
    }
    if (path.endsWith("/data-sources/source-browser/test")) {
      connectionTestPassed = true;
      return respond({ success: true, sample_count: 2 });
    }
    if (path.endsWith("/data-sources/source-browser")) return respond(source);
    if (path.includes("/runs?") || path.includes("/files?")) {
      return pageData([]);
    }
    if (path.endsWith("/checkpoints")) return respond([]);
    if (path.endsWith("/summary")) {
      return respond({
        data_sources: 1,
        pipelines: 0,
        datasets: 0,
        pipeline_runs: 0,
        failed_runs: 0,
      });
    }
    if (path.includes("/pipeline-runs") || path.includes("/audit-logs")) {
      return pageData([]);
    }
    return respond({ message: "Not mocked by this setup test." }, 404);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.waitForURL("**/onboarding/analytics");
  await expect(
    page.getByRole("heading", { name: "Connect an AI provider" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Set up AI later" }).click();
  await expect(page.getByLabel("Provider API key")).toHaveCount(0);
  await expect(page.locator(".app-shell")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Set up Analytics" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Default sync mode for new sources" })
    .selectOption("incremental");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.getByRole("button", { name: "Continue without inviting" }).click();
  await page
    .getByRole("textbox", { name: /Project name/ })
    .fill("First project");
  await page.getByRole("button", { name: "Create project" }).click();
  await page
    .getByRole("combobox", { name: "Storage provider" })
    .selectOption("aws_s3");
  await page.getByRole("button", { name: "Save selection" }).click();
  await page.getByRole("link", { name: "Select a connector" }).click();
  await page.waitForURL("**/onboarding/analytics/sources");
  await expect(page.locator(".app-shell")).toHaveCount(0);

  const sourceForm = page.getByRole("dialog", { name: "New data source" });
  await expect(sourceForm).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await sourceForm
    .getByRole("textbox", { name: /Source name/ })
    .fill("Browser source");
  await sourceForm
    .getByRole("combobox", { name: /Connector/ })
    .selectOption("connector-rest");
  await expect(
    sourceForm.getByRole("combobox", { name: /Synchronization mode/ }),
  ).toHaveValue("incremental");
  await sourceForm.getByRole("button", { name: "Create source" }).click();
  await page.getByRole("button", { name: "Test connection" }).click();

  await expect(
    page.getByRole("heading", { name: "Configure your first destination" }),
  ).toBeVisible();
  await expect
    .poll(() => savedPreferences)
    .toEqual({
      default_sync_mode: "incremental",
    });
  await expect
    .poll(() => savedSource)
    .toEqual(
      expect.objectContaining({
        connector_id: "connector-rest",
        sync_mode: "incremental",
        name: "Browser source",
      }),
    );
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(
    page.getByRole("heading", { name: "Review workspace" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Workspace readiness checks passed",
  );
  await expect
    .poll(() => savedProjectPayload)
    .toEqual(expect.objectContaining({ name: "First project" }));
  expect(onboardingConfig).toEqual(
    expect.objectContaining({
      infrastructure_provider: "aws_s3",
      destination_skipped: true,
      pipeline_skipped: true,
    }),
  );
  await page.getByRole("button", { name: "Complete onboarding" }).click();
  await page.waitForURL("**/w/analytics/overview", { waitUntil: "commit" });
  await page.goto("/w/analytics/onboarding");
  await page.waitForURL("**/w/analytics/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto("/w/analytics/settings");
  await page.getByRole("link", { name: "Manage AI provider" }).click();
  await page.waitForURL("**/onboarding/analytics/ai");
  await expect(
    page.getByRole("heading", { name: "Workspace AI settings" }),
  ).toBeVisible();
  await expect(page.getByLabel("Provider API key")).toBeVisible();
  await page.getByRole("link", { name: "Back to workspace" }).click();
  await page.waitForURL("**/w/analytics/settings");
  expect(providerSetupCalls).toBe(0);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const viewportWidths = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(viewportWidths.document).toBeLessThanOrEqual(
      viewportWidths.viewport,
    );
  }
});
