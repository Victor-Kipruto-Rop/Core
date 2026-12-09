import { ApiError, parseApiError } from "./errors";

type Envelope<T> = {
  data: T;
  meta?: { request_id?: string };
};

export const SESSION_EXPIRED_EVENT = "data-platform:session-expired";

async function request<T, TResponse = Envelope<T>>(
  path: string,
  options: RequestInit = {},
): Promise<TResponse> {
  const correlationId = crypto.randomUUID();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  headers.set("X-Correlation-ID", correlationId);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const timeoutSignal = AbortSignal.timeout(20_000);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;
  const response = await fetch(`/api/backend/${path.replace(/^\/+/, "")}`, {
    ...options,
    signal,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const requestId = response.headers.get("x-correlation-id");
  if (response.status === 204) {
    return {
      data: undefined as T,
      meta: { request_id: requestId ?? undefined },
    } as TResponse;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) {
      throw new ApiError(
        "The service returned an invalid response.",
        response.status,
        "INVALID_RESPONSE",
        requestId,
      );
    }
    payload = null;
  }
  if (!response.ok) {
    const error = parseApiError(payload, response.status, requestId);
    if (
      typeof window !== "undefined" &&
      (error.code === "SESSION_EXPIRED" ||
        (response.status === 401 &&
          /^workspaces(?:\/|$)/.test(path.replace(/^\/+/, ""))))
    ) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    throw error;
  }

  return payload as TResponse;
}

export const api = {
  me: async (signal?: AbortSignal) =>
    (await request<UserProfile>("auth/me", { signal })).data,
  refreshSession: async () =>
    request<{ refreshed: boolean }>("auth/refresh", {
      method: "POST",
    }).then((response) => response.data),
  invitationPreview: async (token: string) =>
    request<InvitationPreview>("invitations/preview", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  acceptInvitation: async (token: string) =>
    request<InvitationAcceptance>("invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  invitations: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceInvitation[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { signal },
    ).then((response) => response.data),
  createInvitation: async (
    workspaceId: string,
    payload: InvitationCreatePayload,
  ) =>
    request<InvitationCreateResult>(
      `workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ).then((response) => response.data),
  revokeInvitation: async (workspaceId: string, invitationId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" },
    ),
  workspaces: async (search?: string, signal?: AbortSignal) => {
    const query = new URLSearchParams({ page: "1", page_size: "100" });
    if (search) query.set("search", search);
    return request<Workspace[]>(`workspaces?${query}`, { signal });
  },
  createWorkspace: async (payload: WorkspaceCreatePayload) =>
    request<Workspace>("workspaces", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  workspaceContext: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceAccess>(
      `workspaces/${encodeURIComponent(workspaceId)}/context`,
      {
        signal,
      },
    ),
  workspaceSummary: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceSummary>(
      `workspaces/${encodeURIComponent(workspaceId)}/summary`,
      { signal },
    ),
  storageConnections: async (workspaceId: string, signal?: AbortSignal) =>
    request<StorageConnection[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/connections`,
      { signal },
    ).then((response) => response.data),
  storageOverview: async (workspaceId: string, signal?: AbortSignal) =>
    request<StorageOverview>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/overview`,
      { signal },
    ).then((response) => response.data),
  storageObjects: async (workspaceId: string, page = 1, signal?: AbortSignal) =>
    request<StorageObject[], StorageObjectPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/objects?page=${page}&page_size=25`,
      { signal },
    ),
  uploadStorageObject: async (
    workspaceId: string,
    payload: {
      connection_id: string;
      layer: "bronze" | "documents" | "artifacts";
      filename: string;
      content_type: string;
      content_base64: string;
      idempotency_key: string;
    },
  ) =>
    request<{
      id: string;
      object_key: string;
      checksum_sha256: string;
      byte_size: number;
    }>(`workspaces/${encodeURIComponent(workspaceId)}/storage/uploads`, {
      method: "POST",
      body: JSON.stringify(payload),
    }).then((response) => response.data),
  downloadSmallStorageObject: async (workspaceId: string, objectId: string) =>
    request<{
      id: string;
      filename: string;
      content_type: string;
      content_base64: string;
    }>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/objects/${encodeURIComponent(objectId)}/content`,
    ).then((response) => response.data),
  storageHolds: async (
    workspaceId: string,
    objectId: string,
    signal?: AbortSignal,
  ) =>
    request<StorageLegalHold[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/objects/${encodeURIComponent(objectId)}/holds`,
      { signal },
    ).then((response) => response.data),
  placeStorageHold: async (
    workspaceId: string,
    objectId: string,
    reason: string,
  ) =>
    request<StorageLegalHold>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/objects/${encodeURIComponent(objectId)}/holds`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ).then((response) => response.data),
  releaseStorageHold: async (
    workspaceId: string,
    holdId: string,
    reason: string,
  ) =>
    request<StorageLegalHold>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/holds/${encodeURIComponent(holdId)}/release`,
      { method: "POST", body: JSON.stringify({ reason }) },
    ).then((response) => response.data),
  createStorageConnection: async (
    workspaceId: string,
    payload: StorageConnectionCreatePayload,
  ) =>
    request<StorageConnection>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/connections`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  testStorageConnection: async (workspaceId: string, connectionId: string) =>
    request<{ connection_id: string; health_status: string }>(
      `workspaces/${encodeURIComponent(workspaceId)}/storage/connections/${encodeURIComponent(connectionId)}/test`,
      { method: "POST" },
    ).then((response) => response.data),
  credentialMetadata: async (workspaceId: string, signal?: AbortSignal) =>
    request<CredentialMetadata[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/credentials`,
      { signal },
    ).then((response) => response.data),
  createCredential: async (
    workspaceId: string,
    payload: { name: string; credential_type: string; plaintext_value: string },
  ) =>
    request<CredentialMetadata>(
      `workspaces/${encodeURIComponent(workspaceId)}/credentials`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  roles: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceRole[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/roles`,
      {
        signal,
      },
    ),
  readiness: async (signal?: AbortSignal) => {
    const response = await fetch("/api/backend/health/ready", {
      signal,
      cache: "no-store",
    });
    const value = (await response.json()) as ReadinessResponse;
    if (!response.ok && response.status !== 503) {
      throw new ApiError(
        "Service health could not be loaded.",
        response.status,
        "HEALTH_ERROR",
        null,
      );
    }
    return value;
  },
  connectors: async (signal?: AbortSignal) =>
    (await request<Connector[]>("connectors", { signal })).data,
  dataSources: async (
    workspaceId: string,
    page = 1,
    signal?: AbortSignal,
    search?: string,
  ) => {
    const query = new URLSearchParams({ page: String(page), page_size: "25" });
    if (search) query.set("search", search);
    return request<DataSource[], DataSourcePage>(
      `workspaces/${encodeURIComponent(workspaceId)}/data-sources?${query}`,
      { signal },
    );
  },
  testDataSource: async (workspaceId: string, sourceId: string) =>
    request<ConnectionTestResult>(
      `${dataSourcePath(workspaceId, sourceId)}/test`,
      { method: "POST" },
    ),
  discoverDataSource: async (workspaceId: string, sourceId: string) =>
    request<SchemaDiscoveryResult>(
      `${dataSourcePath(workspaceId, sourceId)}/discover`,
      { method: "POST" },
    ),
  previewDataSource: async (
    workspaceId: string,
    sourceId: string,
    options: { stream?: string; limit?: number; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      limit: String(options.limit ?? 20),
    });
    if (options.stream) query.set("stream", options.stream);
    return request<SourcePreview>(
      `${dataSourcePath(workspaceId, sourceId)}/preview?${query}`,
      { signal: options.signal },
    );
  },
  syncDataSource: async (
    workspaceId: string,
    sourceId: string,
    payload: SourceSyncPayload,
  ) =>
    request<IngestionRun>(`${dataSourcePath(workspaceId, sourceId)}/sync`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  ingestionRuns: async (
    workspaceId: string,
    sourceId: string,
    options: { page?: number; pageSize?: number; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: String(options.pageSize ?? 20),
    });
    return request<IngestionRun[], IngestionRunList>(
      `${dataSourcePath(workspaceId, sourceId)}/runs?${query}`,
      { signal: options.signal },
    );
  },
  ingestionRun: async (
    workspaceId: string,
    sourceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    request<IngestionRun>(
      `${dataSourcePath(workspaceId, sourceId)}/runs/${encodeURIComponent(runId)}`,
      { signal },
    ),
  cancelIngestionRun: async (
    workspaceId: string,
    sourceId: string,
    runId: string,
  ) =>
    request<IngestionRun>(
      `${dataSourcePath(workspaceId, sourceId)}/runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST" },
    ),
  retryIngestionRun: async (
    workspaceId: string,
    sourceId: string,
    runId: string,
  ) =>
    request<IngestionRun>(
      `${dataSourcePath(workspaceId, sourceId)}/runs/${encodeURIComponent(runId)}/retry`,
      { method: "POST" },
    ),
  ingestionBatches: async (
    workspaceId: string,
    sourceId: string,
    runId: string,
    options: { page?: number; pageSize?: number; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: String(options.pageSize ?? 20),
    });
    return request<IngestionBatch[], IngestionBatchList>(
      `${dataSourcePath(workspaceId, sourceId)}/runs/${encodeURIComponent(runId)}/batches?${query}`,
      { signal: options.signal },
    );
  },
  dataSourceCheckpoints: async (
    workspaceId: string,
    sourceId: string,
    signal?: AbortSignal,
  ) =>
    request<SourceCheckpoint[], SourceCheckpointList>(
      `${dataSourcePath(workspaceId, sourceId)}/checkpoints`,
      { signal },
    ),
  rawFiles: async (
    workspaceId: string,
    sourceId: string,
    options: { page?: number; pageSize?: number; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: String(options.pageSize ?? 20),
    });
    return request<RawFileManifest[], RawFileManifestList>(
      `${dataSourcePath(workspaceId, sourceId)}/files?${query}`,
      { signal: options.signal },
    );
  },
  receiveWebhook: async (
    workspaceId: string,
    sourceId: string,
    payload: Record<string, unknown> | Record<string, unknown>[],
    headers: { idempotencyKey: string; signature: string },
  ) =>
    request<WebhookReceiptResult>(
      `${dataSourcePath(workspaceId, sourceId)}/webhook`,
      {
        method: "POST",
        headers: {
          "Idempotency-Key": headers.idempotencyKey,
          "X-Webhook-Signature": headers.signature,
        },
        body: JSON.stringify(payload),
      },
    ),
  createDataSource: async (
    workspaceId: string,
    payload: DataSourceCreatePayload,
  ) =>
    request<DataSource>(
      `workspaces/${encodeURIComponent(workspaceId)}/data-sources`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  updateDataSource: async (
    workspaceId: string,
    sourceId: string,
    payload: Partial<
      Pick<
        DataSource,
        "name" | "description" | "configuration" | "sync_mode" | "status"
      >
    >,
  ) =>
    request<DataSource>(
      `workspaces/${encodeURIComponent(workspaceId)}/data-sources/${encodeURIComponent(sourceId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  deleteDataSource: async (workspaceId: string, sourceId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/data-sources/${encodeURIComponent(sourceId)}`,
      { method: "DELETE" },
    ),
  pipelines: async (
    workspaceId: string,
    options: { page?: number; search?: string; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: "25",
    });
    if (options.search) query.set("search", options.search);
    return request<Pipeline[], PipelinePage>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines?${query}`,
      { signal: options.signal },
    );
  },
  createPipeline: async (workspaceId: string, payload: PipelineCreatePayload) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  pipeline: async (
    workspaceId: string,
    pipelineId: string,
    signal?: AbortSignal,
  ) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}`,
      { signal },
    ),
  updatePipeline: async (
    workspaceId: string,
    pipelineId: string,
    payload: Partial<Pick<Pipeline, "name" | "description">>,
  ) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  pipelineVersions: async (
    workspaceId: string,
    pipelineId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineVersion[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/versions`,
        { signal },
      )
    ).data,
  comparePipelineVersions: async (
    workspaceId: string,
    pipelineId: string,
    baseVersionId: string,
    targetVersionId: string,
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({
      base_version_id: baseVersionId,
      target_version_id: targetVersionId,
    });
    return request<PipelineVersionComparison>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/versions/compare?${query}`,
      { signal },
    );
  },
  createPipelineVersion: async (
    workspaceId: string,
    pipelineId: string,
    payload: PipelineVersionCreatePayload,
  ) =>
    request<PipelineVersion>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/versions`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  validatePipeline: async (workspaceId: string, pipelineId: string) =>
    request<PipelineValidation>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/validate`,
      { method: "POST" },
    ),
  publishPipeline: async (workspaceId: string, pipelineId: string) =>
    request<PipelinePublishResult>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/publish`,
      { method: "POST" },
    ),
  pausePipeline: async (workspaceId: string, pipelineId: string) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/pause`,
      { method: "POST" },
    ),
  resumePipeline: async (workspaceId: string, pipelineId: string) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/resume`,
      { method: "POST" },
    ),
  archivePipeline: async (workspaceId: string, pipelineId: string) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/archive`,
      { method: "POST" },
    ),
  restorePipeline: async (workspaceId: string, pipelineId: string) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/restore`,
      { method: "POST" },
    ),
  duplicatePipeline: async (
    workspaceId: string,
    pipelineId: string,
    payload: PipelineCreatePayload,
  ) =>
    request<Pipeline>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/duplicate`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  restorePipelineVersion: async (
    workspaceId: string,
    pipelineId: string,
    versionId: string,
  ) =>
    request<PipelineVersion>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: "POST" },
    ),
  pipelineSchedules: async (
    workspaceId: string,
    pipelineId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineSchedule[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/schedules`,
        { signal },
      )
    ).data,
  createPipelineSchedule: async (
    workspaceId: string,
    pipelineId: string,
    payload: PipelineSchedulePayload,
  ) =>
    request<PipelineSchedule>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/schedules`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updatePipelineSchedule: async (
    workspaceId: string,
    pipelineId: string,
    scheduleId: string,
    payload: Partial<PipelineSchedulePayload>,
  ) =>
    request<PipelineSchedule>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/schedules/${encodeURIComponent(scheduleId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  pipelineScheduleOccurrences: async (
    workspaceId: string,
    pipelineId: string,
    scheduleId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineScheduleOccurrence[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/schedules/${encodeURIComponent(scheduleId)}/occurrences?page=1&page_size=25`,
        { signal },
      )
    ).data,
  runPipeline: async (
    workspaceId: string,
    pipelineId: string,
    payload: {
      parameters: Record<string, unknown>;
      timeout_seconds?: number;
      max_attempts?: number;
    },
    idempotencyKey: string,
  ) =>
    request<PipelineRunSubmission>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/run`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(payload),
      },
    ),
  pipelineRuns: async (
    workspaceId: string,
    options: { page?: number; status?: string; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: "25",
    });
    if (options.status) query.set("status", options.status);
    return request<PipelineRun[], PipelineRunPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs?${query}`,
      { signal: options.signal },
    );
  },
  pipelineRun: async (
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    request<PipelineRunDetail>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}`,
      { signal },
    ),
  pipelineRunTasks: async (
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineTask[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}/tasks`,
        { signal },
      )
    ).data,
  pipelineRunLogs: async (
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineRunLog[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}/logs?page=1&page_size=500`,
        { signal },
      )
    ).data,
  pipelineRunMetrics: async (
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    request<PipelineRunMetrics>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}/metrics`,
      { signal },
    ),
  pipelineDeadLetters: async (
    workspaceId: string,
    status?: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineDeadLetter[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipeline-dead-letters${status ? `?status=${encodeURIComponent(status)}` : ""}`,
        { signal },
      )
    ).data,
  retryPipelineDeadLetter: async (
    workspaceId: string,
    deadLetterId: string,
    idempotencyKey: string,
  ) =>
    request<{ id: string; status: string }>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-dead-letters/${encodeURIComponent(deadLetterId)}/retry`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      },
    ),
  pipelineSubscriptions: async (
    workspaceId: string,
    pipelineId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<PipelineEventSubscription[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/subscriptions`,
        { signal },
      )
    ).data,
  createPipelineSubscription: async (
    workspaceId: string,
    pipelineId: string,
    payload: PipelineEventSubscriptionPayload,
  ) =>
    request<PipelineEventSubscription>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/subscriptions`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updatePipelineSubscription: async (
    workspaceId: string,
    pipelineId: string,
    subscriptionId: string,
    payload: Partial<PipelineEventSubscriptionPayload>,
  ) =>
    request<PipelineEventSubscription>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  deletePipelineSubscription: async (
    workspaceId: string,
    pipelineId: string,
    subscriptionId: string,
  ) =>
    request<{ deleted: boolean }>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/subscriptions/${encodeURIComponent(subscriptionId)}`,
      { method: "DELETE" },
    ),
  backfillPipelineSchedule: async (
    workspaceId: string,
    pipelineId: string,
    scheduleId: string,
    payload: {
      start_at: string;
      end_at: string;
      execution_parameters?: Record<string, unknown>;
    },
  ) =>
    request<{ backfill_id: string; requested: number; dispatched: number }>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/schedules/${encodeURIComponent(scheduleId)}/backfills`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  cancelPipelineRun: async (workspaceId: string, runId: string) =>
    request<PipelineRunCancellation>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}/cancel`,
      { method: "POST" },
    ),
  replayPipelineRun: async (
    workspaceId: string,
    runId: string,
    idempotencyKey: string,
  ) =>
    request<PipelineRunSubmission>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipeline-runs/${encodeURIComponent(runId)}/replay`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
      },
    ),
  datasets: async (
    workspaceId: string,
    options: { page?: number; search?: string; signal?: AbortSignal } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: "25",
    });
    if (options.search) query.set("search", options.search);
    return request<Dataset[], DatasetPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/datasets?${query}`,
      { signal: options.signal },
    );
  },
  processingRuns: async (
    workspaceId: string,
    options: { page?: number; pageSize?: number; signal?: AbortSignal } = {},
  ) =>
    request<ProcessingRun[], ProcessingRunPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/processing/runs?page=${options.page ?? 1}&page_size=${options.pageSize ?? 25}`,
      { signal: options.signal },
    ),
  createProcessingRun: async (
    workspaceId: string,
    payload: ProcessingRunCreatePayload,
  ) =>
    request<ProcessingRun>(
      `workspaces/${encodeURIComponent(workspaceId)}/processing/runs`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ).then((response) => response.data),
  processingQuarantine: async (
    workspaceId: string,
    runId: string,
    signal?: AbortSignal,
  ) =>
    request<QuarantineRecord[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/processing/runs/${encodeURIComponent(runId)}/quarantine`,
      { signal },
    ).then((response) => response.data),
  dataset: async (
    workspaceId: string,
    datasetId: string,
    signal?: AbortSignal,
  ) =>
    request<Dataset>(
      `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}`,
      { signal },
    ),
  datasetVersions: async (
    workspaceId: string,
    datasetId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<DatasetVersion[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}/versions`,
        { signal },
      )
    ).data,
  auditLogs: async (workspaceId: string, page = 1, signal?: AbortSignal) =>
    request<AuditLog[], AuditLogPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/audit-logs?page=${page}&page_size=25`,
      { signal },
    ),
};

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type WorkspaceCreatePayload = Pick<
  Workspace,
  "name" | "slug" | "description"
> & {
  settings?: Record<string, unknown>;
};

export type WorkspaceAccess = {
  workspace_id: string;
  role: string;
  permissions: string[];
};

export type WorkspaceSummary = {
  data_sources: number | null;
  pipelines: number | null;
  datasets: number | null;
  pipeline_runs: number | null;
  failed_runs: number | null;
};

export type WorkspaceRole = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
};

export type UserProfile = {
  id: string;
  email: string;
  display_name: string;
  status: string;
  email_verified: boolean;
};

export type InvitationPreview = {
  status: "pending" | "accepted" | "expired" | "revoked";
  email: string;
  workspace_name: string;
  role_name: string;
  invited_by: string;
  expires_at: string;
};

export type InvitationAcceptance = {
  workspace_id: string;
  status: "accepted";
  already_accepted: boolean;
};

export type WorkspaceInvitation = {
  id: string;
  email: string;
  status: "pending";
  expires_at: string;
};

export type InvitationCreatePayload = {
  email: string;
  role_key: string;
};

export type InvitationCreateResult = {
  id: string;
  email: string;
  status: "pending";
  expires_at: string;
  token?: string;
  email_delivery?: "sent" | "failed";
  message?: string;
};

export type Connector = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string;
  version: string;
  configuration_schema: Record<string, unknown>;
  capabilities: ConnectorCapabilities;
  status: string;
};

export type ConnectorCapabilities = {
  test?: boolean;
  discover?: boolean;
  preview?: boolean;
  full_refresh?: boolean;
  incremental?: boolean;
  pagination?: boolean;
  webhooks?: boolean;
  files?: boolean;
};

export type ConnectionTestResult = {
  success: boolean;
  sample_count: number;
};

export type SchemaField = {
  name: string;
  data_type: string;
  nullable: boolean;
};

export type SourceStream = {
  name: string;
  fields: SchemaField[];
  primary_key: string[];
  cursor_field: string | null;
  metadata: Record<string, unknown>;
};

export type SchemaDiscoveryResult = {
  streams: SourceStream[];
};

export type SourcePreview = {
  records: Record<string, unknown>[];
  count: number;
};

export type SourceSyncPayload = {
  mode: "full_refresh" | "incremental";
  limit?: number | null;
  batch_size?: number;
};

export type IngestionRun = {
  id: string;
  data_source_id: string;
  trigger_type: string;
  mode: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  records_extracted: number;
  batches_written: number;
  error_code: string | null;
  error_summary: string | null;
  error_retryable: boolean;
  cancel_requested: boolean;
  checkpoint: Record<string, unknown>;
  created_at: string;
};

export type IngestionRunList = {
  data: IngestionRun[];
  meta?: { request_id?: string };
};

export type IngestionBatch = {
  id: string;
  stream: string;
  record_count: number;
  idempotency_key: string;
  raw_manifest_id: string | null;
  created_at: string;
};

export type IngestionBatchList = {
  data: IngestionBatch[];
  meta?: { request_id?: string };
};

export type SourceCheckpoint = {
  stream: string;
  type: string;
  value: unknown;
  version: number;
  committed_at: string;
};

export type SourceCheckpointList = {
  data: SourceCheckpoint[];
  meta?: { request_id?: string };
};

export type RawFileManifest = {
  id: string;
  object_key: string;
  storage_backend: string;
  content_type: string;
  byte_size: number;
  checksum_sha256: string;
  record_count: number;
  created_at: string;
};

export type RawFileManifestList = {
  data: RawFileManifest[];
  meta?: { request_id?: string };
};

export type WebhookReceiptResult = {
  accepted: boolean;
  duplicate: boolean;
  receipt_id: string;
  records?: number;
  connector_status?: string;
};

export type DataSource = {
  id: string;
  workspace_id: string;
  connector_id: string;
  credential_id: string | null;
  name: string;
  description: string | null;
  configuration: Record<string, unknown>;
  sync_mode: "full_refresh" | "incremental" | "streaming";
  status: string;
  created_at: string;
  updated_at: string;
};

export type DataSourceCreatePayload = {
  connector_id: string;
  credential_id?: string | null;
  name: string;
  description?: string | null;
  configuration: Record<string, unknown>;
  sync_mode: DataSource["sync_mode"];
};

export type DataSourcePage = {
  data: DataSource[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type Pipeline = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  status: string;
  current_version_id: string | null;
  published_version_id: string | null;
  created_at: string;
  updated_at: string;
};

export type PipelineCreatePayload = Pick<Pipeline, "name" | "description">;

export type PipelinePage = {
  data: Pipeline[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type PipelineVersion = {
  id: string;
  pipeline_id: string;
  version_number: number;
  definition: Record<string, unknown>;
  configuration_hash: string;
  change_description: string | null;
  created_at: string;
  published_at: string | null;
};

export type PipelineVersionComparison = {
  base_version_id: string;
  base_version_number: number;
  target_version_id: string;
  target_version_number: number;
  identical: boolean;
  changed_paths: string[];
};

export type PipelineSchedule = {
  id: string;
  pipeline_id: string;
  schedule_type: string;
  cron_expression: string | null;
  timezone: string;
  enabled: boolean;
  start_at: string | null;
  end_at: string | null;
  next_run_at: string | null;
  last_run_at: string | null;
  misfire_policy: "skip" | "latest" | "catch_up";
  overlap_policy: "allow" | "queue" | "skip" | "cancel_previous";
  max_catch_up: number;
  skipped_occurrences: number;
  execution_parameters: Record<string, unknown>;
};

export type PipelineSchedulePayload = {
  cron_expression: string;
  timezone: string;
  enabled: boolean;
  start_at?: string | null;
  end_at?: string | null;
  misfire_policy: PipelineSchedule["misfire_policy"];
  overlap_policy: PipelineSchedule["overlap_policy"];
  max_catch_up: number;
  execution_parameters: Record<string, unknown>;
};

export type PipelineScheduleOccurrence = {
  id: string;
  scheduled_for: string;
  status: string;
  pipeline_run_id: string | null;
  detail: string | null;
};

export type PipelineValidation = {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
  warnings: Array<{ code: string; message: string }>;
  execution_order: string[];
};

export type PipelinePublishResult = {
  pipeline: Pipeline;
  version: PipelineVersion;
};

export type PipelineRunSubmission = {
  id: string;
  status: string;
  pipeline_version_id: string;
  queued_at?: string;
};

export type PipelineRunCancellation = {
  id: string;
  status: string;
  cancellation_requested: boolean;
};

export type PipelineVersionCreatePayload = {
  definition: Record<string, unknown>;
  change_description?: string | null;
};

export type PipelineRun = {
  id: string;
  pipeline_id: string;
  pipeline_name: string;
  pipeline_version_id: string;
  trigger_type: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  created_at: string;
};

export type PipelineRunDetail = PipelineRun & {
  records_extracted: number;
  records_processed: number;
  records_failed: number;
  error_code: string | null;
  error_summary: string | null;
};

export type PipelineRunPage = {
  data: PipelineRun[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type PipelineTask = {
  id: string;
  node_id: string;
  task_type: string;
  status: string;
  attempt_number: number;
  records_processed: number;
  attempts: Array<{
    attempt_number: number;
    status: string;
    worker_id: string | null;
    queued_at: string;
    started_at: string | null;
    completed_at: string | null;
    duration_ms: number | null;
    error_code: string | null;
    error_summary: string | null;
  }>;
};

export type PipelineRunLog = {
  id: string;
  task_id: string | null;
  level: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type PipelineRunMetrics = {
  pipeline_run_id: string;
  queued_ms: number;
  execution_ms: number;
  task_count: number;
  succeeded_tasks: number;
  failed_tasks: number;
  skipped_tasks: number;
  retry_count: number;
  records_extracted: number;
  records_processed: number;
  records_failed: number;
};

export type PipelineDeadLetter = {
  id: string;
  pipeline_run_id: string;
  pipeline_task_id: string | null;
  source: string;
  status: string;
  error_code: string;
  error_summary: string;
  retry_count: number;
  resolved_at: string | null;
  created_at: string;
};

export type PipelineEventSubscription = {
  id: string;
  pipeline_id: string;
  event_type: string;
  source_id: string | null;
  enabled: boolean;
  filter: Record<string, object>;
  created_at: string;
  updated_at: string;
};

export type PipelineEventSubscriptionPayload = {
  event_type: string;
  source_id?: string | null;
  enabled: boolean;
  event_filter: Record<string, object>;
};

export type StorageConnection = {
  id: string;
  workspace_id: string;
  name: string;
  provider: "minio" | "aws_s3" | "cloudflare_r2";
  endpoint: string | null;
  region: string | null;
  bucket: string;
  base_prefix: string;
  credential_id: string | null;
  status: string;
  health_status: string;
  last_tested_at: string | null;
  read_enabled: boolean;
  write_enabled: boolean;
  is_default: boolean;
  configuration_version: number;
};

export type StorageOverview = {
  used_bytes: number;
  reserved_bytes: number;
  available_bytes: number;
  quota_bytes: number;
  object_count: number;
  connection_count: number;
};

export type StorageObject = {
  id: string;
  connection_id: string;
  object_key: string;
  storage_layer: string;
  content_type: string;
  byte_size: number;
  checksum_sha256: string;
  status: string;
  created_at: string;
};

export type StorageLegalHold = {
  id: string;
  object_id: string;
  status: "active" | "released";
  reason: string;
  created_at: string;
  release_reason: string | null;
  released_at: string | null;
};

export type StorageObjectPage = {
  data: StorageObject[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type StorageConnectionCreatePayload = Pick<
  StorageConnection,
  | "name"
  | "provider"
  | "endpoint"
  | "region"
  | "bucket"
  | "base_prefix"
  | "credential_id"
>;

export type CredentialMetadata = {
  id: string;
  name: string;
  credential_type: string;
  status: string;
};

export type Dataset = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  dataset_type: string;
  storage_layer: string;
  storage_uri?: string | null;
  schema_definition?: Record<string, unknown>;
  classification?: string;
  status: string;
  record_count?: number | null;
  size_bytes?: number | null;
  data_source_id?: string | null;
  created_at: string;
  updated_at: string;
};

export type DatasetPage = {
  data: Dataset[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type DatasetVersion = {
  id: string;
  dataset_id: string;
  version_number: number;
  pipeline_run_id: string | null;
  checksum: string | null;
  record_count: number | null;
  size_bytes: number | null;
  created_at: string;
};

export type ProcessingRunCreatePayload = {
  name: string;
  records: Record<string, unknown>[];
  operations: Record<string, unknown>[];
  rules: Record<string, unknown>[];
};

export type ProcessingRun = {
  id: string;
  name: string;
  status: string;
  dataset_id: string | null;
  input_record_count: number;
  valid_record_count: number;
  quarantine_record_count: number;
  output_uri: string | null;
  quarantine_uri: string | null;
  output_checksum: string | null;
  created_at: string;
  completed_at: string | null;
};

export type ProcessingRunPage = {
  data: ProcessingRun[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type QuarantineRecord = {
  id: string;
  source_record_index: number;
  failed_rules: string[];
  record_payload: Record<string, unknown>;
  created_at: string;
};

export type AuditLog = {
  id: string;
  actor_type: string;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  request_id: string;
  created_at: string;
};

export type AuditLogPage = {
  data: AuditLog[];
  pagination: Pagination;
  meta?: { request_id?: string };
};

export type Pagination = {
  page: number;
  page_size: number;
  total_items: number;
  total_pages: number;
};

export type ReadinessResponse = {
  status: string;
  dependencies: { name: string; status: string; detail: string | null }[];
};

function dataSourcePath(workspaceId: string, sourceId: string): string {
  return `workspaces/${encodeURIComponent(workspaceId)}/data-sources/${encodeURIComponent(sourceId)}`;
}
