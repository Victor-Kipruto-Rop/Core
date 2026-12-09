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

const dataset = {
  id: "dataset-example",
  workspace_id: workspace.id,
  name: "Customers",
  description: "Customer records",
  business_domain: "Analytics",
  catalog_tags: ["customers"],
  dataset_type: "table",
  storage_layer: "silver",
  status: "available",
  classification: "internal",
  record_count: 2,
  size_bytes: 64,
  schema_definition: {
    type: "object",
    properties: { customer_email: { type: "string" } },
  },
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

type GlossaryTerm = {
  id: string;
  workspace_id: string;
  term: string;
  definition: string;
  dataset_id: string | null;
  field_name: string | null;
  created_at: string;
  updated_at: string;
};

type FieldClassification = {
  field_name: string;
  classification: "public" | "internal" | "confidential" | "restricted" | null;
  suggested_classification:
    | "public"
    | "internal"
    | "confidential"
    | "restricted"
    | null;
  suggestion_reason: string | null;
  reviewed: boolean;
  reviewed_at: string | null;
};

function term(
  id: string,
  value: string,
  definition: string,
  datasetId: string | null = null,
  fieldName: string | null = null,
): GlossaryTerm {
  return {
    id,
    workspace_id: workspace.id,
    term: value,
    definition,
    dataset_id: datasetId,
    field_name: fieldName,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

async function mockCatalogApi(
  page: Page,
  options: { canUpdate?: boolean } = {},
) {
  let terms: GlossaryTerm[] =
    options.canUpdate === false
      ? [
          term(
            "existing-term",
            "Workspace definition",
            "A read-only glossary term.",
          ),
        ]
      : [];
  let currentDataset = { ...dataset };
  let fields: FieldClassification[] = [
    {
      field_name: "customer_email",
      classification: null,
      suggested_classification: "restricted",
      suggestion_reason: "Field name contains a sensitive-data indicator.",
      reviewed: false,
      reviewed_at: null,
    },
  ];
  let nextTermId = 1;
  const searchRequests: string[] = [];
  const mutations: string[] = [];
  const permissions = ["workspace.read", "datasets.read"];
  if (options.canUpdate !== false) permissions.push("datasets.update");

  const respond = (data: unknown, status = 200) =>
    ({
      status,
      contentType: "application/json",
      body: JSON.stringify({ data, meta: { request_id: "catalog-e2e" } }),
    }) as const;

  await page.route("**/api/backend/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/backend/", "");
    const method = route.request().method();

    if (path === "auth/me") {
      return route.fulfill(
        respond({
          id: "user-analyst",
          email: "analyst@example.test",
          display_name: "Catalog Analyst",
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
          role: options.canUpdate === false ? "viewer" : "editor",
          permissions,
          onboarding_completed: true,
        }),
      );
    }
    if (path === `workspaces/${workspace.id}/datasets`) {
      const search = url.searchParams.get("search")?.toLowerCase() ?? "";
      if (search) searchRequests.push(search);
      const datasets =
        `${currentDataset.name} ${currentDataset.description} ${currentDataset.business_domain} ${currentDataset.catalog_tags.join(" ")} customer_email`
          .toLowerCase()
          .includes(search)
          ? [currentDataset]
          : [];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: datasets,
          pagination: {
            page: 1,
            page_size: 25,
            total_items: datasets.length,
            total_pages: datasets.length ? 1 : 0,
          },
        }),
      });
    }
    if (
      path === `workspaces/${workspace.id}/datasets/${dataset.id}/catalog` &&
      method === "PATCH"
    ) {
      const payload = route.request().postDataJSON() as Partial<typeof dataset>;
      currentDataset = { ...currentDataset, ...payload };
      mutations.push("dataset-metadata:update");
      return route.fulfill(respond(currentDataset));
    }
    if (path === `workspaces/${workspace.id}/datasets/${dataset.id}`) {
      return route.fulfill(respond(currentDataset));
    }
    if (path === `workspaces/${workspace.id}/datasets/${dataset.id}/versions`) {
      return route.fulfill(
        respond([
          {
            id: "dataset-version-1",
            dataset_id: dataset.id,
            version_number: 1,
            pipeline_run_id: null,
            profile_summary: {
              profile_version: 1,
              record_count: 2,
              column_count: 1,
              columns: [
                {
                  name: "customer_email",
                  schema: { type: "string" },
                  missing_count: 0,
                  null_count: 0,
                  non_null_count: 2,
                  observed_types: ["string"],
                  suggested_classification: "restricted",
                  classification_reason:
                    "Field name contains a sensitive-data indicator.",
                  classification_review_required: true,
                },
              ],
            },
            checksum: "browser-fixture",
            record_count: 2,
            size_bytes: 64,
            created_at: "2026-01-01T00:00:00Z",
          },
        ]),
      );
    }
    if (path === `workspaces/${workspace.id}/datasets/${dataset.id}/lineage`) {
      return route.fulfill(
        respond({
          nodes: [
            { id: dataset.id, type: "dataset", label: dataset.name },
            { id: "source-1", type: "data_source", label: "Customer source" },
          ],
          edges: [{ source: "source-1", target: dataset.id, type: "produced" }],
          truncated: false,
        }),
      );
    }
    if (
      path ===
      `workspaces/${workspace.id}/datasets/${dataset.id}/classifications`
    ) {
      if (method === "GET") return route.fulfill(respond(fields));
      if (method === "PUT") {
        const payload = route.request().postDataJSON() as {
          field_name: string;
          classification: FieldClassification["classification"];
        };
        const existing = fields.find(
          (field) => field.field_name === payload.field_name,
        );
        if (!existing) {
          return route.fulfill(respond({ detail: "Not found" }, 404));
        }
        const updated: FieldClassification = {
          ...existing,
          classification: payload.classification,
          reviewed: true,
          reviewed_at: "2026-01-02T00:00:00Z",
        };
        fields = fields.map((field) =>
          field.field_name === updated.field_name ? updated : field,
        );
        mutations.push(`classification:${payload.classification}`);
        return route.fulfill(respond(updated));
      }
    }
    if (path === `workspaces/${workspace.id}/glossary-terms`) {
      if (method === "GET") {
        const search = url.searchParams.get("search")?.toLowerCase() ?? "";
        if (search) searchRequests.push(search);
        const matching = terms.filter((item) =>
          `${item.term} ${item.definition}`.toLowerCase().includes(search),
        );
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            data: matching,
            pagination: {
              page: 1,
              page_size: 25,
              total_items: matching.length,
              total_pages: matching.length ? 1 : 0,
            },
            meta: { request_id: "catalog-e2e" },
          }),
        });
      }
      if (method === "POST") {
        const payload = route.request().postDataJSON() as {
          term: string;
          definition: string;
          dataset_id: string | null;
          field_name: string | null;
        };
        const created = term(
          `term-${nextTermId++}`,
          payload.term,
          payload.definition,
          payload.dataset_id,
          payload.field_name,
        );
        terms = [...terms, created];
        mutations.push("glossary:create");
        return route.fulfill(respond(created, 201));
      }
    }
    if (
      path.startsWith(`workspaces/${workspace.id}/glossary-terms/`) &&
      method === "PATCH"
    ) {
      const id = path.split("/").at(-1);
      const payload = route.request().postDataJSON() as Partial<GlossaryTerm>;
      const updated = terms.find((item) => item.id === id);
      if (!updated) return route.fulfill(respond({ detail: "Not found" }, 404));
      Object.assign(updated, payload);
      mutations.push("glossary:update");
      return route.fulfill(respond(updated));
    }
    if (
      path.startsWith(`workspaces/${workspace.id}/glossary-terms/`) &&
      method === "DELETE"
    ) {
      const id = path.split("/").at(-1);
      terms = terms.filter((item) => item.id !== id);
      mutations.push("glossary:delete");
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill(
      respond({ message: "Not mocked by catalog E2E." }, 404),
    );
  });

  return { mutations, searchRequests };
}

test("catalog search finds a dataset by registered schema field", async ({
  page,
}) => {
  const api = await mockCatalogApi(page);
  await page.goto("/w/analytics/data-catalog");

  await expect(
    page.getByRole("heading", { name: "Data catalog" }),
  ).toBeVisible();
  await page
    .getByPlaceholder("Search names, tags, domains, and schema fields")
    .fill("customer_email");

  await expect(page.getByRole("link", { name: "Customers" })).toBeVisible();
  await expect.poll(() => api.searchRequests).toContain("customer_email");
});

test("classification review persists through the dashboard workflow", async ({
  page,
}) => {
  const api = await mockCatalogApi(page);
  await page.goto(`/w/analytics/datasets/${dataset.id}`);

  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await expect(page.getByText("Profiled records")).toBeVisible();
  await expect(
    page.getByText("Customer source produced Customers"),
  ).toBeVisible();

  await page
    .getByLabel("Description", { exact: true })
    .fill("Reviewed customer profile.");
  await page
    .getByLabel("Business domain", { exact: true })
    .fill("Customer analytics");
  await page.getByRole("textbox", { name: /^Tags/ }).fill("reviewed, customer");
  await page.getByRole("button", { name: "Save metadata" }).click();
  await expect(
    page.getByText("Catalog metadata saved.", { exact: true }),
  ).toBeVisible();
  expect(api.mutations).toContain("dataset-metadata:update");

  const classification = page.getByLabel("Classification for customer_email");
  await expect(classification).toHaveValue("");
  await classification.selectOption("confidential");

  await expect(
    page.getByRole("cell", { name: "confidential", exact: true }),
  ).toBeVisible();
  expect(api.mutations).toContain("classification:confidential");
});

test("glossary supports create, search, edit, and delete in the browser", async ({
  page,
}) => {
  const api = await mockCatalogApi(page);
  await page.goto("/w/analytics/data-catalog/glossary");

  await page.getByLabel("Term", { exact: true }).fill("Customer email");
  await page
    .getByLabel("Definition", { exact: true })
    .fill("The address used to contact a customer.");
  await page.getByLabel("Linked dataset (optional)").selectOption(dataset.id);
  await page.getByLabel(/Schema field \(optional\)/).fill("customer_email");
  await page.getByRole("button", { name: "Add term" }).click();

  await expect(page.getByRole("row", { name: /Customer email/ })).toContainText(
    "The address used to contact a customer.",
  );
  await page.getByLabel("Search glossary").fill("Customer email");
  await expect.poll(() => api.searchRequests).toContain("customer email");

  await page.getByRole("button", { name: "Edit" }).click();
  const editForm = page.getByRole("region", { name: "Edit glossary term" });
  await expect(editForm).toBeVisible();
  await editForm
    .getByRole("textbox", { name: "Definition" })
    .fill("The customer's preferred contact address.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("row", { name: /Customer email/ })).toContainText(
    "The customer's preferred contact address.",
  );

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByRole("heading", { name: "No glossary terms found" }),
  ).toBeVisible();
  expect(api.mutations).toEqual([
    "glossary:create",
    "glossary:update",
    "glossary:delete",
  ]);
});

test("read-only members cannot see catalog mutation controls", async ({
  page,
}) => {
  await mockCatalogApi(page, { canUpdate: false });
  await page.goto(`/w/analytics/datasets/${dataset.id}`);

  await expect(
    page.getByRole("heading", { name: "Field classifications" }),
  ).toBeVisible();
  await expect(page.getByText("Read only")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Catalog metadata" }),
  ).toHaveCount(0);

  await page.goto("/w/analytics/data-catalog/glossary");
  await expect(
    page.getByRole("heading", { name: "Business glossary" }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /Workspace definition/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Add a glossary term" }),
  ).toHaveCount(0);
});
