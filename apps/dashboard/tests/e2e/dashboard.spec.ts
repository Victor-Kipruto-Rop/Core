import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const workspaces = [
  {
    id: "workspace-analytics",
    name: "Analytics",
    slug: "analytics",
    description: null,
    status: "active",
    settings: {},
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "workspace-research",
    name: "Research",
    slug: "research",
    description: null,
    status: "active",
    settings: {},
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const permissions = [
  "workspace.read",
  "data_sources.read",
  "pipelines.read",
  "datasets.read",
  "audit_logs.read",
];

const dataset = {
  id: "dataset-example",
  workspace_id: workspaces[0].id,
  name: "Example dataset",
  description: "Synthetic fixture for browser tests.",
  dataset_type: "table",
  storage_layer: "bronze",
  status: "available",
  classification: "internal",
  record_count: null,
  size_bytes: null,
  schema_definition: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

async function mockWorkspaceApi(page: Page) {
  await page.route("**/api/backend/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/backend/", "");
    const respond = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ data, meta: { request_id: "e2e-test" } }),
      });

    if (path === "auth/me") {
      return respond({
        id: "user-test",
        email: "analyst@example.test",
        display_name: "Test Analyst",
        status: "active",
        email_verified: true,
      });
    }
    if (path === "workspaces") {
      const search = url.searchParams.get("search")?.toLowerCase();
      const values = search
        ? workspaces.filter((workspace) =>
            `${workspace.name} ${workspace.slug}`
              .toLowerCase()
              .includes(search),
          )
        : workspaces;
      return respond(values);
    }
    if (path.endsWith("/context")) {
      const workspace = workspaces.find((item) => path.includes(item.id));
      return respond({
        workspace_id: workspace?.id ?? workspaces[0].id,
        role: "viewer",
        permissions,
        onboarding_completed: true,
      });
    }
    if (path.endsWith("/summary")) {
      return respond({
        data_sources: null,
        pipelines: null,
        datasets: null,
        pipeline_runs: null,
        failed_runs: null,
      });
    }
    if (
      path.endsWith("/data-sources") ||
      path.endsWith("/audit-logs") ||
      path.endsWith("/pipeline-runs") ||
      path.endsWith("/pipelines") ||
      path.endsWith("/datasets")
    ) {
      const pageData =
        path.endsWith("/datasets") &&
        url.searchParams.get("search")?.toLowerCase().includes("example")
          ? [dataset]
          : [];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: pageData,
          pagination: {
            page: 1,
            page_size: 25,
            total_items: 0,
            total_pages: 0,
          },
          meta: { request_id: "e2e-test" },
        }),
      });
    }
    if (path.endsWith("/datasets/dataset-example/versions")) {
      return respond([]);
    }
    if (path === `workspaces/${workspaces[0].id}/task-types`) {
      return respond([
        {
          key: "control.start",
          label: "Start",
          category: "control",
          description: "Mark the beginning of a pipeline branch.",
          available: true,
          required_config: [],
        },
        {
          key: "control.end",
          label: "End",
          category: "control",
          description: "Mark the end of a pipeline branch.",
          available: true,
          required_config: [],
        },
        {
          key: "event.emit",
          label: "Emit event",
          category: "event",
          description: "Write a workspace event to the durable outbox.",
          available: true,
          required_config: ["event_type"],
        },
      ]);
    }
    if (path === `workspaces/${workspaces[0].id}/onboarding`) {
      return respond({
        is_owner: false,
        preferences: { default_sync_mode: "full_refresh" },
        preferences_completed: true,
        team_status: "skipped",
        source_status: "skipped",
        source_id: null,
      });
    }
    if (path.endsWith("/datasets/dataset-example")) {
      return respond(dataset);
    }
    return respond({ message: "Not mocked by this UI test." }, 404);
  });
}

test("real workspace uses the demo layout with API-backed overview data", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const respond = (data: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ data, meta: { request_id: "live-layout-test" } }),
  });
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/summary",
    (route) =>
      route.fulfill(
        respond({
          data_sources: 2,
          pipelines: 1,
          datasets: 3,
          pipeline_runs: 1,
          failed_runs: 0,
        }),
      ),
  );
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/pipeline-runs?*",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "run-001",
              pipeline_id: "pipeline-001",
              pipeline_name: "Orders pipeline",
              pipeline_version_id: "version-001",
              trigger_type: "manual",
              status: "completed",
              started_at: new Date().toISOString(),
              completed_at: new Date().toISOString(),
              duration_ms: 1000,
              created_at: new Date().toISOString(),
            },
          ],
          pagination: {
            page: 1,
            page_size: 25,
            total_items: 1,
            total_pages: 1,
          },
        }),
      }),
  );
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/audit-logs?*",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              id: "audit-001",
              actor_type: "user",
              action: "pipeline.completed",
              resource_type: "pipeline",
              resource_id: "pipeline-001",
              outcome: "success",
              request_id: "live-layout-test",
              created_at: new Date().toISOString(),
            },
          ],
          pagination: {
            page: 1,
            page_size: 25,
            total_items: 1,
            total_pages: 1,
          },
        }),
      }),
  );
  await page.goto("/w/analytics/overview", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.locator(".sidebar-workspace")).toContainText("Analytics");
  await expect(page.locator(".live-header-badge")).toHaveText("Live workspace");
  await expect(page.locator(".metric-card").first()).toContainText("2");
  await expect(
    page.getByRole("img", { name: /Workspace activity over 7 days/ }),
  ).toBeVisible();
  await page.screenshot({
    path: "../../docs/frontend/screenshots/live-overview-desktop.png",
    fullPage: true,
  });
  await expect(
    page.getByRole("link", { name: /Orders pipeline/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Workspace audit trail" }),
  ).toContainText("pipeline completed");
});

test("visual pipeline builder saves a real pipeline version through the API", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/context",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            workspace_id: workspaces[0].id,
            role: "editor",
            permissions: [...permissions, "pipelines.update"],
          },
        }),
      }),
  );
  let savedDefinition: unknown;
  let draft = {
    definition: { schema_version: 1, nodes: [], edges: [] } as Record<
      string,
      unknown
    >,
    revision: 0,
    updated_at: null as string | null,
  };
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/pipelines/pipeline-001**",
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const reply = (data: unknown) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data }),
        });
      if (path.endsWith("/draft")) {
        if (route.request().method() === "PUT") {
          const update = route.request().postDataJSON() as {
            definition: Record<string, unknown>;
            expected_revision: number;
          };
          if (update.expected_revision !== draft.revision) {
            return route.fulfill({
              status: 409,
              json: { error: { code: "RESOURCE_CONFLICT" } },
            });
          }
          draft = {
            definition: update.definition,
            revision: draft.revision + 1,
            updated_at: new Date().toISOString(),
          };
        }
        return reply(draft);
      }
      if (path.endsWith("/versions") && route.request().method() === "POST") {
        const payload = route.request().postDataJSON() as {
          definition: unknown;
        };
        savedDefinition = payload.definition;
        return reply({ id: "version-001", version_number: 1 });
      }
      if (path.endsWith("/versions") || path.endsWith("/schedules"))
        return reply([]);
      return reply({
        id: "pipeline-001",
        workspace_id: workspaces[0].id,
        name: "Orders pipeline",
        description: null,
        status: "draft",
        current_version_id: null,
        published_version_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    },
  );
  await page.goto("/w/analytics/pipelines/pipeline-001");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
  await page.getByRole("button", { name: /^Emit event\b/ }).click();
  await page
    .locator(".react-flow__node")
    .filter({ hasText: "Emit event" })
    .click();
  await page
    .getByRole("textbox", { name: "Task configuration JSON" })
    .fill(JSON.stringify({ event_type: "pipeline.completed" }));
  await page.getByRole("button", { name: "Save version" }).click();
  await expect
    .poll(() => savedDefinition)
    .toEqual(
      expect.objectContaining({
        schema_version: 1,
        nodes: expect.arrayContaining([
          expect.objectContaining({
            id: "start",
            type: "control.start",
            config: {},
          }),
          expect.objectContaining({
            id: "end",
            type: "control.end",
            config: {},
          }),
          expect.objectContaining({
            id: expect.any(String),
            type: "event.emit",
            config: { event_type: "pipeline.completed" },
            position: { x: expect.any(Number), y: expect.any(Number) },
          }),
        ]),
        edges: [{ source: "start", target: "end" }],
      }),
    );
});

test("new data source opens its real connection operations", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/context",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            workspace_id: workspaces[0].id,
            role: "editor",
            permissions: [
              ...permissions,
              "data_sources.create",
              "data_sources.update",
            ],
          },
        }),
      }),
  );
  await page.route("**/api/backend/connectors", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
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
              incremental: false,
            },
          },
        ],
      }),
    }),
  );
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/data-sources",
    (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            id: "source-browser",
            workspace_id: workspaces[0].id,
            connector_id: "connector-rest",
            name: "Browser source",
            description: null,
            status: "active",
            sync_mode: "full_refresh",
            configuration: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        }),
      });
    },
  );
  await page.goto("/w/analytics/data-sources");
  await page.getByRole("button", { name: "New data source" }).click();
  const form = page.getByRole("dialog", { name: "New data source" });
  await form
    .getByRole("textbox", { name: /Source name/ })
    .fill("Browser source");
  await form
    .getByRole("combobox", { name: /Connector/ })
    .selectOption("connector-rest");
  await form.getByRole("button", { name: "Create source" }).click();
  await expect(
    page.getByRole("dialog", { name: "Browser source" }),
  ).toBeVisible();
});

test("provides an accessible sign-in state when no session exists", async ({
  page,
}) => {
  await page.route("**/api/backend/auth/me", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "AUTHENTICATION_REQUIRED",
          message: "Sign in required.",
        },
      }),
    }),
  );

  await page.goto("/");

  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/api/auth/login?returnTo=%2F",
  );
});

test("keeps workspace navigation scoped and usable on mobile", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/w/analytics/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await expect(
    page.getByRole("link", { name: "Data sources", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Connectors" })).toHaveCount(0);
  const viewportWidths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(viewportWidths.document).toBe(viewportWidths.viewport);

  const accessibility = await new AxeBuilder({ page })
    .exclude("#nextjs-portal")
    .analyze();
  expect(accessibility.violations).toEqual([]);

  const themeToggle = page.getByRole("button", {
    name: /Switch to (light|dark) theme/,
  });
  const initialThemeLabel = await themeToggle.getAttribute("aria-label");
  await themeToggle.click();
  await expect(themeToggle).not.toHaveAttribute(
    "aria-label",
    initialThemeLabel ?? "",
  );

  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
});

test("searches workspace-scoped API resources using test fixtures", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.goto("/w/analytics/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command menu" });
  await expect(palette).toBeVisible();
  await palette
    .getByRole("combobox", {
      name: "Search navigation, resources, and workspaces",
    })
    .fill("Example dataset");
  await palette.getByRole("option", { name: /Example dataset/ }).click();
  await expect(page).toHaveURL(/\/w\/analytics\/datasets\/dataset-example$/);
  await expect(
    page.getByRole("heading", { name: "Example dataset" }),
  ).toBeVisible();
});

test("searches authorized workspaces and switches without retaining tenant cache", async ({
  page,
}) => {
  await mockWorkspaceApi(page);
  await page.goto("/w/analytics/overview");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command menu" });
  await palette
    .getByRole("combobox", {
      name: "Search navigation, resources, and workspaces",
    })
    .fill("Research");
  await palette.getByRole("option", { name: /Research/ }).click();

  await expect(page).toHaveURL(/\/w\/research\/overview$/);
  await expect(
    page.getByRole("navigation", { name: "Breadcrumb" }),
  ).toContainText("Research");
});

test("accepts a pending invitation and completes workspace onboarding", async ({
  page,
}) => {
  const invitedWorkspace = workspaces[1];
  const invitation = {
    id: "invitation-research",
    workspace_id: invitedWorkspace.id,
    workspace_name: invitedWorkspace.name,
    role_name: "Analyst",
    invited_by: "Workspace owner",
    expires_at: "2026-07-01T00:00:00Z",
  };
  let invitationAccepted = false;
  let onboardingCompleted = false;

  await page.route("**/api/backend/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/backend/", "");
    const respond = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ data, meta: { request_id: "entry-flow-test" } }),
      });

    if (path === "auth/me") {
      return respond({
        id: "user-test",
        email: "analyst@example.test",
        display_name: "Test Analyst",
        status: "active",
        email_verified: true,
      });
    }
    if (path === "workspaces") {
      return respond(invitationAccepted ? [invitedWorkspace] : []);
    }
    if (path === "invitations/pending") {
      return respond(invitationAccepted ? [] : [invitation]);
    }
    if (path === `invitations/${invitation.id}/accept`) {
      invitationAccepted = true;
      return respond({
        workspace_id: invitedWorkspace.id,
        status: "accepted",
        already_accepted: false,
      });
    }
    if (path === `workspaces/${invitedWorkspace.id}/context`) {
      return respond({
        workspace_id: invitedWorkspace.id,
        role: "analyst",
        permissions,
        onboarding_completed: onboardingCompleted,
      });
    }
    if (path === `workspaces/${invitedWorkspace.id}/notifications`) {
      return respond({
        items: [],
        total: 0,
        limit: Number(url.searchParams.get("limit") ?? "25"),
        offset: Number(url.searchParams.get("offset") ?? "0"),
      });
    }
    if (
      path === `workspaces/${invitedWorkspace.id}/notifications/unread-count`
    ) {
      return respond({ count: 0 });
    }
    if (path === `workspaces/${invitedWorkspace.id}/notifications/stream`) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: ": ready\n\n",
      });
    }
    if (path === `workspaces/${invitedWorkspace.id}/onboarding/complete`) {
      onboardingCompleted = true;
      return respond({
        workspace_id: invitedWorkspace.id,
        onboarding_completed: true,
      });
    }
    if (path.endsWith("/summary")) {
      return respond({
        data_sources: 0,
        pipelines: 0,
        datasets: 0,
        pipeline_runs: 0,
        failed_runs: 0,
      });
    }
    return respond([], 200);
  });

  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Review your invitations" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Review and accept" }).click();

  await expect(page).toHaveURL(/\/onboarding\/research$/, {
    timeout: 20_000,
  });
  await expect(
    page.getByRole("heading", { name: "Welcome to Research" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open workspace dashboard" }).click();

  await expect(page).toHaveURL(/\/w\/research\/overview$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  expect(invitationAccepted).toBe(true);
  expect(onboardingCompleted).toBe(true);
});
