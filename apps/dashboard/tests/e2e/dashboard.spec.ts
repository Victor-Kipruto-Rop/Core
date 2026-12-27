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
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/task-types",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            {
              key: "control.start",
              label: "Start",
              description: "Begin the pipeline.",
              category: "control",
              required_config: [],
            },
            {
              key: "control.end",
              label: "End",
              description: "Finish the pipeline.",
              category: "control",
              required_config: [],
            },
            {
              key: "event.emit",
              label: "Emit event",
              description: "Emit a workspace pipeline event.",
              category: "event",
              required_config: ["event_type"],
            },
          ],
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
      if (path.endsWith("/draft")) {
        return reply({
          definition: { schema_version: 1, nodes: [], edges: [] },
          revision: 0,
          updated_at: null,
        });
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
    "**/api/backend/workspaces/workspace-analytics/onboarding",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            is_owner: false,
            preferences: { default_sync_mode: "full_refresh" },
            preferences_completed: true,
            team_status: "skipped",
            source_status: "not_started",
            source_id: null,
          },
        }),
      }),
  );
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

    if (path === "health/ready") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ status: "ready", dependencies: [] }),
      });
    }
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
    if (path.endsWith("/notifications/stream")) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: "",
      });
    }
    if (path.endsWith("/notifications/unread-count")) {
      return respond({ count: 0 });
    }
    if (path.endsWith("/notifications")) {
      return respond({ items: [], total: 0, limit: 5, offset: 0 });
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

test("AI Playground persists prompts and evaluations, compares models, and streams answers", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await mockWorkspaceApi(page);
  const respond = (data: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify({ data, meta: { request_id: "playground-e2e" } }),
  });
  const respondRaw = (data: unknown) => ({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(data),
  });
  let promptTemplates: Array<Record<string, unknown>> = [];
  let evaluationSets: Array<Record<string, unknown>> = [];
  let evaluationRuns: Array<Record<string, unknown>> = [];
  let conversations: Array<Record<string, unknown>> = [];
  let conversationTurns: Array<Record<string, unknown>> = [];
  let modelComparisons: Array<Record<string, unknown>> = [];

  await page.route(
    "**/api/backend/workspaces/workspace-analytics/context",
    (route) =>
      route.fulfill({
        ...respond({
          workspace_id: workspaces[0].id,
          role: "editor",
          permissions: [...permissions, "datasets.update"],
          onboarding_completed: true,
        }),
      }),
  );
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/knowledge-bases",
    (route) =>
      route.fulfill(
        respondRaw({
          items: [
            {
              id: "knowledge-base-playground",
              workspace_id: workspaces[0].id,
              name: "Synthetic evidence",
              status: "active",
              provider: "ollama",
              model: "test-embedding",
              external_embedding_authorized: false,
            },
          ],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      ),
  );
  await page.route(
    /\/api\/backend\/workspaces\/workspace-analytics\/notifications(?:\/|\?|$)/,
    (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/stream")) {
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: "",
        });
      }
      if (path.endsWith("/unread-count")) {
        return route.fulfill(respond({ count: 0 }));
      }
      return route.fulfill(
        respond({ items: [], total: 0, limit: 5, offset: 0 }),
      );
    },
  );
  await page.route(
    "**/api/backend/workspaces/workspace-analytics/rag/**",
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path.endsWith("/rag/conversations") && method === "GET") {
        return route.fulfill(respondRaw({ items: conversations }));
      }
      if (path.endsWith("/rag/conversations") && method === "POST") {
        const created = {
          id: "conversation-playground",
          workspace_id: workspaces[0].id,
          title: "Synthetic result question",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        conversations = [created];
        return route.fulfill(respondRaw(created));
      }
      if (path.endsWith("/rag/conversations/conversation-playground")) {
        return route.fulfill(
          respondRaw({
            conversation: {
              id: "conversation-playground",
              workspace_id: workspaces[0].id,
              title: "Synthetic result question",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            turns: conversationTurns,
          }),
        );
      }
      if (
        path.endsWith("/rag/conversations/conversation-playground/turns/stream")
      ) {
        const run = {
          id: "run-playground",
          conversation_id: "conversation-playground",
          query: "What is the synthetic result?",
          answer: "The result is blue-482. [evidence-playground]",
          status: "completed",
          strategy: "keyword",
          knowledge_base_ids: ["knowledge-base-playground"],
          evidence: [
            {
              citation_id: "evidence-playground",
              text: "Synthetic result: blue-482.",
              score: 0.9,
              source: {
                document_id: "document-playground",
                version: 1,
                ordinal: 0,
              },
            },
          ],
          citations: [
            {
              citation_id: "evidence-playground",
              source: {
                document_id: "document-playground",
                version: 1,
                ordinal: 0,
              },
            },
          ],
          provider: "ollama",
          model: "synthetic-model",
          input_tokens: 12,
          output_tokens: 8,
          latency_ms: 10,
          error_type: null,
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        };
        conversationTurns = [run];
        return route.fulfill({
          status: 200,
          contentType: "text/event-stream",
          body: [
            'event: delta\ndata: {"text":"The result is blue-482."}\n\n',
            `event: complete\ndata: ${JSON.stringify(run)}\n\n`,
          ].join(""),
        });
      }
      if (path.endsWith("/rag/prompt-templates") && method === "GET") {
        return route.fulfill(respondRaw({ items: promptTemplates }));
      }
      if (path.endsWith("/rag/prompt-templates") && method === "POST") {
        const created = {
          id: "prompt-playground",
          workspace_id: workspaces[0].id,
          ...route.request().postDataJSON(),
          revision: 1,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        promptTemplates = [created];
        return route.fulfill(respondRaw(created));
      }
      if (path.endsWith("/rag/evaluation-sets") && method === "GET") {
        return route.fulfill(respondRaw({ items: evaluationSets }));
      }
      if (path.endsWith("/rag/evaluation-sets") && method === "POST") {
        const created = {
          id: "evaluation-playground",
          workspace_id: workspaces[0].id,
          ...route.request().postDataJSON(),
          revision: 1,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        evaluationSets = [created];
        return route.fulfill(respondRaw(created));
      }
      if (path.endsWith("/rag/evaluation-sets/evaluation-playground/runs")) {
        if (method === "GET") {
          return route.fulfill(respondRaw({ items: evaluationRuns }));
        }
        const run = {
          id: "evaluation-run-playground",
          evaluation_set_id: "evaluation-playground",
          status: "completed",
          metrics: {
            case_count: 1,
            precision_at_k: 1,
            recall_at_k: 1,
            mean_reciprocal_rank: 1,
          },
          results: [],
          error_type: null,
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        };
        evaluationRuns = [run];
        return route.fulfill(respondRaw(run));
      }
      if (path.endsWith("/rag/models")) {
        return route.fulfill(
          respondRaw({
            comparison_enabled: true,
            models: ["synthetic-model-a", "synthetic-model-b"],
          }),
        );
      }
      if (path.endsWith("/rag/model-comparisons")) {
        if (method === "GET") {
          return route.fulfill(respondRaw({ items: modelComparisons }));
        }
        const comparison = {
          id: "comparison-playground",
          status: "completed",
          query: "Compare this synthetic result",
          evidence: [],
          results: [
            {
              model: "synthetic-model-a",
              status: "completed",
              answer: "Answer from model A.",
              error_type: null,
            },
            {
              model: "synthetic-model-b",
              status: "completed",
              answer: "Answer from model B.",
              error_type: null,
            },
          ],
          created_at: new Date().toISOString(),
          completed_at: new Date().toISOString(),
        };
        modelComparisons = [comparison];
        return route.fulfill(respondRaw(comparison));
      }
      return route.fallback();
    },
  );

  await page.goto("/w/analytics/rag");
  const heading = page.getByRole("heading", {
    name: "Ask your knowledge base",
  });
  await expect(heading).toBeVisible({ timeout: 20_000 });
  const accessibility = await new AxeBuilder({ page })
    .exclude("#nextjs-portal")
    .analyze();
  expect(accessibility.violations).toEqual([]);

  await page.setViewportSize({ width: 375, height: 812 });
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.document).toBe(widths.viewport);
  await expect(heading).toBeVisible();

  await page.getByRole("button", { name: "Start a new conversation" }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Synthetic result question" }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: /synthetic evidence/i }).check();
  await page.getByLabel("Your question").fill("What is the synthetic result?");
  const askButton = page.getByRole("button", { name: "Ask" });
  await expect(askButton).toBeEnabled();
  await askButton.click();
  await expect(
    page.getByText("The result is blue-482. [evidence-playground]"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Prompt templates" }).click();
  await page.getByLabel("Name").fill("Synthetic answer");
  await page
    .getByRole("textbox", { name: "Template" })
    .fill("Answer: {{question}}");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page.getByText("Synthetic answer")).toBeVisible();

  await page.getByRole("button", { name: "Evaluations" }).click();
  await page.getByLabel("Set name").fill("Synthetic retrieval");
  await page.getByLabel("Test query").fill("Find the synthetic result");
  await page
    .getByLabel("Expected document IDs (comma-separated UUIDs)")
    .fill("00000000-0000-0000-0000-000000000014");
  await page.getByRole("button", { name: "Create evaluation set" }).click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("completed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Compare models" }).click();
  await page
    .getByLabel("Comparison question")
    .fill("Compare this synthetic result");
  await page.getByLabel("synthetic-model-a").check();
  await page.getByLabel("synthetic-model-b").check();
  await page.getByRole("button", { name: "Run model comparison" }).click();
  await expect(page.getByText("Answer from model A.")).toBeVisible();
  await expect(page.getByText("Answer from model B.")).toBeVisible();
});
