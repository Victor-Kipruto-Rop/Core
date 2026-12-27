import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";

const workspace = {
  id: "workspace-phase14",
  name: "Phase 14 test",
  slug: "phase14",
  status: "active",
  settings: {},
};

type DraftState = {
  definition: Record<string, unknown>;
  revision: number;
  updated_at: string | null;
};

type Phase14MockOptions = {
  failFirstDraftSave?: boolean;
  failFirstPromptCreate?: boolean;
  failFirstPromptUpdate?: boolean;
  failFirstPromptDelete?: boolean;
  failFirstEvaluationCreate?: boolean;
  failFirstEvaluationDelete?: boolean;
  failFirstEvaluationRun?: boolean;
  failFirstModelComparison?: boolean;
  pipelineRunStatus?: "running" | "failed";
  failFirstPipelineCancel?: boolean;
};

function reply(data: unknown, status = 200) {
  return {
    status,
    contentType: "application/json",
    body: JSON.stringify({ data }),
  } as const;
}

async function mockPhase14Api(
  page: Page,
  draft: DraftState,
  options: Phase14MockOptions = {},
) {
  let draftSaveAttempts = 0;
  let versionWrites = 0;
  let promptCreateAttempts = 0;
  let promptUpdateAttempts = 0;
  let promptDeleteAttempts = 0;
  let evaluationCreateAttempts = 0;
  let evaluationDeleteAttempts = 0;
  let evaluationRunAttempts = 0;
  let modelComparisonAttempts = 0;
  let pipelineCancelAttempts = 0;
  let conversationCreated = false;
  let answered = false;
  let pipelineStatus: string = options.pipelineRunStatus ?? "running";
  const promptTemplates: Array<{
    id: string;
    workspace_id: string;
    name: string;
    description: string | null;
    template: string;
    revision: number;
    created_at: string;
    updated_at: string;
  }> = [];
  const evaluationSets: Array<{
    id: string;
    workspace_id: string;
    name: string;
    description: string | null;
    cases: Array<{
      query: string;
      knowledge_base_ids: string[];
      expected_document_ids: string[];
    }>;
    revision: number;
    created_at: string;
    updated_at: string;
  }> = [];
  const evaluationRuns: Array<Record<string, unknown>> = [];
  const modelComparisons: Array<Record<string, unknown>> = [];
  const conversation = {
    id: "conversation-phase14",
    workspace_id: workspace.id,
    title: "New conversation",
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
  };
  const run = {
    id: "run-phase14",
    conversation_id: conversation.id,
    query: "What is the synthetic result?",
    answer: "The synthetic result is 42. [chunk-1234]",
    status: "completed",
    strategy: "hybrid",
    knowledge_base_ids: ["kb-phase14"],
    evidence: [
      {
        citation_id: "chunk-1234",
        text: "The synthetic result is 42.",
        score: 0.9,
        source: { document_id: "document-phase14", version: 1, ordinal: 0 },
      },
    ],
    citations: [
      {
        citation_id: "chunk-1234",
        source: { document_id: "document-phase14", version: 1, ordinal: 0 },
      },
    ],
    provider: "ollama",
    model: "synthetic-model",
    input_tokens: 10,
    output_tokens: 10,
    error_type: null,
    created_at: "2026-12-13T00:00:00Z",
    completed_at: "2026-12-13T00:00:01Z",
  };

  await page.route("**/api/backend/**", async (route: Route) => {
    const path = new URL(route.request().url()).pathname.replace(
      "/api/backend/",
      "",
    );
    const method = route.request().method();
    if (path === "auth/me") {
      return route.fulfill(
        reply({
          id: "user-phase14",
          email: "phase14@example.test",
          display_name: "Phase 14 tester",
          status: "active",
          email_verified: true,
        }),
      );
    }
    if (path === "workspaces") return route.fulfill(reply([workspace]));
    if (path === `workspaces/${workspace.id}/context`) {
      return route.fulfill(
        reply({
          workspace_id: workspace.id,
          role: "owner",
          onboarding_completed: true,
          permissions: [
            "workspace.read",
            "pipelines.read",
            "pipelines.update",
            "pipelines.publish",
            "pipelines.execute",
            "datasets.read",
            "datasets.update",
            "datasets.delete",
          ],
        }),
      );
    }
    if (path === `workspaces/${workspace.id}/task-types`) {
      return route.fulfill(
        reply([
          {
            key: "control.start",
            label: "Start",
            description: "Start",
            category: "control",
            required_config: [],
          },
          {
            key: "control.end",
            label: "End",
            description: "End",
            category: "control",
            required_config: [],
          },
          {
            key: "event.emit",
            label: "Emit event",
            description: "Emit a synthetic event",
            category: "event",
            required_config: ["event_type"],
          },
        ]),
      );
    }
    if (path === `workspaces/${workspace.id}/data-sources`) {
      return route.fulfill(reply([]));
    }
    const pipelinePath = `workspaces/${workspace.id}/pipelines/pipeline-phase14`;
    if (path === `${pipelinePath}/draft`) {
      if (method === "GET") return route.fulfill(reply(draft));
      draftSaveAttempts += 1;
      if (options.failFirstDraftSave && draftSaveAttempts === 1) {
        return route.abort("failed");
      }
      const submitted = route.request().postDataJSON() as {
        expected_revision: number;
        definition: Record<string, unknown>;
      };
      if (submitted.expected_revision !== draft.revision) {
        return route.fulfill(reply({ message: "Draft changed" }, 409));
      }
      draft.definition = submitted.definition;
      draft.revision += 1;
      draft.updated_at = "2026-12-13T00:00:00Z";
      return route.fulfill(reply(draft));
    }
    if (path === `${pipelinePath}/versions`) {
      if (method === "POST") {
        versionWrites += 1;
        return route.fulfill(
          reply({ id: "version-phase14", version_number: 1 }),
        );
      }
      return route.fulfill(reply([]));
    }
    if (path === `${pipelinePath}/schedules`) return route.fulfill(reply([]));
    if (path === pipelinePath) {
      return route.fulfill(
        reply({
          id: "pipeline-phase14",
          workspace_id: workspace.id,
          name: "Synthetic pipeline",
          status: "draft",
          current_version_id: null,
          published_version_id: null,
          created_at: "2026-12-13T00:00:00Z",
          updated_at: "2026-12-13T00:00:00Z",
        }),
      );
    }
    const pipelineRunPath = `workspaces/${workspace.id}/pipeline-runs/run-phase14`;
    if (path === pipelineRunPath && method === "GET") {
      return route.fulfill(
        reply({
          id: "run-phase14",
          pipeline_id: "pipeline-phase14",
          pipeline_name: "Synthetic pipeline",
          pipeline_version_id: "version-phase14",
          trigger_type: "manual",
          status: pipelineStatus,
          started_at: "2026-12-13T00:00:00Z",
          completed_at:
            pipelineStatus === "failed" ? "2026-12-13T00:00:01Z" : null,
          duration_ms: pipelineStatus === "failed" ? 1000 : null,
          records_extracted: 0,
          records_processed: 0,
          records_failed: pipelineStatus === "failed" ? 1 : 0,
          error_code: pipelineStatus === "failed" ? "TASK_FAILED" : null,
          error_summary:
            pipelineStatus === "failed" ? "Synthetic task failure." : null,
          created_at: "2026-12-13T00:00:00Z",
        }),
      );
    }
    if (path === `${pipelineRunPath}/tasks`) return route.fulfill(reply([]));
    if (path === `${pipelineRunPath}/logs`) return route.fulfill(reply([]));
    if (path === `${pipelineRunPath}/metrics`) {
      return route.fulfill(
        reply({
          queued_ms: 0,
          execution_ms: 1000,
          task_count: 1,
          retry_count: 0,
        }),
      );
    }
    if (path === `${pipelineRunPath}/cancel` && method === "POST") {
      pipelineCancelAttempts += 1;
      if (options.failFirstPipelineCancel && pipelineCancelAttempts === 1) {
        return route.fulfill(
          reply({ message: "Synthetic cancellation failure" }, 503),
        );
      }
      pipelineStatus = "cancelled";
      return route.fulfill(
        reply({
          id: "run-phase14",
          status: pipelineStatus,
          cancellation_requested: true,
        }),
      );
    }
    if (path === `workspaces/${workspace.id}/knowledge-bases`) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "kb-phase14",
              workspace_id: workspace.id,
              name: "Synthetic source",
              status: "active",
              provider: "ollama",
              model: "synthetic-model",
              external_embedding_authorized: false,
            },
          ],
          total: 1,
          limit: 100,
          offset: 0,
        }),
      });
    }
    const ragPath = `workspaces/${workspace.id}/rag`;
    if (path === `${ragPath}/prompt-templates`) {
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: promptTemplates }),
        });
      }
      if (method === "POST") {
        promptCreateAttempts += 1;
        if (options.failFirstPromptCreate && promptCreateAttempts === 1) {
          return route.fulfill(
            reply({ message: "Synthetic prompt failure" }, 503),
          );
        }
        const submitted = route.request().postDataJSON() as {
          name: string;
          description: string | null;
          template: string;
        };
        const now = "2026-12-13T00:00:00Z";
        const created = {
          id: "prompt-phase14",
          workspace_id: workspace.id,
          ...submitted,
          revision: 1,
          created_at: now,
          updated_at: now,
        };
        promptTemplates.unshift(created);
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify(created),
        });
      }
    }
    const promptTemplateMatch = path.match(
      new RegExp(`^${ragPath}/prompt-templates/([^/]+)$`),
    );
    if (promptTemplateMatch) {
      const templateId = promptTemplateMatch[1];
      if (method === "PUT") {
        promptUpdateAttempts += 1;
        if (options.failFirstPromptUpdate && promptUpdateAttempts === 1) {
          return route.fulfill(
            reply({ message: "Synthetic update failure" }, 503),
          );
        }
        const submitted = route.request().postDataJSON() as {
          name: string;
          description: string | null;
          template: string;
          expected_revision: number;
        };
        const template = promptTemplates.find((item) => item.id === templateId);
        if (!template || template.revision !== submitted.expected_revision) {
          return route.fulfill(
            reply({ message: "Prompt revision conflict" }, 409),
          );
        }
        Object.assign(template, submitted, {
          revision: template.revision + 1,
          updated_at: "2026-12-13T00:00:01Z",
        });
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(template),
        });
      }
      if (method === "DELETE") {
        promptDeleteAttempts += 1;
        if (options.failFirstPromptDelete && promptDeleteAttempts === 1) {
          return route.fulfill(
            reply({ message: "Synthetic delete failure" }, 503),
          );
        }
        const index = promptTemplates.findIndex(
          (item) => item.id === templateId,
        );
        if (index >= 0) promptTemplates.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
    }
    if (path === `${ragPath}/evaluation-sets`) {
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: evaluationSets }),
        });
      }
      evaluationCreateAttempts += 1;
      if (options.failFirstEvaluationCreate && evaluationCreateAttempts === 1) {
        return route.fulfill(
          reply({ message: "Synthetic evaluation create failure" }, 503),
        );
      }
      const submitted = route.request().postDataJSON() as {
        name: string;
        description: string | null;
        cases: Array<{
          query: string;
          knowledge_base_ids: string[];
          expected_document_ids: string[];
        }>;
      };
      const now = "2026-12-13T00:00:00Z";
      const created = {
        id: "evaluation-phase14",
        workspace_id: workspace.id,
        ...submitted,
        revision: 1,
        created_at: now,
        updated_at: now,
      };
      evaluationSets.unshift(created);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(created),
      });
    }
    const evaluationSetMatch = path.match(
      new RegExp(`^${ragPath}/evaluation-sets/([^/]+)$`),
    );
    if (evaluationSetMatch && method === "DELETE") {
      evaluationDeleteAttempts += 1;
      if (options.failFirstEvaluationDelete && evaluationDeleteAttempts === 1) {
        return route.fulfill(
          reply({ message: "Synthetic evaluation delete failure" }, 503),
        );
      }
      const evaluationSetId = evaluationSetMatch[1];
      const index = evaluationSets.findIndex(
        (item) => item.id === evaluationSetId,
      );
      if (index >= 0) evaluationSets.splice(index, 1);
      return route.fulfill({ status: 204 });
    }
    const evaluationRunsMatch = path.match(
      new RegExp(`^${ragPath}/evaluation-sets/([^/]+)/runs$`),
    );
    if (evaluationRunsMatch) {
      const evaluationSetId = evaluationRunsMatch[1];
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: evaluationRuns.filter(
              (item) => item.evaluation_set_id === evaluationSetId,
            ),
          }),
        });
      }
      evaluationRunAttempts += 1;
      if (options.failFirstEvaluationRun && evaluationRunAttempts === 1) {
        evaluationRuns.unshift({
          id: "evaluation-run-failed",
          evaluation_set_id: evaluationSetId,
          status: "failed",
          strategy: "hybrid",
          top_k: 8,
          metrics: {},
          results: [],
          error_type: "vector_unavailable",
          created_at: "2026-12-13T00:00:01Z",
          completed_at: "2026-12-13T00:00:02Z",
        });
        return route.fulfill(
          reply({ message: "Synthetic retrieval failure" }, 503),
        );
      }
      const completed = {
        id: "evaluation-run-completed",
        evaluation_set_id: evaluationSetId,
        status: "completed",
        strategy: "hybrid",
        top_k: 8,
        metrics: {
          case_count: 1,
          precision_at_k: 0.5,
          recall_at_k: 1,
          mean_reciprocal_rank: 1,
        },
        results: [],
        error_type: null,
        created_at: "2026-12-13T00:00:03Z",
        completed_at: "2026-12-13T00:00:04Z",
      };
      evaluationRuns.unshift(completed);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(completed),
      });
    }
    if (path === `${ragPath}/models`) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          configured: true,
          comparison_enabled: true,
          provider: "ollama",
          models: ["synthetic-model-a", "synthetic-model-b"],
        }),
      });
    }
    if (path === `${ragPath}/model-comparisons`) {
      if (method === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: modelComparisons }),
        });
      }
      modelComparisonAttempts += 1;
      if (options.failFirstModelComparison && modelComparisonAttempts === 1) {
        modelComparisons.unshift({
          id: "comparison-failed",
          query: "What is the synthetic result?",
          status: "failed",
          error_type: "provider_unavailable",
          results: [],
          evidence: [],
          knowledge_base_ids: ["kb-phase14"],
          prompt_template_id: null,
          strategy: "hybrid",
          top_k: 8,
          created_at: "2026-12-13T00:00:01Z",
          completed_at: "2026-12-13T00:00:02Z",
        });
        return route.fulfill(
          reply({ message: "Synthetic provider failure" }, 503),
        );
      }
      const completed = {
        id: "comparison-completed",
        query: "What is the synthetic result?",
        status: "partial",
        error_type: null,
        results: [
          {
            model: "synthetic-model-a",
            status: "completed",
            answer: "The result is 42.",
            error_type: null,
          },
          {
            model: "synthetic-model-b",
            status: "failed",
            answer: null,
            error_type: "provider_timeout",
          },
        ],
        evidence: [],
        knowledge_base_ids: ["kb-phase14"],
        prompt_template_id: null,
        strategy: "hybrid",
        top_k: 8,
        created_at: "2026-12-13T00:00:03Z",
        completed_at: "2026-12-13T00:00:04Z",
      };
      modelComparisons.unshift(completed);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify(completed),
      });
    }
    if (path === `${ragPath}/conversations`) {
      if (method === "POST") {
        conversationCreated = true;
        return route.fulfill({
          ...reply({}),
          body: JSON.stringify(conversation),
        });
      }
      return route.fulfill({
        ...reply({}),
        body: JSON.stringify({
          items: conversationCreated ? [conversation] : [],
        }),
      });
    }
    if (path === `${ragPath}/conversations/${conversation.id}`) {
      return route.fulfill({
        ...reply({}),
        body: JSON.stringify({ conversation, turns: answered ? [run] : [] }),
      });
    }
    if (path === `${ragPath}/conversations/${conversation.id}/turns/stream`) {
      answered = true;
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `event: delta\ndata: {"text":"The synthetic result is 42. "}\n\nevent: complete\ndata: ${JSON.stringify(run)}\n\n`,
      });
    }
    return route.fulfill(
      reply({ message: "Not mocked by Phase 14 browser test" }, 404),
    );
  });
  return {
    draftSaveAttempts: () => draftSaveAttempts,
    versionWrites: () => versionWrites,
    mutationAttempts: () => ({
      promptCreateAttempts,
      promptUpdateAttempts,
      promptDeleteAttempts,
      evaluationCreateAttempts,
      evaluationDeleteAttempts,
      evaluationRunAttempts,
      modelComparisonAttempts,
      pipelineCancelAttempts,
    }),
  };
}

function emptyDraft(): DraftState {
  return {
    definition: { schema_version: 1, nodes: [], edges: [] },
    revision: 0,
    updated_at: null,
  };
}

test("builder recovers a failed autosave and restores the saved draft after reload", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const draft = emptyDraft();
  const state = await mockPhase14Api(page, draft, { failFirstDraftSave: true });
  await page.goto("/w/phase14/pipelines/pipeline-phase14");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
  await page.getByRole("button", { name: /Emit event/ }).click();
  await expect(
    page.getByRole("button", { name: "Save version" }),
  ).toBeDisabled();
  await expect(
    page.getByText("Draft autosave failed.", { exact: false }),
  ).toBeVisible();
  expect(state.versionWrites()).toBe(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(state.draftSaveAttempts).toBe(2);
  await expect(page.getByText("Draft saved at revision 1")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(page.getByText("Draft saved at revision 1")).toBeVisible();
});

test("Playground streams a cited synthetic answer through the browser", async ({
  page,
}) => {
  await mockPhase14Api(page, emptyDraft());
  await page.goto("/w/phase14/rag");
  await expect(
    page.getByRole("link", { name: "AI playground" }),
  ).toHaveAttribute("href", "/w/phase14/rag");
  await page.getByRole("button", { name: "Start a conversation" }).click();
  await page.getByRole("checkbox", { name: /synthetic source/i }).check();
  await page.getByLabel("Your question").fill("What is the synthetic result?");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(
    page.getByText("The synthetic result is 42. [chunk-1234]"),
  ).toBeVisible();
  await expect(page.getByText(/10 input \/ 10 output tokens/)).toBeVisible();
});

test("Playground cancels an in-flight answer and keeps the question available", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await mockPhase14Api(page, emptyDraft());
  let notifyStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    notifyStarted = resolve;
  });
  let releaseStream: () => void = () => undefined;
  const heldStream = new Promise<void>((resolve) => {
    releaseStream = resolve;
  });
  await page.route("**/api/backend/**/turns/stream", async (route) => {
    notifyStarted();
    await heldStream;
    await route.abort("failed").catch(() => undefined);
  });
  await page.goto("/w/phase14/rag");
  await page.getByRole("button", { name: "Start a conversation" }).click();
  await page.getByRole("checkbox", { name: /synthetic source/i }).check();
  const question = "What is the synthetic result?";
  await page.getByLabel("Your question").fill(question);
  await page.getByRole("button", { name: "Ask" }).click();
  await started;
  await page.getByRole("button", { name: "Cancel answer" }).click();
  releaseStream();
  await expect(
    page.getByRole("button", { name: "Cancel answer" }),
  ).toBeHidden();
  await expect(page.getByLabel("Your question")).toHaveValue(question);
});

test("concurrent editors reject a stale draft and recover on reopen", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const draft = emptyDraft();
  const first = await mockPhase14Api(page, draft);
  const secondPage = await context.newPage();
  const second = await mockPhase14Api(secondPage, draft);
  const route = "/w/phase14/pipelines/pipeline-phase14";
  await Promise.all([page.goto(route), secondPage.goto(route)]);
  await page.getByRole("button", { name: "Visual builder" }).click();
  await secondPage.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
  await expect(
    secondPage.getByLabel("Interactive pipeline canvas"),
  ).toBeVisible();

  await page.getByRole("button", { name: /Emit event/ }).click();
  await expect.poll(first.draftSaveAttempts, { timeout: 20_000 }).toBe(1);
  await expect(page.getByText("Draft saved at revision 1")).toBeVisible();
  expect(first.draftSaveAttempts()).toBe(1);

  await secondPage.getByRole("button", { name: /Emit event/ }).click();
  await expect(
    secondPage.getByText(/Another editor saved a newer draft revision/),
  ).toBeVisible();
  await expect(
    secondPage.getByRole("button", { name: "Save version" }),
  ).toBeDisabled();
  expect(second.draftSaveAttempts()).toBe(1);
  expect(second.versionWrites()).toBe(0);

  secondPage.once("dialog", (dialog) => void dialog.accept());
  await secondPage.getByRole("button", { name: "Close", exact: true }).click();
  await secondPage.getByRole("button", { name: "Visual builder" }).click();
  await expect(secondPage.getByText("Draft saved at revision 1")).toBeVisible();
});

test("builder and Playground remain usable across the responsive matrix", async ({
  page,
  browserName,
}) => {
  test.setTimeout(180_000);
  await mockPhase14Api(page, emptyDraft());
  await page.goto("/w/phase14/pipelines/pipeline-phase14");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
  const task = page.getByRole("button", { name: /Emit event/ });
  await task.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
    await page.locator(".react-flow__controls-fitview").click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `Builder document overflows at ${width}px: ${await page.evaluate(() =>
        Array.from(document.querySelectorAll("body *"))
          .filter(
            (element) => element.getBoundingClientRect().right > innerWidth + 1,
          )
          .slice(0, 8)
          .map(
            (element) =>
              `${element.tagName}.${element.className}=${Math.round(element.getBoundingClientRect().right)}`,
          )
          .join(", "),
      )}`,
    ).toBeLessThanOrEqual(width + 1);
    if (browserName === "chromium") {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `../../docs/frontend/screenshots/phase14-builder-${width}.png`,
        fullPage: true,
      });
    }
  }
  if (browserName === "chromium") {
    await page.setViewportSize({ width: 1440, height: 900 });
    const builderAxe = await new AxeBuilder({ page }).analyze();
    expect(
      builderAxe.violations.filter((item) =>
        ["critical", "serious"].includes(item.impact ?? ""),
      ),
    ).toEqual([]);
  }

  await page.goto("/w/phase14/rag");
  await page.getByRole("button", { name: "Start a conversation" }).click();
  await expect(page.getByLabel("Your question")).toBeVisible();
  for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `Playground document overflows at ${width}px: ${await page.evaluate(() =>
        Array.from(document.querySelectorAll("body *"))
          .filter(
            (element) => element.getBoundingClientRect().right > innerWidth + 1,
          )
          .slice(0, 8)
          .map(
            (element) =>
              `${element.tagName}.${element.className}=${Math.round(element.getBoundingClientRect().right)}`,
          )
          .join(", "),
      )}`,
    ).toBeLessThanOrEqual(width + 1);
    if (browserName === "chromium") {
      await page.screenshot({
        path: `../../docs/frontend/screenshots/phase14-playground-${width}.png`,
        fullPage: true,
      });
    }
  }
  if (browserName === "chromium") {
    const playgroundAxe = await new AxeBuilder({ page }).analyze();
    expect(
      playgroundAxe.violations.filter((item) =>
        ["critical", "serious"].includes(item.impact ?? ""),
      ),
    ).toEqual([]);
  }
});

test("prompt management preserves edits and retries failed create, update, and delete", async ({
  page,
  browserName,
}) => {
  const state = await mockPhase14Api(page, emptyDraft(), {
    failFirstPromptCreate: true,
    failFirstPromptUpdate: true,
    failFirstPromptDelete: true,
  });
  await page.goto("/w/phase14/rag");
  const promptTab = page.getByRole("button", { name: "Prompt templates" });
  await promptTab.focus();
  await page.keyboard.press("Enter");
  if (browserName === "chromium") {
    const promptAxe = await new AxeBuilder({ page }).analyze();
    expect(
      promptAxe.violations.filter((item) =>
        ["critical", "serious"].includes(item.impact ?? ""),
      ),
    ).toEqual([]);
  }
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Grounded");
  await page
    .getByRole("textbox", { name: "Template", exact: true })
    .fill("Answer from evidence: {{question}}");
  const createPrompt = page.getByRole("button", { name: "Create template" });
  await createPrompt.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Could not save this prompt template"),
  ).toBeVisible();
  const retryPromptSave = page.getByRole("button", { name: "Retry save" });
  await retryPromptSave.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Grounded", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Prompt template saved." }),
  ).toBeAttached();

  const editPrompt = page.getByRole("button", { name: "Edit", exact: true });
  await editPrompt.focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Grounded v2");
  const savePromptChanges = page.getByRole("button", { name: "Save changes" });
  await savePromptChanges.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Could not save this prompt template"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry save" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Grounded v2", { exact: true })).toBeVisible();

  const deletePrompt = page.getByRole("button", {
    name: "Delete Grounded v2",
  });
  await deletePrompt.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Could not delete this prompt template"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry delete" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Grounded v2", { exact: true })).toBeHidden();
  expect(state.mutationAttempts()).toMatchObject({
    promptCreateAttempts: 2,
    promptUpdateAttempts: 2,
    promptDeleteAttempts: 2,
  });
});

test("evaluation creation, deletion, and runs recover and expose persisted run errors", async ({
  page,
  browserName,
}) => {
  const state = await mockPhase14Api(page, emptyDraft(), {
    failFirstEvaluationCreate: true,
    failFirstEvaluationDelete: true,
    failFirstEvaluationRun: true,
  });
  await page.goto("/w/phase14/rag");
  await page.getByRole("checkbox", { name: /synthetic source/i }).check();
  await page.getByRole("button", { name: "Evaluations" }).click();
  if (browserName === "chromium") {
    const evaluationAxe = await new AxeBuilder({ page }).analyze();
    expect(
      evaluationAxe.violations.filter((item) =>
        ["critical", "serious"].includes(item.impact ?? ""),
      ),
    ).toEqual([]);
  }
  await page
    .getByRole("textbox", { name: "Set name", exact: true })
    .fill("Synthetic set");
  await page
    .getByRole("textbox", { name: "Test query", exact: true })
    .fill("What is the synthetic result?");
  await page
    .getByRole("textbox", {
      name: "Expected document IDs (comma-separated UUIDs)",
      exact: true,
    })
    .fill("document-phase14");
  await page.getByRole("button", { name: "Create evaluation set" }).click();
  await expect(
    page.getByText("Could not create this evaluation set"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry create" }).click();
  await expect(page.getByText("Synthetic set", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Evaluation run failed")).toBeVisible();
  await expect(page.getByText("vector_unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Retry evaluation" }).click();
  await expect(page.getByText("completed", { exact: true })).toBeVisible();
  await expect(page.getByText("failed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Delete Synthetic set" }).click();
  await expect(
    page.getByText("Could not delete this evaluation set"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry delete" }).click();
  await expect(page.getByText("Synthetic set", { exact: true })).toBeHidden();
  expect(state.mutationAttempts()).toMatchObject({
    evaluationCreateAttempts: 2,
    evaluationRunAttempts: 2,
    evaluationDeleteAttempts: 2,
  });
});

test("model comparison retries provider failure and reports partial model results", async ({
  page,
  browserName,
}) => {
  const state = await mockPhase14Api(page, emptyDraft(), {
    failFirstModelComparison: true,
  });
  await page.goto("/w/phase14/rag");
  await page.getByRole("checkbox", { name: /synthetic source/i }).check();
  await page.getByRole("button", { name: "Compare models" }).click();
  if (browserName === "chromium") {
    const comparisonAxe = await new AxeBuilder({ page }).analyze();
    expect(
      comparisonAxe.violations.filter((item) =>
        ["critical", "serious"].includes(item.impact ?? ""),
      ),
    ).toEqual([]);
  }
  await page.getByRole("checkbox", { name: "synthetic-model-a" }).check();
  await page.getByRole("checkbox", { name: "synthetic-model-b" }).check();
  await page
    .getByRole("textbox", { name: "Comparison question", exact: true })
    .fill("What is the synthetic result?");
  await page.getByRole("button", { name: "Run model comparison" }).click();
  await expect(page.getByText("Model comparison failed")).toBeVisible();
  await expect(page.getByText("provider_unavailable")).toBeVisible();
  await page.getByRole("button", { name: "Retry comparison" }).click();
  await expect(page.getByText("Comparison: partial")).toBeVisible();
  await expect(page.getByText("provider_timeout")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Recent model comparisons" }),
  ).toContainText("failed");
  expect(state.mutationAttempts().modelComparisonAttempts).toBe(2);
});

test("keyboard users can add and connect pipeline tasks without dragging", async ({
  page,
}) => {
  await mockPhase14Api(page, emptyDraft());
  await page.goto("/w/phase14/pipelines/pipeline-phase14");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible();
  const addTask = page.getByRole("button", { name: /Emit event/ });
  await addTask.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(3);

  const source = page.getByLabel("Connect from task");
  await source.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const target = page.getByLabel("Connect to task");
  await target.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const connect = page.getByRole("button", { name: "Connect tasks" });
  await connect.focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Connected Start to Emit event." }),
  ).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
});

test("headed builder control focus probe for Orca", async ({ page }) => {
  test.skip(
    process.env.CORE_ORCA_ACCEPTANCE !== "1",
    "Run with a headed X11 browser and Orca to inspect spoken focus events.",
  );
  await mockPhase14Api(page, emptyDraft());
  await page.goto("/w/phase14/pipelines/pipeline-phase14");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible({
    timeout: 30000,
  });
  // Allow a human tester to confirm Orca has moved to the headed browser.
  await page.waitForTimeout(45000);
  await page.bringToFront();
  await page.goto("/w/phase14/pipelines/pipeline-phase14");
  await page.getByRole("button", { name: "Visual builder" }).click();
  await expect(page.getByLabel("Interactive pipeline canvas")).toBeVisible({
    timeout: 30000,
  });

  async function tabTo(control: ReturnType<typeof page.getByRole>) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (
        await control.evaluate((element) => element === document.activeElement)
      ) {
        return;
      }
      await page.keyboard.press("Tab");
    }
    throw new Error("The builder control was not reachable with Tab");
  }

  for (const control of [
    page.getByRole("button", { name: /Emit event/ }),
    page.getByLabel("Connect from task"),
    page.getByLabel("Connect to task"),
    page.getByRole("button", { name: "Connect tasks" }),
  ]) {
    await tabTo(control);
    await expect(control).toBeFocused();
    // Orca speaks asynchronously after a user's Tab key moves focus.
    await page.waitForTimeout(1200);
  }
  await expect(page.getByLabel("Connect tasks without dragging")).toBeVisible();
  const addTask = page.getByRole("button", { name: /Emit event/ });
  await addTask.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  const source = page.getByLabel("Connect from task");
  await source.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const target = page.getByLabel("Connect to task");
  await target.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const connect = page.getByRole("button", { name: "Connect tasks" });
  await connect.focus();
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Connected Start to Emit event." }),
  ).toBeVisible();
  await page.waitForTimeout(2500);
});

test("pipeline run cancellation retries and failed runs announce their error details", async ({
  page,
}) => {
  const state = await mockPhase14Api(page, emptyDraft(), {
    failFirstPipelineCancel: true,
  });
  await page.goto("/w/phase14/pipeline-runs/run-phase14");
  await expect(
    page.getByRole("status").filter({ hasText: "running" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(
    page.getByText("Could not cancel this pipeline run"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry cancellation" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "cancelled" }),
  ).toBeVisible();
  expect(state.mutationAttempts().pipelineCancelAttempts).toBe(2);

  await page.goto("/w/phase14/pipeline-runs/run-phase14");
  expect(state.mutationAttempts().pipelineCancelAttempts).toBe(2);
});

test("pipeline run details expose persisted failure status and error code", async ({
  page,
}) => {
  await mockPhase14Api(page, emptyDraft(), { pipelineRunStatus: "failed" });
  await page.goto("/w/phase14/pipeline-runs/run-phase14");
  await expect(
    page.getByRole("status").filter({ hasText: "failed" }),
  ).toBeVisible();
  const runError = page.getByRole("region", { name: "Run error" });
  await expect(runError.getByRole("alert")).toContainText("TASK_FAILED");
  await expect(runError.getByRole("alert")).toContainText(
    "Synthetic task failure.",
  );
});
