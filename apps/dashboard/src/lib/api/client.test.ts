import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function response(data: unknown): Response {
  return new Response(
    JSON.stringify({ data, meta: { request_id: "request-1" } }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}

function directResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("response shape recovery", () => {
  it("rejects a malformed notification page before it reaches the workspace shell", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response([])));
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await expect(api.notifications("workspace-1")).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
      requestId: "request-1",
    });
  });

  it("rejects malformed readiness dependencies before rendering the overview", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(directResponse({ status: "ready" })),
    );

    await expect(api.readiness()).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });
});

describe("connector operation API client", () => {
  it("loads a workspace-scoped data source by its id for setup resumption", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        response({ id: "source-1", credential_id: "credential-1" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const source = await api.dataSource("workspace/id", "source/id");

    expect(source.data.id).toBe("source-1");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2Fid/data-sources/source%2Fid",
    );
  });

  it("uses the workspace-scoped endpoints and keeps preview and sync payload shapes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ success: true, sample_count: 2 }))
      .mockResolvedValueOnce(response({ streams: [] }))
      .mockResolvedValueOnce(response({ records: [{ id: 7 }], count: 1 }))
      .mockResolvedValueOnce(response({ id: "run-1", status: "succeeded" }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.testDataSource("workspace/id", "source id");
    const discovered = await api.discoverDataSource(
      "workspace/id",
      "source id",
    );
    const preview = await api.previewDataSource("workspace/id", "source id", {
      stream: "users",
      limit: 12,
    });

    await api.syncDataSource("workspace/id", "source id", {
      mode: "incremental",
      batch_size: 80,
    });

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/backend/workspaces/workspace%2Fid/data-sources/source%20id/test",
      "/api/backend/workspaces/workspace%2Fid/data-sources/source%20id/discover",
      "/api/backend/workspaces/workspace%2Fid/data-sources/source%20id/preview?limit=12&stream=users",
      "/api/backend/workspaces/workspace%2Fid/data-sources/source%20id/sync",
    ]);
    expect(discovered.data.streams).toEqual([]);
    expect(preview.data.records).toEqual([{ id: 7 }]);
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      mode: "incremental",
      batch_size: 80,
    });
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBeUndefined();
  });

  it("preserves backend list envelopes for runs, batches, checkpoints and raw files", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([]));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const runs = await api.ingestionRuns("workspace", "source");
    const batches = await api.ingestionBatches(
      "workspace",
      "source",
      "run/id",
      { pageSize: 50 },
    );
    const checkpoints = await api.dataSourceCheckpoints("workspace", "source");
    const files = await api.rawFiles("workspace", "source");

    expect(runs.data).toEqual([]);
    expect(batches.data).toEqual([]);
    expect(checkpoints.data).toEqual([]);
    expect(files.data).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/backend/workspaces/workspace/data-sources/source/runs?page=1&page_size=20",
      "/api/backend/workspaces/workspace/data-sources/source/runs/run%2Fid/batches?page=1&page_size=50",
      "/api/backend/workspaces/workspace/data-sources/source/checkpoints",
      "/api/backend/workspaces/workspace/data-sources/source/files?page=1&page_size=20",
    ]);
  });

  it("uses the source-and-run path for detail, cancel and retry", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ id: "run-1", status: "failed" }))
      .mockResolvedValueOnce(response({ id: "run-1", status: "cancelled" }))
      .mockResolvedValueOnce(response({ id: "run-2", status: "running" }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.ingestionRun("workspace", "source", "run/one");
    await api.cancelIngestionRun("workspace", "source", "run/one");
    await api.retryIngestionRun("workspace", "source", "run/one");

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [
        "/api/backend/workspaces/workspace/data-sources/source/runs/run%2Fone",
        undefined,
      ],
      [
        "/api/backend/workspaces/workspace/data-sources/source/runs/run%2Fone/cancel",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/data-sources/source/runs/run%2Fone/retry",
        "POST",
      ],
    ]);
  });

  it("sends the signed inbound webhook headers without inventing a status route", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        response({ accepted: true, duplicate: false, receipt_id: "receipt-1" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const result = await api.receiveWebhook(
      "workspace",
      "source",
      { event: "created" },
      { idempotencyKey: "event-1", signature: "sha256=signature" },
    );

    expect(result.data).toEqual({
      accepted: true,
      duplicate: false,
      receipt_id: "receipt-1",
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace/data-sources/source/webhook",
    );
    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get("Idempotency-Key")).toBe("event-1");
    expect(headers.get("X-Webhook-Signature")).toBe("sha256=signature");
  });
});

describe("streamed RAG answer API client", () => {
  it("parses incremental text and returns the persisted completion", async () => {
    const run = {
      id: "run-1",
      conversation_id: "conversation-1",
      query: "What happened?",
      answer: "The event happened. [chunk-1]",
      status: "completed",
      strategy: "hybrid",
      top_k: 5,
      knowledge_base_ids: ["kb-1"],
      evidence: [],
      citations: [],
      provider: "ollama",
      model: "qwen3",
      input_tokens: 12,
      output_tokens: 7,
      error_type: null,
      prompt_template_id: null,
      created_at: "2026-12-09T00:00:00Z",
      completed_at: "2026-12-09T00:00:01Z",
    };
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('event: delta\ndata: {"text":"The event "}\n'),
        );
        controller.enqueue(
          encoder.encode(
            `\nevent: delta\ndata: {"text":"happened."}\n\nevent: complete\ndata: ${JSON.stringify(run)}\n\n`,
          ),
        );
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });
    const onText = vi.fn();

    const result = await api.streamRagAnswerTurn(
      "workspace/id",
      "conversation/id",
      {
        query: "What happened?",
        knowledge_base_ids: ["kb-1"],
        strategy: "hybrid",
        top_k: 5,
      },
      onText,
    );

    expect(result.id).toBe("run-1");
    expect(onText.mock.calls.flat()).toEqual(["The event ", "happened."]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2Fid/rag/conversations/conversation%2Fid/turns/stream",
    );
  });
});

describe("knowledge base detail API client", () => {
  it("requests ACL-scoped index stats and document chunks", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        directResponse({
          provider: "openai",
          model: "text-embedding-3-small",
          dimension: 1536,
          point_count: 7,
        }),
      )
      .mockResolvedValueOnce(
        directResponse({
          items: [
            {
              id: "chunk-1",
              ordinal: 0,
              text: "visible text",
              source_start: 0,
              source_end: 12,
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const stats = await api.knowledgeBaseIndexStats("workspace/id", "kb/id");
    const chunks = await api.knowledgeBaseDocumentChunks(
      "workspace/id",
      "kb/id",
      "document/id",
    );

    expect(stats.point_count).toBe(7);
    expect(chunks.items[0]?.text).toBe("visible text");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/backend/workspaces/workspace%2Fid/knowledge-bases/kb%2Fid/index-stats",
      "/api/backend/workspaces/workspace%2Fid/knowledge-bases/kb%2Fid/documents/document%2Fid/chunks",
    ]);
  });
});

describe("pipeline builder API client", () => {
  it("loads the executable node catalog and templates", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response([
          {
            key: "source.extract",
            label: "Extract source",
            category: "source",
            description: "Persist source records.",
            required_config: ["source_id"],
          },
        ]),
      )
      .mockResolvedValueOnce(
        response([
          {
            key: "ingest-and-verify",
            name: "Source ingestion and manifest verification",
            description: "Extract and verify.",
            node_types: ["source.extract", "storage.verify_manifest"],
            required_config: ["source_id"],
          },
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const taskTypes = await api.pipelineTaskTypes("workspace/id");
    const templates = await api.pipelineTemplates("workspace/id");

    expect(taskTypes[0]?.key).toBe("source.extract");
    expect(templates[0]?.key).toBe("ingest-and-verify");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/backend/workspaces/workspace%2Fid/task-types",
      "/api/backend/workspaces/workspace%2Fid/pipeline-templates",
    ]);
  });

  it("creates a pipeline from a template without sending credentials", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        pipeline: { id: "pipeline-1" },
        version: { id: "version-1" },
        template_key: "ingest-and-verify",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const result = await api.createPipelineFromTemplate(
      "workspace/id",
      "ingest/and verify",
      { name: "CSV intake", source_id: "source-1" },
    );

    expect(result.data.template_key).toBe("ingest-and-verify");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2Fid/pipelines/from-template/ingest%2Fand%20verify",
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      name: "CSV intake",
      source_id: "source-1",
    });
  });

  it("loads and revision-checks persisted builder drafts", async () => {
    const draft = {
      definition: { schema_version: 1, nodes: [], edges: [] },
      revision: 3,
      updated_at: "2026-12-13T00:00:00Z",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(draft))
      .mockResolvedValueOnce(response({ ...draft, revision: 4 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const loaded = await api.pipelineDraft("workspace", "pipeline/id");
    const saved = await api.savePipelineDraft("workspace", "pipeline/id", {
      definition: draft.definition,
      expected_revision: loaded.data.revision,
    });

    expect(saved.data.revision).toBe(4);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline%2Fid/draft",
        undefined,
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline%2Fid/draft",
        "PUT",
      ],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      definition: draft.definition,
      expected_revision: 3,
    });
  });
});

describe("storage upload API client", () => {
  it("forwards an abort signal for cancellable direct uploads", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        id: "object-1",
        object_key: "workspaces/workspace/documents/file.txt",
        checksum_sha256: "a".repeat(64),
        byte_size: 7,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });
    const controller = new AbortController();

    await api.uploadStorageObject(
      "workspace",
      {
        connection_id: "connection-1",
        layer: "documents",
        filename: "file.txt",
        content_type: "text/plain",
        content_base64: "eA==",
        idempotency_key: "upload-1",
      },
      controller.signal,
    );

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace/storage/uploads",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();
  });

  it("sends external LLM consent separately from embedding consent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        id: "object-1",
        object_key: "workspaces/workspace/documents/file.txt",
        checksum_sha256: "a".repeat(64),
        byte_size: 7,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.uploadStorageObject("workspace", {
      connection_id: "connection-1",
      layer: "documents",
      filename: "file.txt",
      content_type: "text/plain",
      content_base64: "eA==",
      idempotency_key: "upload-1",
      external_embedding_allowed: false,
      external_llm_allowed: true,
    });

    expect(
      JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)),
    ).toMatchObject({
      external_embedding_allowed: false,
      external_llm_allowed: true,
    });
  });
});

describe("RAG API client", () => {
  it("uses workspace-scoped conversation and answer routes with direct responses", async () => {
    const conversation = {
      id: "conversation-1",
      workspace_id: "workspace/id",
      title: "Annual reports",
      created_at: "2026-12-09T00:00:00Z",
      updated_at: "2026-12-09T00:00:00Z",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [conversation] })),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(conversation)))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ conversation, turns: [] })),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "run-1",
            conversation_id: conversation.id,
            query: "Question",
            answer: "Answer",
            status: "completed",
            strategy: "hybrid",
            knowledge_base_ids: ["kb-1"],
            evidence: [],
            citations: [],
            provider: "openai",
            model: "configured-model",
            input_tokens: 3,
            output_tokens: 2,
            error_type: null,
            created_at: "2026-12-09T00:00:00Z",
            completed_at: "2026-12-09T00:00:01Z",
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const timeoutSpy = vi.spyOn(AbortSignal, "timeout");

    await api.ragConversations("workspace/id");
    await api.createRagConversation("workspace/id", "Annual reports");
    await api.ragConversation("workspace/id", "conversation/id");
    await api.answerRagTurn("workspace/id", "conversation/id", {
      query: "Question",
      knowledge_base_ids: ["kb-1"],
      strategy: "hybrid",
      top_k: 8,
    });
    expect(timeoutSpy).toHaveBeenLastCalledWith(180_000);

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      ["/api/backend/workspaces/workspace%2Fid/rag/conversations", undefined],
      ["/api/backend/workspaces/workspace%2Fid/rag/conversations", "POST"],
      [
        "/api/backend/workspaces/workspace%2Fid/rag/conversations/conversation%2Fid",
        undefined,
      ],
      [
        "/api/backend/workspaces/workspace%2Fid/rag/conversations/conversation%2Fid/turns",
        "POST",
      ],
    ]);
    expect(
      JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body)),
    ).toMatchObject({
      query: "Question",
      knowledge_base_ids: ["kb-1"],
      strategy: "hybrid",
      top_k: 8,
    });
  });
});

describe("dataset catalog API client", () => {
  it("loads workspace-scoped lineage without exposing storage locations", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        nodes: [{ id: "dataset-1", type: "dataset", label: "Orders" }],
        edges: [],
        truncated: false,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });
    const controller = new AbortController();

    const lineage = await api.datasetLineage(
      "workspace/id",
      "dataset/id",
      controller.signal,
    );

    expect(lineage.nodes[0]?.label).toBe("Orders");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2Fid/datasets/dataset%2Fid/lineage",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();
  });

  it("updates catalog metadata through the workspace-scoped dataset route", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response({
        id: "dataset-1",
        business_domain: "finance",
        catalog_tags: ["finance"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.updateDatasetCatalog("workspace/id", "dataset/id", {
      business_domain: "finance",
      catalog_tags: ["finance"],
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2Fid/datasets/dataset%2Fid/catalog",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      business_domain: "finance",
      catalog_tags: ["finance"],
    });
  });

  it("uses workspace-scoped routes for classification review and glossary changes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response([
          {
            field_name: "customer_email",
            classification: null,
            suggested_classification: "restricted",
            reviewed: false,
            reviewed_at: null,
          },
        ]),
      )
      .mockResolvedValueOnce(
        response({
          field_name: "customer_email",
          classification: "confidential",
          suggested_classification: "restricted",
          reviewed: true,
          reviewed_at: "2026-01-01T00:00:00Z",
        }),
      )
      .mockResolvedValueOnce(
        response({
          id: "term-1",
          term: "Customer",
          definition: "A person with an account.",
          dataset_id: "dataset-1",
          field_name: "customer_email",
        }),
      )
      .mockResolvedValueOnce(response({ id: "term-1", term: "Client" }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const classifications = await api.fieldClassifications(
      "workspace/id",
      "dataset/id",
    );
    await api.updateFieldClassification(
      "workspace/id",
      "dataset/id",
      "customer email",
      "confidential",
    );
    await api.createGlossaryTerm("workspace/id", {
      term: "Customer",
      definition: "A person with an account.",
      dataset_id: "dataset-1",
      field_name: "customer_email",
    });
    await api.updateGlossaryTerm("workspace/id", "term/id", {
      term: "Client",
    });

    expect(classifications[0]?.reviewed).toBe(false);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [
        "/api/backend/workspaces/workspace%2Fid/datasets/dataset%2Fid/classifications",
        undefined,
      ],
      [
        "/api/backend/workspaces/workspace%2Fid/datasets/dataset%2Fid/classifications",
        "PUT",
      ],
      ["/api/backend/workspaces/workspace%2Fid/glossary-terms", "POST"],
      [
        "/api/backend/workspaces/workspace%2Fid/glossary-terms/term%2Fid",
        "PATCH",
      ],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      field_name: "customer email",
      classification: "confidential",
    });
  });
});

describe("workspace invitation API client", () => {
  it("loads authenticated pending invitations and accepts by scoped ID", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response([
          {
            id: "invitation-1",
            workspace_id: "workspace-1",
            workspace_name: "Analytics",
            role_name: "Analyst",
            invited_by: "Workspace owner",
            expires_at: "2026-07-01T00:00:00Z",
          },
        ]),
      )
      .mockResolvedValueOnce(
        response({
          workspace_id: "workspace-1",
          status: "accepted",
          already_accepted: false,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const invitations = await api.pendingInvitations();
    await api.acceptPendingInvitation("invitation/1");

    expect(invitations).toHaveLength(1);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      ["/api/backend/invitations/pending", undefined],
      ["/api/backend/invitations/invitation%2F1/accept", "POST"],
    ]);
  });

  it("uses the preview and acceptance endpoints with token bodies", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          status: "pending",
          email: "member@example.test",
          workspace_name: "Analytics",
          role_name: "Analyst",
          invited_by: "Workspace owner",
          expires_at: "2026-07-01T00:00:00Z",
        }),
      )
      .mockResolvedValueOnce(
        response({
          workspace_id: "workspace-1",
          status: "accepted",
          already_accepted: false,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.invitationPreview("invite-token");
    await api.acceptInvitation("invite-token");

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      ["/api/backend/invitations/preview", "POST"],
      ["/api/backend/invitations/accept", "POST"],
    ]);
    expect(
      fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([{ token: "invite-token" }, { token: "invite-token" }]);
  });
});

describe("workspace onboarding API client", () => {
  it("completes onboarding through the workspace-scoped endpoint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        response({ workspace_id: "workspace/1", onboarding_completed: true }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    const result = await api.completeWorkspaceOnboarding("workspace/1");

    expect(result.data.onboarding_completed).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/backend/workspaces/workspace%2F1/onboarding/complete",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("POST");
  });
});

describe("pipeline orchestration API client", () => {
  it("uses workspace-scoped schedule and occurrence endpoints", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response({ id: "schedule-1" }))
      .mockResolvedValueOnce(response({ id: "schedule-1" }))
      .mockResolvedValueOnce(response([]));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });
    const payload = {
      cron_expression: "*/15 * * * *",
      timezone: "Africa/Nairobi",
      enabled: true,
      misfire_policy: "latest" as const,
      overlap_policy: "queue" as const,
      max_catch_up: 5,
      execution_parameters: {},
    };

    await api.pipelineSchedules("workspace", "pipeline");
    await api.createPipelineSchedule("workspace", "pipeline", payload);
    await api.updatePipelineSchedule("workspace", "pipeline", "schedule", {
      enabled: false,
    });
    await api.pipelineScheduleOccurrences("workspace", "pipeline", "schedule");

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline/schedules",
        undefined,
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline/schedules",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline/schedules/schedule",
        "PATCH",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline/schedules/schedule/occurrences?page=1&page_size=25",
        undefined,
      ],
    ]);
  });

  it("uses versioned workspace paths and submission idempotency headers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          valid: true,
          errors: [],
          warnings: [],
          execution_order: ["start", "end"],
        }),
      )
      .mockResolvedValueOnce(
        response({
          pipeline: { id: "pipeline-1" },
          version: { id: "version-1" },
        }),
      )
      .mockResolvedValueOnce(
        response({
          id: "run-1",
          status: "queued",
          pipeline_version_id: "version-1",
        }),
      )
      .mockResolvedValueOnce(
        response({
          id: "run-1",
          status: "running",
          cancellation_requested: true,
        }),
      )
      .mockResolvedValueOnce(
        response({
          id: "run-2",
          status: "queued",
          pipeline_version_id: "version-1",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.validatePipeline("workspace", "pipeline-1");
    await api.publishPipeline("workspace", "pipeline-1");
    await api.runPipeline(
      "workspace",
      "pipeline-1",
      { parameters: {} },
      "submission-1",
    );
    await api.cancelPipelineRun("workspace", "run-1");
    await api.replayPipelineRun("workspace", "run-1", "replay-1");

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/validate",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/publish",
        "POST",
      ],
      ["/api/backend/workspaces/workspace/pipelines/pipeline-1/run", "POST"],
      ["/api/backend/workspaces/workspace/pipeline-runs/run-1/cancel", "POST"],
      ["/api/backend/workspaces/workspace/pipeline-runs/run-1/replay", "POST"],
    ]);
    expect(
      new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get("Idempotency-Key"),
    ).toBe("submission-1");
    expect(
      new Headers(fetchMock.mock.calls[4]?.[1]?.headers).get("Idempotency-Key"),
    ).toBe("replay-1");
  });

  it("uses workspace-scoped lifecycle and version restoration routes", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ id: "pipeline-1", status: "paused" }))
      .mockResolvedValueOnce(
        response({ id: "pipeline-1", status: "published" }),
      )
      .mockResolvedValueOnce(response({ id: "pipeline-1", status: "archived" }))
      .mockResolvedValueOnce(
        response({ id: "pipeline-1", status: "published" }),
      )
      .mockResolvedValueOnce(response({ id: "pipeline-2", status: "draft" }))
      .mockResolvedValueOnce(response({ id: "version-2", version_number: 2 }))
      .mockResolvedValueOnce(
        response({
          base_version_id: "version-1",
          base_version_number: 1,
          target_version_id: "version-2",
          target_version_number: 2,
          identical: false,
          changed_paths: ["$.nodes[0].config"],
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("crypto", { randomUUID: () => "correlation-id" });

    await api.pausePipeline("workspace", "pipeline-1");
    await api.resumePipeline("workspace", "pipeline-1");
    await api.archivePipeline("workspace", "pipeline-1");
    await api.restorePipeline("workspace", "pipeline-1");
    await api.duplicatePipeline("workspace", "pipeline-1", {
      name: "Copy",
      description: null,
    });
    await api.restorePipelineVersion("workspace", "pipeline-1", "version-1");
    await api.comparePipelineVersions(
      "workspace",
      "pipeline-1",
      "version-1",
      "version-2",
    );

    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method]),
    ).toEqual([
      ["/api/backend/workspaces/workspace/pipelines/pipeline-1/pause", "POST"],
      ["/api/backend/workspaces/workspace/pipelines/pipeline-1/resume", "POST"],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/archive",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/restore",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/duplicate",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/versions/version-1/restore",
        "POST",
      ],
      [
        "/api/backend/workspaces/workspace/pipelines/pipeline-1/versions/compare?base_version_id=version-1&target_version_id=version-2",
        undefined,
      ],
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body))).toEqual({
      name: "Copy",
      description: null,
    });
  });
});
