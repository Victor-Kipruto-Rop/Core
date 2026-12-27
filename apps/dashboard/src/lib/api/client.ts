import { ApiError, parseApiError } from "./errors";

type Envelope<T> = {
  data: T;
  meta?: { request_id?: string };
};

export const SESSION_EXPIRED_EVENT = "data-platform:session-expired";

async function request<T, TResponse = Envelope<T>>(
  path: string,
  options: RequestInit = {},
  timeoutMs = 20_000,
): Promise<TResponse> {
  const correlationId = crypto.randomUUID();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  headers.set("X-Correlation-ID", correlationId);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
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

function isRAGRun(value: unknown): value is RAGRun {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const run = value as Record<string, unknown>;
  return (
    typeof run.id === "string" &&
    typeof run.conversation_id === "string" &&
    typeof run.query === "string" &&
    typeof run.status === "string" &&
    Array.isArray(run.evidence) &&
    Array.isArray(run.citations)
  );
}

async function streamRagAnswerTurn(
  workspaceId: string,
  conversationId: string,
  payload: AnswerRagTurnPayload,
  onText: (text: string) => void,
  signal?: AbortSignal,
): Promise<RAGRun> {
  const path = `workspaces/${encodeURIComponent(workspaceId)}/rag/conversations/${encodeURIComponent(conversationId)}/turns/stream`;
  const requestId = crypto.randomUUID();
  const timeoutSignal = AbortSignal.timeout(180_000);
  const requestSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;
  const response = await fetch(`/api/backend/${path}`, {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
      "X-Correlation-ID": requestId,
    },
    body: JSON.stringify(payload),
    credentials: "same-origin",
    cache: "no-store",
    signal: requestSignal,
  });
  const responseRequestId =
    response.headers.get("x-correlation-id") ?? requestId;
  if (!response.ok) {
    let responsePayload: unknown = null;
    try {
      responsePayload = await response.json();
    } catch {
      responsePayload = null;
    }
    const error = parseApiError(
      responsePayload,
      response.status,
      responseRequestId,
    );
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
  if (!response.body) {
    throw new ApiError(
      "The service returned an empty stream.",
      response.status,
      "INVALID_RESPONSE",
      responseRequestId,
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completedRun: RAGRun | null = null;
  const consumeEvent = (block: string) => {
    let eventName = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (data.length === 0) return;
    let value: unknown;
    try {
      value = JSON.parse(data.join("\n"));
    } catch {
      throw new ApiError(
        "The service returned an invalid stream event.",
        response.status,
        "INVALID_RESPONSE",
        responseRequestId,
      );
    }
    if (
      eventName === "delta" &&
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      typeof (value as Record<string, unknown>).text === "string"
    ) {
      onText((value as Record<string, string>).text);
      return;
    }
    if (eventName === "complete") {
      if (!isRAGRun(value)) {
        throw new ApiError(
          "The service returned an invalid completion event.",
          response.status,
          "INVALID_RESPONSE",
          responseRequestId,
        );
      }
      completedRun = value;
      return;
    }
    if (eventName === "error") {
      const errorType =
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value) &&
        typeof (value as Record<string, unknown>).error_type === "string"
          ? (value as Record<string, string>).error_type
          : "STREAM_FAILED";
      throw new ApiError(
        "The answer stream could not be completed.",
        502,
        errorType,
        responseRequestId,
      );
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder
        .decode(value, { stream: !done })
        .replaceAll("\r\n", "\n");
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        consumeEvent(buffer.slice(0, separator));
        buffer = buffer.slice(separator + 2);
        if (completedRun) break;
        separator = buffer.indexOf("\n\n");
      }
      if (completedRun || done) break;
    }
    if (!completedRun && buffer.trim()) consumeEvent(buffer);
  } finally {
    reader.releaseLock();
  }
  if (!completedRun) {
    throw new ApiError(
      "The answer stream ended before completion.",
      response.status,
      "INCOMPLETE_STREAM",
      responseRequestId,
    );
  }
  return completedRun;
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
  pendingInvitations: async (signal?: AbortSignal) =>
    request<PendingWorkspaceInvitation[]>("invitations/pending", {
      signal,
    }).then((response) => response.data),
  acceptInvitation: async (token: string) =>
    request<InvitationAcceptance>("invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  acceptPendingInvitation: async (invitationId: string) =>
    request<InvitationAcceptance>(
      `invitations/${encodeURIComponent(invitationId)}/accept`,
      { method: "POST" },
    ),
  rejectPendingInvitation: async (invitationId: string) =>
    request<{ status: "rejected"; already_rejected: boolean }>(
      `invitations/${encodeURIComponent(invitationId)}/reject`,
      { method: "POST" },
    ),
  invitations: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceInvitation[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { signal },
    ).then((response) => response.data),
  workspaceMembers: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceMember[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/members`,
      { signal },
    ).then((response) => response.data),
  updateWorkspaceMember: async (
    workspaceId: string,
    memberId: string,
    payload: { role_key?: string; status?: "active" | "suspended" },
  ) =>
    request<
      Pick<
        WorkspaceMember,
        "id" | "role_key" | "status" | "authorization_version"
      >
    >(
      `workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  removeWorkspaceMember: async (workspaceId: string, memberId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { method: "DELETE" },
    ),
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
  updateWorkspaceProfile: async (
    workspaceId: string,
    payload: { name: string; description: string | null },
  ) =>
    request<Workspace>(`workspaces/${encodeURIComponent(workspaceId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  updateWorkspace: async (
    workspaceId: string,
    payload: WorkspaceUpdatePayload,
  ) =>
    request<Workspace>(`workspaces/${encodeURIComponent(workspaceId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  projects: async (
    workspaceId: string,
    signal?: AbortSignal,
    includeArchived = false,
  ) =>
    request<Project[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects${includeArchived ? "?include_archived=true" : ""}`,
      { signal },
    ).then((response) => response.data),
  createProject: async (workspaceId: string, payload: ProjectCreatePayload) =>
    request<Project>(`workspaces/${encodeURIComponent(workspaceId)}/projects`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateProject: async (
    workspaceId: string,
    projectId: string,
    payload: ProjectUpdatePayload,
  ) =>
    request<Project>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  archiveProject: async (workspaceId: string, projectId: string) =>
    request<Project>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/archive`,
      { method: "POST" },
    ),
  restoreProject: async (workspaceId: string, projectId: string) =>
    request<Project>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/restore`,
      { method: "POST" },
    ),
  deleteProject: async (workspaceId: string, projectId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
      { method: "DELETE" },
    ),
  projectEnvironments: async (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) =>
    request<ProjectEnvironment[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments`,
      { signal },
    ).then((response) => response.data),
  updateProjectEnvironment: async (
    workspaceId: string,
    environmentId: string,
    payload: ProjectEnvironmentUpdatePayload,
  ) =>
    request<ProjectEnvironment>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/environments/${encodeURIComponent(environmentId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ),
  projectEnvironmentVariables: async (
    workspaceId: string,
    environmentId: string,
    signal?: AbortSignal,
  ) =>
    request<EnvironmentVariable[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/environments/${encodeURIComponent(environmentId)}/variables`,
      { signal },
    ).then((response) => response.data),
  setProjectEnvironmentVariable: async (
    workspaceId: string,
    environmentId: string,
    name: string,
    value: string,
  ) =>
    request<EnvironmentVariable>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/environments/${encodeURIComponent(environmentId)}/variables/${encodeURIComponent(name)}`,
      { method: "PUT", body: JSON.stringify({ value }) },
    ),
  deleteProjectEnvironmentVariable: async (
    workspaceId: string,
    environmentId: string,
    name: string,
  ) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/environments/${encodeURIComponent(environmentId)}/variables/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    ),
  projectMembers: async (
    workspaceId: string,
    projectId: string,
    signal?: AbortSignal,
  ) =>
    request<ProjectMember[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/members`,
      { signal },
    ).then((response) => response.data),
  setProjectMember: async (
    workspaceId: string,
    projectId: string,
    payload: ProjectMemberSetPayload,
  ) =>
    request<ProjectMember>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/members`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  removeProjectMember: async (
    workspaceId: string,
    projectId: string,
    membershipId: string,
  ) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(membershipId)}`,
      { method: "DELETE" },
    ),
  workspaceLifecycle: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceLifecycle>(
      `workspaces/${encodeURIComponent(workspaceId)}/lifecycle`,
      { signal },
    ).then((response) => response.data),
  updateWorkspaceStatus: async (
    workspaceId: string,
    status: "active" | "suspended",
  ) =>
    request<Workspace>(`workspaces/${encodeURIComponent(workspaceId)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }).then((response) => response.data),
  deleteWorkspace: async (workspaceId: string, confirmation: string) =>
    request<{ workspace_id: string; deleted: boolean; deleted_at: string }>(
      `workspaces/${encodeURIComponent(workspaceId)}`,
      { method: "DELETE", body: JSON.stringify({ confirmation }) },
    ).then((response) => response.data),
  transferWorkspaceOwnership: async (
    workspaceId: string,
    membershipId: string,
  ) =>
    request<{ workspace_id: string; owner_membership_id: string }>(
      `workspaces/${encodeURIComponent(workspaceId)}/ownership/transfer`,
      { method: "POST", body: JSON.stringify({ membership_id: membershipId }) },
    ).then((response) => response.data),
  workspaceUsage: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceUsage>(
      `workspaces/${encodeURIComponent(workspaceId)}/usage`,
      { signal },
    ).then((response) => response.data),
  updateWorkspaceLimits: async (
    workspaceId: string,
    payload: WorkspaceLimits,
  ) =>
    request<WorkspaceLimits>(
      `workspaces/${encodeURIComponent(workspaceId)}/limits`,
      { method: "PUT", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  workspaceContext: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceAccess>(
      `workspaces/${encodeURIComponent(workspaceId)}/context`,
      {
        signal,
      },
    ),
  workspaceOnboarding: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceOnboardingState>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding`,
      { signal },
    ),
  discoverWorkspaceAIModels: async (
    workspaceId: string,
    payload: { provider: WorkspaceAIProvider; api_key: string },
  ) =>
    request<string[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding/ai/models`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),
  connectWorkspaceAI: async (
    workspaceId: string,
    payload: {
      provider: WorkspaceAIProvider;
      api_key: string;
      model: string;
      authorize_test_inference: true;
    },
  ) =>
    request<WorkspaceAIConnection>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding/ai`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    ),
  updateWorkspaceOnboardingPreferences: async (
    workspaceId: string,
    preferences: WorkspaceOnboardingPreferences,
  ) =>
    request<{
      preferences: WorkspaceOnboardingPreferences;
      preferences_completed: boolean;
    }>(`workspaces/${encodeURIComponent(workspaceId)}/onboarding/preferences`, {
      method: "PUT",
      body: JSON.stringify(preferences),
    }),
  updateWorkspaceOnboardingStep: async (
    workspaceId: string,
    payload: WorkspaceOnboardingStepUpdate,
  ) =>
    request<WorkspaceOnboardingState>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding/steps`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  workspaceOnboardingReadiness: async (
    workspaceId: string,
    signal?: AbortSignal,
  ) =>
    request<WorkspaceReadiness>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding/readiness`,
      { signal },
    ),
  completeWorkspaceOnboarding: async (workspaceId: string) =>
    request<{ workspace_id: string; onboarding_completed: boolean }>(
      `workspaces/${encodeURIComponent(workspaceId)}/onboarding/complete`,
      { method: "POST" },
    ),
  workspaceSummary: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceSummary>(
      `workspaces/${encodeURIComponent(workspaceId)}/summary`,
      { signal },
    ),
  notifications: async (
    workspaceId: string,
    options: {
      limit?: number;
      offset?: number;
      unread?: boolean;
      archived?: boolean;
      category?: string;
      search?: string;
      severity?: NotificationSeverity;
      signal?: AbortSignal;
    } = {},
  ) => {
    const query = new URLSearchParams({
      limit: String(options.limit ?? 25),
      offset: String(options.offset ?? 0),
    });
    if (options.unread) query.set("unread", "true");
    if (options.archived) query.set("archived", "true");
    if (options.category) query.set("category", options.category);
    if (options.search) query.set("search", options.search);
    if (options.severity) query.set("severity", options.severity);
    const result = await request<NotificationPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications?${query}`,
      { signal: options.signal },
    );
    const page = result.data;
    if (
      !page ||
      !Array.isArray(page.items) ||
      !Number.isInteger(page.total) ||
      !Number.isInteger(page.limit) ||
      !Number.isInteger(page.offset)
    ) {
      throw new ApiError(
        "The notification response is invalid.",
        502,
        "INVALID_RESPONSE",
        result.meta?.request_id ?? null,
      );
    }
    return page;
  },
  notificationUnreadCount: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ count: number }>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications/unread-count`,
      { signal },
    ).then((response) => response.data),
  markNotificationRead: async (workspaceId: string, notificationId: string) =>
    request<NotificationItem>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: "PATCH" },
    ).then((response) => response.data),
  markNotificationUnread: async (workspaceId: string, notificationId: string) =>
    request<NotificationItem>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications/${encodeURIComponent(notificationId)}/unread`,
      { method: "PATCH" },
    ).then((response) => response.data),
  archiveNotification: async (workspaceId: string, notificationId: string) =>
    request<NotificationItem>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications/${encodeURIComponent(notificationId)}/archive`,
      { method: "PATCH" },
    ).then((response) => response.data),
  markAllNotificationsRead: async (workspaceId: string) =>
    request<{ updated: number }>(
      `workspaces/${encodeURIComponent(workspaceId)}/notifications/read-all`,
      { method: "POST" },
    ).then((response) => response.data),
  notificationChannels: async (workspaceId: string, signal?: AbortSignal) =>
    request<NotificationChannelItem[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-channels`,
      { signal },
    ).then((response) => response.data),
  createNotificationChannel: async (
    workspaceId: string,
    payload: NotificationChannelCreate,
  ) =>
    request<NotificationChannelItem>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-channels`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  disableNotificationChannel: async (workspaceId: string, channelId: string) =>
    request<{ id: string; enabled: false }>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-channels/${encodeURIComponent(channelId)}`,
      { method: "DELETE" },
    ).then((response) => response.data),
  testNotificationChannel: async (workspaceId: string, channelId: string) =>
    request<{
      accepted: boolean;
      meaning: string;
      tested_at: string;
    }>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-channels/${encodeURIComponent(channelId)}/test`,
      { method: "POST" },
    ).then((response) => response.data),
  notificationPreferences: async (workspaceId: string, signal?: AbortSignal) =>
    request<NotificationPreferenceItem[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-preferences`,
      { signal },
    ).then((response) => response.data),
  saveNotificationPreference: async (
    workspaceId: string,
    payload: NotificationPreferenceUpdate,
  ) =>
    request<NotificationPreferenceItem>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-preferences`,
      { method: "PUT", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  removeNotificationPreference: async (
    workspaceId: string,
    eventType: string,
    channelType: string,
  ) => {
    const query = new URLSearchParams({
      event_type: eventType,
      channel_type: channelType,
    });
    return request<{ deleted: boolean }>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-preferences?${query}`,
      { method: "DELETE" },
    ).then((response) => response.data);
  },
  notificationDeliveries: async (workspaceId: string, signal?: AbortSignal) =>
    request<NotificationDeliveryPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-deliveries?limit=25&offset=0`,
      { signal },
    ).then((response) => response.data),
  notificationAlertRules: async (workspaceId: string, signal?: AbortSignal) =>
    request<NotificationAlertRule[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-rules`,
      { signal },
    ).then((response) => response.data),
  notificationAlertMetrics: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ key: string; label: string }[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-metrics`,
      { signal },
    ).then((response) => response.data),
  createNotificationAlertRule: async (
    workspaceId: string,
    payload: NotificationAlertRuleInput,
  ) =>
    request<NotificationAlertRule>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-rules`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  updateNotificationAlertRule: async (
    workspaceId: string,
    ruleId: string,
    payload: NotificationAlertRuleInput,
  ) =>
    request<NotificationAlertRule>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-rules/${encodeURIComponent(ruleId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  testNotificationAlertRule: async (workspaceId: string, ruleId: string) =>
    request<NotificationAlertRulePreview>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-rules/${encodeURIComponent(ruleId)}/test`,
      { method: "POST" },
    ).then((response) => response.data),
  notificationAlertRuleEvaluations: async (
    workspaceId: string,
    ruleId: string,
    signal?: AbortSignal,
  ) =>
    request<NotificationAlertRuleEvaluationPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alert-rules/${encodeURIComponent(ruleId)}/evaluations`,
      { signal },
    ).then((response) => response.data),
  notificationAlerts: async (
    workspaceId: string,
    status?: NotificationAlertStatus,
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({ limit: "100", offset: "0" });
    if (status) query.set("status", status);
    return request<NotificationAlertPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alerts?${query}`,
      { signal },
    ).then((response) => response.data);
  },
  acknowledgeNotificationAlert: async (workspaceId: string, alertId: string) =>
    request<NotificationAlert>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alerts/${encodeURIComponent(alertId)}/acknowledge`,
      { method: "POST" },
    ).then((response) => response.data),
  assignNotificationAlert: async (
    workspaceId: string,
    alertId: string,
    userId: string | null,
  ) =>
    request<NotificationAlert>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alerts/${encodeURIComponent(alertId)}/assignment`,
      { method: "PUT", body: JSON.stringify({ user_id: userId }) },
    ).then((response) => response.data),
  silenceNotificationAlert: async (
    workspaceId: string,
    alertId: string,
    until: string | null,
  ) =>
    request<NotificationAlert>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-alerts/${encodeURIComponent(alertId)}/silence`,
      { method: "PUT", body: JSON.stringify({ until }) },
    ).then((response) => response.data),
  notificationEscalationPolicies: async (
    workspaceId: string,
    signal?: AbortSignal,
  ) =>
    request<NotificationEscalationPolicy[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-escalation-policies`,
      { signal },
    ).then((response) => response.data),
  createNotificationEscalationPolicy: async (
    workspaceId: string,
    payload: NotificationEscalationPolicyInput,
  ) =>
    request<NotificationEscalationPolicy>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-escalation-policies`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  updateNotificationEscalationPolicy: async (
    workspaceId: string,
    policyId: string,
    payload: NotificationEscalationPolicyInput,
  ) =>
    request<NotificationEscalationPolicy>(
      `workspaces/${encodeURIComponent(workspaceId)}/notification-escalation-policies/${encodeURIComponent(policyId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  monitoringSummary: async (
    workspaceId: string,
    period: MonitoringPeriod,
    signal?: AbortSignal,
  ) =>
    request<MonitoringSummary>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/summary?period=${period}`,
      { signal },
    ),
  monitoringServices: async (workspaceId: string, signal?: AbortSignal) =>
    request<MonitoringServices>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/services`,
      { signal },
    ),
  monitoringPipelines: async (
    workspaceId: string,
    period: MonitoringPeriod,
    signal?: AbortSignal,
  ) =>
    request<MonitoringRun[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/pipelines?period=${period}`,
      { signal },
    ),
  monitoringLogs: async (
    workspaceId: string,
    options: {
      period: MonitoringPeriod;
      severity?: string;
      correlationId?: string;
      signal?: AbortSignal;
    },
  ) => {
    const query = new URLSearchParams({ period: options.period });
    if (options.severity) query.set("severity", options.severity);
    if (options.correlationId)
      query.set("correlation_id", options.correlationId);
    return request<MonitoringLog[], MonitoringLogsResponse>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/logs?${query}`,
      { signal: options.signal },
    );
  },
  monitoringTraces: async (
    workspaceId: string,
    period: MonitoringPeriod,
    signal?: AbortSignal,
  ) =>
    request<MonitoringTrace[], MonitoringTracesResponse>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/traces?period=${period}`,
      { signal },
    ),
  monitoringAlerts: async (workspaceId: string, signal?: AbortSignal) =>
    request<MonitoringAlert[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/alerts`,
      { signal },
    ),
  acknowledgeMonitoringAlert: async (
    workspaceId: string,
    alertType: "pipeline_run" | "ingestion_run" | "processing_run",
    resourceId: string,
    note?: string,
  ) =>
    request<MonitoringAlertAction>(
      `workspaces/${encodeURIComponent(workspaceId)}/monitoring/alerts/${alertType}/${encodeURIComponent(resourceId)}/acknowledge`,
      { method: "POST", body: JSON.stringify({ note }) },
    ),
  platformMonitoringServices: async (signal?: AbortSignal) =>
    request<PlatformMonitoringServices>("monitoring/platform/services", {
      signal,
    }),
  platformMonitoringInfrastructure: async (signal?: AbortSignal) =>
    request<PlatformMonitoringInfrastructure>(
      "monitoring/platform/infrastructure",
      { signal },
    ),
  platformMonitoringSlo: async (
    period: MonitoringPeriod,
    signal?: AbortSignal,
  ) =>
    request<PlatformMonitoringSlo>(`monitoring/platform/slo?period=${period}`, {
      signal,
    }),
  platformMonitoringAlerts: async (signal?: AbortSignal) =>
    request<PlatformMonitoringAlertData>("monitoring/platform/alerts", {
      signal,
    }),
  acknowledgePlatformMonitoringAlert: async (
    fingerprint: string,
    note?: string,
  ) =>
    request<MonitoringAlertAction>(
      `monitoring/platform/alerts/${encodeURIComponent(fingerprint)}/acknowledge`,
      { method: "POST", body: JSON.stringify({ note }) },
    ),
  silencePlatformMonitoringAlert: async (
    fingerprint: string,
    payload: { note?: string; duration_minutes: number },
  ) =>
    request<{ fingerprint: string; silence_id: string; expires_at: string }>(
      `monitoring/platform/alerts/${encodeURIComponent(fingerprint)}/silence`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  platformMonitoringSilences: async (signal?: AbortSignal) =>
    request<PlatformMonitoringSilence[]>("monitoring/platform/silences", {
      signal,
    }),
  removePlatformMonitoringSilence: async (silenceId: string) =>
    request<{ silence_id: string; action: string; created_at: string }>(
      `monitoring/platform/silences/${encodeURIComponent(silenceId)}`,
      { method: "DELETE" },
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
      external_embedding_allowed?: boolean;
      external_llm_allowed?: boolean;
    },
    signal?: AbortSignal,
  ) =>
    request<{
      id: string;
      object_key: string;
      checksum_sha256: string;
      byte_size: number;
    }>(`workspaces/${encodeURIComponent(workspaceId)}/storage/uploads`, {
      method: "POST",
      body: JSON.stringify(payload),
      signal,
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
    signal?: AbortSignal,
  ) =>
    request<CredentialMetadata>(
      `workspaces/${encodeURIComponent(workspaceId)}/credentials`,
      { method: "POST", body: JSON.stringify(payload), signal },
    ).then((response) => response.data),
  workspaceApiKeys: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceApiKey[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/api-keys`,
      { signal },
    ).then((response) => response.data),
  createWorkspaceApiKey: async (
    workspaceId: string,
    input: {
      name: string;
      permission_keys: string[];
      expires_at?: string;
      service_account_id?: string;
    },
    signal: AbortSignal,
  ) =>
    (
      await request<{ id: string; key: string }>(
        `workspaces/${encodeURIComponent(workspaceId)}/api-keys`,
        { method: "POST", body: JSON.stringify(input), signal },
      )
    ).data,
  revokeWorkspaceApiKey: async (workspaceId: string, id: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/api-keys/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  workspaceServiceAccounts: async (workspaceId: string, signal?: AbortSignal) =>
    request<WorkspaceServiceAccount[]>(
      `workspaces/${encodeURIComponent(workspaceId)}/service-accounts`,
      { signal },
    ).then((response) => response.data),
  createWorkspaceServiceAccount: async (
    workspaceId: string,
    input: { name: string; description?: string; permission_keys: string[] },
  ) =>
    (
      await request<{ id: string }>(
        `workspaces/${encodeURIComponent(workspaceId)}/service-accounts`,
        { method: "POST", body: JSON.stringify(input) },
      )
    ).data,
  disableWorkspaceServiceAccount: async (workspaceId: string, id: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/service-accounts/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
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
    const value: unknown = await response.json();
    if (!response.ok && response.status !== 503) {
      throw new ApiError(
        "Service health could not be loaded.",
        response.status,
        "HEALTH_ERROR",
        null,
      );
    }
    if (
      typeof value !== "object" ||
      value === null ||
      !("status" in value) ||
      typeof value.status !== "string" ||
      !("dependencies" in value) ||
      !Array.isArray(value.dependencies) ||
      !value.dependencies.every(
        (dependency: unknown) =>
          typeof dependency === "object" &&
          dependency !== null &&
          "name" in dependency &&
          typeof dependency.name === "string" &&
          "status" in dependency &&
          typeof dependency.status === "string",
      )
    ) {
      throw new ApiError(
        "The service health response is invalid.",
        502,
        "INVALID_RESPONSE",
        response.headers.get("x-correlation-id"),
      );
    }
    return value as ReadinessResponse;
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
  dataSource: async (
    workspaceId: string,
    sourceId: string,
    signal?: AbortSignal,
  ) =>
    request<DataSource>(
      `workspaces/${encodeURIComponent(workspaceId)}/data-sources/${encodeURIComponent(sourceId)}`,
      { signal },
    ),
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
  pipelineTaskTypes: async (workspaceId: string, signal?: AbortSignal) =>
    (
      await request<PipelineTaskType[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/task-types`,
        { signal },
      )
    ).data,
  pipelineTemplates: async (workspaceId: string, signal?: AbortSignal) =>
    (
      await request<PipelineTemplate[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/pipeline-templates`,
        { signal },
      )
    ).data,
  createPipelineFromTemplate: async (
    workspaceId: string,
    templateKey: string,
    payload: PipelineTemplateInstantiatePayload,
  ) =>
    request<PipelineTemplateCreateResult>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/from-template/${encodeURIComponent(templateKey)}`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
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
  pipelineDraft: async (
    workspaceId: string,
    pipelineId: string,
    signal?: AbortSignal,
  ) =>
    request<PipelineDraft>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/draft`,
      { signal },
    ),
  savePipelineDraft: async (
    workspaceId: string,
    pipelineId: string,
    payload: PipelineDraftSavePayload,
  ) =>
    request<PipelineDraft>(
      `workspaces/${encodeURIComponent(workspaceId)}/pipelines/${encodeURIComponent(pipelineId)}/draft`,
      { method: "PUT", body: JSON.stringify(payload) },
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
    options: {
      page?: number;
      pageSize?: number;
      search?: string;
      status?: string;
      classification?: string;
      businessDomain?: string;
      signal?: AbortSignal;
    } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: String(options.pageSize ?? 25),
    });
    if (options.search) query.set("search", options.search);
    if (options.status) query.set("status", options.status);
    if (options.classification)
      query.set("classification", options.classification);
    if (options.businessDomain)
      query.set("business_domain", options.businessDomain);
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
  updateDatasetCatalog: async (
    workspaceId: string,
    datasetId: string,
    payload: DatasetCatalogUpdate,
  ) =>
    request<Dataset>(
      `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}/catalog`,
      { method: "PATCH", body: JSON.stringify(payload) },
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
  datasetLineage: async (
    workspaceId: string,
    datasetId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<DatasetLineage>(
        `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}/lineage`,
        { signal },
      )
    ).data,
  fieldClassifications: async (
    workspaceId: string,
    datasetId: string,
    signal?: AbortSignal,
  ) =>
    (
      await request<DatasetFieldClassification[]>(
        `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}/classifications`,
        { signal },
      )
    ).data,
  updateFieldClassification: async (
    workspaceId: string,
    datasetId: string,
    fieldName: string,
    classification: DatasetClassification,
  ) =>
    request<DatasetFieldClassification>(
      `workspaces/${encodeURIComponent(workspaceId)}/datasets/${encodeURIComponent(datasetId)}/classifications`,
      {
        method: "PUT",
        body: JSON.stringify({ field_name: fieldName, classification }),
      },
    ).then((response) => response.data),
  glossaryTerms: async (
    workspaceId: string,
    options: {
      page?: number;
      pageSize?: number;
      search?: string;
      signal?: AbortSignal;
    } = {},
  ) => {
    const query = new URLSearchParams({
      page: String(options.page ?? 1),
      page_size: String(options.pageSize ?? 25),
    });
    if (options.search) query.set("search", options.search);
    return request<GlossaryTerm[], GlossaryTermPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/glossary-terms?${query}`,
      { signal: options.signal },
    );
  },
  createGlossaryTerm: async (
    workspaceId: string,
    payload: GlossaryTermCreatePayload,
  ) =>
    request<GlossaryTerm>(
      `workspaces/${encodeURIComponent(workspaceId)}/glossary-terms`,
      { method: "POST", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  updateGlossaryTerm: async (
    workspaceId: string,
    termId: string,
    payload: GlossaryTermUpdatePayload,
  ) =>
    request<GlossaryTerm>(
      `workspaces/${encodeURIComponent(workspaceId)}/glossary-terms/${encodeURIComponent(termId)}`,
      { method: "PATCH", body: JSON.stringify(payload) },
    ).then((response) => response.data),
  deleteGlossaryTerm: async (workspaceId: string, termId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/glossary-terms/${encodeURIComponent(termId)}`,
      { method: "DELETE" },
    ),
  knowledgeBases: async (
    workspaceId: string,
    signal?: AbortSignal,
    offset = 0,
  ) =>
    request<KnowledgeBasePage, KnowledgeBasePage>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases${offset ? `?limit=25&offset=${offset}` : ""}`,
      { signal },
    ),
  knowledgeBase: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<KnowledgeBase, KnowledgeBase>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}`,
      { signal },
    ),
  createKnowledgeBase: async (
    workspaceId: string,
    payload: KnowledgeBaseCreate,
  ) =>
    request<KnowledgeBase, KnowledgeBase>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  knowledgeBaseDocuments: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<{ items: IndexedDocument[] }, { items: IndexedDocument[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/documents`,
      { signal },
    ),
  knowledgeBaseDocumentChunks: async (
    workspaceId: string,
    kbId: string,
    documentId: string,
    signal?: AbortSignal,
  ) =>
    request<{ items: IndexedChunk[] }, { items: IndexedChunk[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}/chunks`,
      { signal },
    ),
  knowledgeBaseIndexStats: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<KnowledgeBaseIndexStats, KnowledgeBaseIndexStats>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/index-stats`,
      { signal },
    ),
  knowledgeBaseJobs: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<{ items: IndexingJob[] }, { items: IndexingJob[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/jobs`,
      { signal },
    ),
  retryKnowledgeBaseJob: async (
    workspaceId: string,
    kbId: string,
    jobId: string,
  ) =>
    request<
      { job_id: string; status: string },
      { job_id: string; status: string }
    >(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/jobs/${encodeURIComponent(jobId)}/retry`,
      { method: "POST" },
    ),
  workspaceEmbeddingUsage: async (workspaceId: string, signal?: AbortSignal) =>
    (
      await request<WorkspaceEmbeddingUsage>(
        `workspaces/${encodeURIComponent(workspaceId)}/embedding-usage`,
        { signal },
      )
    ).data,
  knowledgeBaseUsage: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<KnowledgeBaseUsage, KnowledgeBaseUsage>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/usage`,
      { signal },
    ),
  updateKnowledgeBaseQuota: async (
    workspaceId: string,
    kbId: string,
    payload: {
      monthly_token_limit: number;
      monthly_budget_micros: number;
    },
  ) =>
    request<{ quota: typeof payload }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/quota`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  knowledgeBaseSnapshots: async (
    workspaceId: string,
    kbId: string,
    signal?: AbortSignal,
  ) =>
    request<{ items: IndexSnapshot[] }, { items: IndexSnapshot[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/snapshots`,
      { signal },
    ),
  createKnowledgeBaseSnapshot: async (workspaceId: string, kbId: string) =>
    request<IndexSnapshot>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/snapshots`,
      { method: "POST" },
    ),
  restoreKnowledgeBaseSnapshot: async (
    workspaceId: string,
    kbId: string,
    snapshotId: string,
  ) =>
    request<{ snapshot: IndexSnapshot; restored_point_count: number }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
      { method: "POST" },
    ),
  knowledgeBaseDocumentGrants: async (
    workspaceId: string,
    kbId: string,
    documentId: string,
    signal?: AbortSignal,
  ) =>
    request<
      { owner_user_id: string | null; user_ids: string[] },
      { owner_user_id: string | null; user_ids: string[] }
    >(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}/grants`,
      { signal },
    ),
  updateKnowledgeBaseDocumentGrants: async (
    workspaceId: string,
    kbId: string,
    documentId: string,
    userIds: string[],
  ) =>
    request<
      { owner_user_id: string | null; user_ids: string[] },
      { owner_user_id: string | null; user_ids: string[] }
    >(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}/grants`,
      { method: "PUT", body: JSON.stringify({ user_ids: userIds }) },
    ),
  indexKnowledgeBaseObject: async (
    workspaceId: string,
    kbId: string,
    storageObjectId: string,
  ) =>
    request<
      { job_id: string; status: string },
      { job_id: string; status: string }
    >(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/index`,
      {
        method: "POST",
        body: JSON.stringify({ storage_object_id: storageObjectId }),
      },
    ),
  searchKnowledgeBase: async (
    workspaceId: string,
    kbId: string,
    query: string,
  ) =>
    request<{ items: VectorSearchHit[] }, { items: VectorSearchHit[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/knowledge-bases/${encodeURIComponent(kbId)}/search`,
      { method: "POST", body: JSON.stringify({ query }) },
    ),
  retrieveRagEvidence: async (
    workspaceId: string,
    payload: Omit<AnswerRagTurnPayload, "prompt_template_id">,
    signal?: AbortSignal,
  ) =>
    request<{ items: RAGEvidence[] }, { items: RAGEvidence[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/retrieve`,
      { method: "POST", body: JSON.stringify(payload), signal },
    ),
  ragConversations: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ items: RAGConversation[] }, { items: RAGConversation[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/conversations`,
      { signal },
    ),
  createRagConversation: async (workspaceId: string, title: string) =>
    request<RAGConversation, RAGConversation>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/conversations`,
      { method: "POST", body: JSON.stringify({ title }) },
    ),
  ragConversation: async (
    workspaceId: string,
    conversationId: string,
    signal?: AbortSignal,
  ) =>
    request<RAGConversationDetail, RAGConversationDetail>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/conversations/${encodeURIComponent(conversationId)}`,
      { signal },
    ),
  answerRagTurn: async (
    workspaceId: string,
    conversationId: string,
    payload: AnswerRagTurnPayload,
  ) =>
    request<RAGRun, RAGRun>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/conversations/${encodeURIComponent(conversationId)}/turns`,
      { method: "POST", body: JSON.stringify(payload) },
      180_000,
    ),
  streamRagAnswerTurn,
  ragPromptTemplates: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ items: RAGPromptTemplate[] }, { items: RAGPromptTemplate[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/prompt-templates`,
      { signal },
    ),
  createRagPromptTemplate: async (
    workspaceId: string,
    payload: RAGPromptTemplatePayload,
  ) =>
    request<RAGPromptTemplate, RAGPromptTemplate>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/prompt-templates`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updateRagPromptTemplate: async (
    workspaceId: string,
    templateId: string,
    payload: RAGPromptTemplatePayload & { expected_revision: number },
  ) =>
    request<RAGPromptTemplate, RAGPromptTemplate>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/prompt-templates/${encodeURIComponent(templateId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  deleteRagPromptTemplate: async (workspaceId: string, templateId: string) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/prompt-templates/${encodeURIComponent(templateId)}`,
      { method: "DELETE" },
    ),
  ragEvaluationSets: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ items: RAGEvaluationSet[] }, { items: RAGEvaluationSet[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets`,
      { signal },
    ),
  createRagEvaluationSet: async (
    workspaceId: string,
    payload: RAGEvaluationSetPayload,
  ) =>
    request<RAGEvaluationSet, RAGEvaluationSet>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  updateRagEvaluationSet: async (
    workspaceId: string,
    evaluationSetId: string,
    payload: RAGEvaluationSetPayload & { expected_revision: number },
  ) =>
    request<RAGEvaluationSet, RAGEvaluationSet>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets/${encodeURIComponent(evaluationSetId)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  deleteRagEvaluationSet: async (
    workspaceId: string,
    evaluationSetId: string,
  ) =>
    request<void>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets/${encodeURIComponent(evaluationSetId)}`,
      { method: "DELETE" },
    ),
  runRagEvaluation: async (
    workspaceId: string,
    evaluationSetId: string,
    payload: { strategy: "semantic" | "keyword" | "hybrid"; top_k: number },
  ) =>
    request<RAGEvaluationRun, RAGEvaluationRun>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets/${encodeURIComponent(evaluationSetId)}/runs`,
      { method: "POST", body: JSON.stringify(payload) },
      180_000,
    ),
  ragEvaluationRuns: async (
    workspaceId: string,
    evaluationSetId: string,
    signal?: AbortSignal,
  ) =>
    request<{ items: RAGEvaluationRun[] }, { items: RAGEvaluationRun[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/evaluation-sets/${encodeURIComponent(evaluationSetId)}/runs`,
      { signal },
    ),
  ragComparisonModels: async (workspaceId: string, signal?: AbortSignal) =>
    request<RAGComparisonModels, RAGComparisonModels>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/models`,
      { signal },
    ),
  ragModelComparisons: async (workspaceId: string, signal?: AbortSignal) =>
    request<{ items: RAGModelComparison[] }, { items: RAGModelComparison[] }>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/model-comparisons`,
      { signal },
    ),
  compareRagModels: async (
    workspaceId: string,
    payload: RAGModelComparisonPayload,
  ) =>
    request<RAGModelComparison, RAGModelComparison>(
      `workspaces/${encodeURIComponent(workspaceId)}/rag/model-comparisons`,
      { method: "POST", body: JSON.stringify(payload) },
      180_000,
    ),
  auditLogs: async (
    workspaceId: string,
    page = 1,
    signal?: AbortSignal,
    filters: AuditLogFilters = {},
  ) => {
    const query = new URLSearchParams({ page: String(page), page_size: "25" });
    if (filters.action) query.set("action", filters.action);
    if (filters.outcome) query.set("outcome", filters.outcome);
    if (filters.requestId) query.set("request_id", filters.requestId);
    return request<AuditLog[], AuditLogPage>(
      `workspaces/${encodeURIComponent(workspaceId)}/audit-logs?${query}`,
      { signal },
    );
  },
};

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: string;
  workspace_type?: "individual" | "organization";
  organization_profile?: OrganizationProfile | null;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type WorkspaceCreatePayload = Pick<
  Workspace,
  "name" | "slug" | "description"
> & {
  workspace_type?: "individual" | "organization";
  organization_profile?: OrganizationProfile | null;
  settings?: Record<string, unknown>;
};

export type WorkspaceUpdatePayload = {
  name?: string;
  description?: string | null;
  organization_profile?: OrganizationProfile | null;
  settings?: Record<string, unknown>;
};

export type OrganizationProfile = {
  organization_name: string;
  legal_name?: string | null;
  website?: string | null;
  industry?: string | null;
  size?: "1-10" | "11-50" | "51-200" | "201-1000" | "1000+" | null;
};

export type Project = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  created_by: string | null;
  status: "active" | "archived";
  archived_at: string | null;
  access_role: "admin" | "editor" | "viewer" | null;
  created_at: string;
  updated_at: string;
};

export type ProjectCreatePayload = Pick<Project, "name" | "description">;
export type ProjectUpdatePayload = Partial<
  Pick<Project, "name" | "description">
>;
export type ProjectEnvironmentName = "development" | "staging" | "production";
export type ProjectEnvironment = {
  id: string;
  project_id: string;
  name: ProjectEnvironmentName;
  configuration: Record<string, unknown>;
  cpu_millis: number | null;
  memory_mb: number | null;
  storage_mb: number | null;
  max_concurrent_runs: number | null;
  created_at: string;
  updated_at: string;
};
export type ProjectEnvironmentUpdatePayload = Partial<
  Pick<
    ProjectEnvironment,
    | "configuration"
    | "cpu_millis"
    | "memory_mb"
    | "storage_mb"
    | "max_concurrent_runs"
  >
>;
export type EnvironmentVariable = {
  name: string;
  configured: true;
  updated_at: string;
};
export type ProjectMember = {
  membership_id: string;
  user_id: string;
  email: string;
  display_name: string;
  role: "admin" | "editor" | "viewer";
};
export type ProjectMemberSetPayload = Pick<
  ProjectMember,
  "membership_id" | "role"
>;

export type WorkspaceLifecycle = {
  workspace_id: string;
  status: string;
  is_owner: boolean;
};

export type WorkspaceLimits = {
  max_members: number | null;
  monthly_embedding_token_limit: number;
  monthly_embedding_budget_micros: number;
};

export type WorkspaceUsage = WorkspaceLimits & {
  active_members: number;
  pending_invitations: number;
  data_sources: number;
  pipelines: number;
  datasets: number;
  embedding_tokens_this_month: number;
  embedding_cost_micros_this_month: number;
};

export type WorkspaceAccess = {
  workspace_id: string;
  role: string;
  permissions: string[];
  onboarding_completed: boolean;
};

export type WorkspaceOnboardingPreferences = {
  default_sync_mode: "full_refresh" | "incremental" | "streaming";
};

export type WorkspaceAIProvider = "anthropic" | "gemini" | "openai";

export type WorkspaceAIConnection = {
  provider: WorkspaceAIProvider;
  model: string;
  verified_at: string;
};

export type WorkspaceOnboardingState = {
  ai_connection_enabled?: boolean;
  ai_connection?: WorkspaceAIConnection | null;
  is_owner: boolean;
  preferences: WorkspaceOnboardingPreferences;
  preferences_completed: boolean;
  team_status: "not_started" | "invited" | "skipped";
  source_status: "not_started" | "pending" | "connected" | "skipped";
  source_id: string | null;
};

export type WorkspaceOnboardingStepUpdate =
  | { step: "team"; status: "invited" | "skipped" }
  | {
      step: "source";
      status: "pending" | "connected";
      source_id: string;
    }
  | { step: "source"; status: "skipped" };

export type WorkspaceReadiness = {
  ready: boolean;
  blockers: {
    step:
      | "profile"
      | "membership"
      | "preferences"
      | "team"
      | "project"
      | "infrastructure"
      | "source";
    message: string;
  }[];
};

export type NotificationSeverity =
  | "informational"
  | "warning"
  | "error"
  | "critical";

export type NotificationItem = {
  id: string;
  workspace_id: string;
  event_type: string;
  category: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  resource_path: string | null;
  read_at: string | null;
  archived_at: string | null;
  created_at: string;
};

export type NotificationPage = {
  items: NotificationItem[];
  total: number;
  limit: number;
  offset: number;
};

export type NotificationChannelType = "email" | "slack" | "webhook";
export type NotificationFrequency =
  | "immediate"
  | "daily"
  | "weekly"
  | "disabled";

export type NotificationChannelItem = {
  id: string;
  name: string;
  channel_type: NotificationChannelType;
  enabled: boolean;
  availability: "unknown" | "available" | "unavailable";
  last_tested_at: string | null;
  last_error: string | null;
  created_at: string;
};

export type NotificationChannelCreate = {
  name: string;
  channel_type: NotificationChannelType;
  url?: string;
  signing_secret?: string;
};

export type NotificationPreferenceItem = {
  id: string;
  event_type: string;
  channel_type: "in_app" | NotificationChannelType;
  frequency: NotificationFrequency;
  timezone: string;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
};

export type NotificationPreferenceUpdate = {
  event_type: string;
  channel_type: NotificationPreferenceItem["channel_type"];
  frequency: NotificationFrequency;
  timezone: string;
};

export type NotificationDeliveryItem = {
  id: string;
  notification_id: string;
  channel_id: string;
  channel_type: NotificationChannelType;
  status:
    | "pending"
    | "processing"
    | "accepted"
    | "failed"
    | "dead_letter"
    | "skipped";
  attempt_count: number;
  available_at: string;
  accepted_at: string | null;
  provider_message_id: string | null;
  last_error: string | null;
  created_at: string;
};

export type NotificationDeliveryPage = {
  items: NotificationDeliveryItem[];
  total: number;
  limit: number;
  offset: number;
};

export type NotificationAlertStatus =
  | "pending"
  | "firing"
  | "acknowledged"
  | "resolved";

export type NotificationAlertRuleInput = {
  name: string;
  description: string | null;
  metric_key: string;
  operator: "gt" | "gte" | "lt" | "lte" | "eq";
  threshold: number;
  severity: NotificationSeverity;
  evaluation_interval_seconds: number;
  pending_seconds: number;
  escalation_policy_id: string | null;
  enabled: boolean;
};

export type NotificationAlertRule = NotificationAlertRuleInput & {
  id: string;
  next_evaluation_at: string;
};

export type NotificationAlertRulePreview = {
  observed_value: number;
  condition_met: boolean;
  meaning: string;
};

export type NotificationAlertRuleEvaluationPage = {
  items: {
    id: string;
    status: "ok" | "unavailable";
    observed_value: number | null;
    condition_met: boolean | null;
    evaluated_at: string;
  }[];
  total: number;
};

export type NotificationAlert = {
  id: string;
  rule_id: string | null;
  source: "alertmanager" | "prometheus_rule" | "workspace_metric";
  alert_name: string;
  severity: NotificationSeverity;
  status: NotificationAlertStatus;
  summary: string;
  description: string | null;
  value: number | null;
  assigned_to: string | null;
  started_at: string;
  last_seen_at: string;
  acknowledged_at: string | null;
  silenced_until: string | null;
  escalation_level: number;
  resolved_at: string | null;
};

export type NotificationAlertPage = {
  items: NotificationAlert[];
  total: number;
};

export type NotificationEscalationLevel = {
  delay_seconds: number;
  recipient_user_ids: string[];
  channel_ids: string[];
};

export type NotificationEscalationPolicyInput = {
  name: string;
  levels: NotificationEscalationLevel[];
  repeat_interval_seconds: number;
  timezone: string;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  enabled: boolean;
};

export type NotificationEscalationPolicy = NotificationEscalationPolicyInput & {
  id: string;
};

export type WorkspaceSummary = {
  data_sources: number | null;
  pipelines: number | null;
  datasets: number | null;
  pipeline_runs: number | null;
  failed_runs: number | null;
};

export type MonitoringPeriod = "1h" | "6h" | "24h" | "7d";

export type MonitoringSummary = {
  period: MonitoringPeriod;
  observed_at: string;
  window_start?: string;
  source: string;
  pipeline: {
    run_count: number;
    by_status: Record<string, number>;
    success_rate: number | null;
    terminal_run_count?: number;
    runs_with_metrics?: number;
    records_extracted: number;
    records_processed: number;
    records_failed: number;
    average_execution_ms: number | null;
  };
  ingestion: {
    run_count: number;
    by_status: Record<string, number>;
    records_extracted: number;
    batches_written: number;
    runs_with_output_evidence?: number;
  };
  processing: {
    run_count: number;
    by_status: Record<string, number>;
    input_records: number;
    valid_records: number;
    quarantined_records: number;
    completed_output_runs?: number;
    completed_valid_records?: number;
    completed_quarantined_records?: number;
  };
  storage: { catalogued_objects: number; catalogued_bytes: number };
  catalog: {
    datasets: number;
    classified_fields: number;
    schema_changes: number;
  };
};

export type MonitoringServices = {
  observed_at: string;
  stale_after_seconds: number;
  services: {
    id: string;
    name: string;
    kind: "data_source" | "storage_connection";
    lifecycle_status: string;
    last_checked_at: string | null;
    last_success_at: string | null;
    health: string;
    check_state?: "not_checked" | "invalid_timestamp" | "stale" | "recent";
  }[];
};

export type MonitoringRun = {
  id: string;
  pipeline_id: string;
  pipeline_name: string;
  status: string;
  trigger_type: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  records_extracted: number;
  records_processed: number;
  records_failed: number;
  measured_records?: {
    extracted: number;
    processed: number;
    failed: number;
  } | null;
};

export type MonitoringLog = {
  timestamp: string;
  line: string;
  level?: string | null;
  service?: string | null;
  message?: string | null;
  correlation_id?: string | null;
};
export type MonitoringLogsResponse = Envelope<MonitoringLog[]> & {
  meta?: {
    request_id?: string;
    telemetry_state?:
      | "available"
      | "partial"
      | "unverified_entries"
      | "no_recent_entries";
    limit?: number;
  };
};
export type MonitoringTrace = {
  traceID: string;
  rootTraceName?: string | null;
  rootServiceName?: string | null;
  startTimeUnixNano?: string | null;
  durationMs?: number | null;
};
export type MonitoringTracesResponse = Envelope<MonitoringTrace[]> & {
  meta?: {
    request_id?: string;
    telemetry_state?:
      | "available"
      | "partial"
      | "unverified_entries"
      | "no_recent_entries";
    limit?: number;
  };
};

export type MonitoringAlert = {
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

export type MonitoringAlertAction = {
  fingerprint: string;
  action: string;
  acknowledged_at?: string;
  created_at?: string;
  note?: string | null;
};

export type PlatformMonitoringServices = {
  observed_at: string;
  telemetry_state: string;
  services: { name: string; instance: string | null; state: "up" | "down" }[];
};

export type PlatformMonitoringInfrastructure = {
  observed_at: string;
  telemetry_state: string;
  metrics: Record<string, number | null>;
  metric_states?: Record<
    string,
    "measured" | "no_series" | "multiple_series" | "invalid_sample"
  >;
};

export type PlatformMonitoringSlo = {
  period: MonitoringPeriod;
  window_hours: number;
  observed_at: string;
  telemetry_state: string;
  availability: {
    target: number;
    measured: number | null;
    met: boolean | null;
    error_budget_consumed_percent: number | null;
  };
  latency_p95: {
    target_seconds: number;
    measured_seconds: number | null;
    met: boolean | null;
  };
  request_count: number | null;
};

export type PlatformMonitoringAlert = {
  fingerprint: string;
  alert_name: string;
  severity: string;
  summary: string;
  description: string | null;
  labels: Record<string, unknown>;
  annotations: Record<string, unknown>;
  acknowledged: boolean;
  silenced: boolean | null;
  inhibited?: boolean | null;
  muted?: boolean | null;
  acknowledged_at?: string | null;
  action_at: string | null;
  action_note: string | null;
};

export type PlatformMonitoringAlertHistory = {
  fingerprint: string;
  alert_name: string;
  severity: string;
  status: string;
  summary: string;
  started_at: string;
  resolved_at: string | null;
};

export type PlatformMonitoringAlertData = {
  active: PlatformMonitoringAlert[];
  history: PlatformMonitoringAlertHistory[];
};

export type PlatformMonitoringSilence = {
  id: string | null;
  status: unknown;
  starts_at: unknown;
  ends_at: unknown;
  comment: unknown;
  matchers: unknown;
};

export type WorkspaceApiKey = {
  id: string;
  name: string;
  key_prefix: string;
  status: string;
  permission_keys: string[];
  expires_at: string | null;
  last_used_at: string | null;
};

export type WorkspaceServiceAccount = {
  id: string;
  name: string;
  description: string | null;
  external_client_id: string | null;
  status: string;
  permission_keys: string[];
};

export type WorkspaceRole = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
  permission_keys?: string[];
};

export type WorkspaceMember = {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  role_key: string;
  status: string;
  joined_at: string;
  suspended_at: string | null;
  authorization_version: number;
};

export type WorkspaceMemberUpdateResult = Pick<
  WorkspaceMember,
  "id" | "role_key" | "status" | "authorization_version"
>;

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

export type PendingWorkspaceInvitation = {
  id: string;
  workspace_id: string;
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

export type PipelineTaskType = {
  key: string;
  label: string;
  category: string;
  description: string;
  required_config: string[];
};

export type PipelineDraft = {
  definition: Record<string, unknown>;
  revision: number;
  updated_at: string | null;
};

export type PipelineDraftSavePayload = {
  definition: Record<string, unknown>;
  expected_revision: number;
};

export type PipelineTemplate = {
  key: string;
  name: string;
  description: string;
  node_types: string[];
  required_config: string[];
};

export type PipelineTemplateInstantiatePayload = {
  name: string;
  source_id: string;
};

export type PipelineTemplateCreateResult = {
  pipeline: Pipeline;
  version: PipelineVersion;
  template_key: string;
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
  business_domain: string | null;
  catalog_tags: string[];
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

export type DatasetCatalogUpdate = {
  description?: string | null;
  business_domain?: string | null;
  catalog_tags?: string[];
  classification?: "public" | "internal" | "confidential" | "restricted";
};

export type DatasetClassification =
  | "public"
  | "internal"
  | "confidential"
  | "restricted";

export type DatasetFieldClassification = {
  field_name: string;
  classification: DatasetClassification | null;
  suggested_classification: DatasetClassification | null;
  suggestion_reason?: string | null;
  reviewed: boolean;
  reviewed_at: string | null;
};

export type GlossaryTerm = {
  id: string;
  workspace_id: string;
  term: string;
  definition: string;
  dataset_id: string | null;
  field_name: string | null;
  created_at: string;
  updated_at: string;
};

export type GlossaryTermCreatePayload = {
  term: string;
  definition: string;
  dataset_id?: string | null;
  field_name?: string | null;
};

export type GlossaryTermUpdatePayload = Partial<GlossaryTermCreatePayload>;

export type GlossaryTermPage = {
  data: GlossaryTerm[];
  pagination: Pagination;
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
  profile_summary: DatasetProfileSummary | null;
  checksum: string | null;
  record_count: number | null;
  size_bytes: number | null;
  created_at: string;
};

export type DatasetLineage = {
  nodes: DatasetLineageNode[];
  edges: DatasetLineageEdge[];
  truncated: boolean;
};

export type DatasetLineageNode = {
  id: string;
  type: string;
  label: string;
  status?: string;
  record_count?: number;
  version_number?: number;
  publication_status?: string;
  created_at?: string;
  completed_at?: string | null;
};

export type DatasetLineageEdge = {
  source: string;
  target: string;
  type: string;
};

export type DatasetProfileSummary = {
  profile_version: number;
  record_count: number;
  column_count: number;
  columns: DatasetProfileColumn[];
};

export type DatasetProfileColumn = {
  name: string;
  schema: Record<string, unknown>;
  missing_count: number;
  null_count: number;
  non_null_count: number;
  observed_types: string[];
  suggested_classification: "restricted" | null;
  classification_reason: string | null;
  classification_review_required: boolean;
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

export type AuditLogFilters = {
  action?: string;
  outcome?: string;
  requestId?: string;
};

export type AuditLog = {
  id: string;
  actor_type: string;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  request_id: string | null;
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

export type KnowledgeBase = {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  status: string;
  provider: string;
  model: string;
  dimension: number;
  external_embedding_authorized: boolean;
  cost_per_million_tokens_micros: number;
  chunk_size: number;
  chunk_overlap: number;
  chunking_strategy: "fixed" | "recursive" | "token" | "heading" | "semantic";
  semantic_similarity_threshold: number;
  created_at: string;
};
export type KnowledgeBaseCreate = Pick<
  KnowledgeBase,
  | "name"
  | "description"
  | "provider"
  | "model"
  | "dimension"
  | "external_embedding_authorized"
  | "cost_per_million_tokens_micros"
  | "chunk_size"
  | "chunk_overlap"
  | "chunking_strategy"
  | "semantic_similarity_threshold"
>;
export type KnowledgeBasePage = {
  items: KnowledgeBase[];
  total: number;
  limit: number;
  offset: number;
};
export type IndexSnapshot = {
  id: string;
  knowledge_base_id: string;
  snapshot_name: string;
  point_count: number;
  size_bytes: number | null;
  checksum: string | null;
  created_at: string;
};
export type KnowledgeBaseIndexStats = {
  provider: string;
  model: string;
  dimension: number;
  point_count: number;
};
export type KnowledgeBaseUsage = {
  quota: {
    monthly_token_limit: number;
    monthly_budget_micros: number;
  };
  month_to_date: {
    estimated_input_tokens: number;
    estimated_cost_micros: number;
  };
  items: Array<{
    provider: string;
    model: string;
    estimated_input_tokens: number;
    estimated_cost_micros: number;
    status: string;
    error_type: string | null;
    created_at: string;
  }>;
};
export type IndexedDocument = {
  id: string;
  storage_object_id: string;
  status: string;
  version: number;
  chunk_count: number;
  owner_user_id: string | null;
  can_manage_access: boolean;
};
export type IndexedChunk = {
  id: string;
  ordinal: number;
  text: string;
  source_start: number;
  source_end: number;
};
export type IndexingJob = {
  id: string;
  document_id: string;
  status: string;
  processed_chunks: number;
  total_chunks: number;
  error_type: string | null;
};
export type VectorSearchHit = {
  id: string;
  score: number;
  payload: {
    document_id: string;
    storage_object_id: string;
    text: string;
    ordinal: number;
  };
};

export type RAGConversation = {
  id: string;
  workspace_id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type RAGSource = {
  workspace_id?: string;
  knowledge_base_id?: string;
  document_id?: string;
  storage_object_id?: string;
  version?: number;
  ordinal?: number;
  source_start?: number;
  source_end?: number;
  [key: string]: unknown;
};

export type RAGEvidence = {
  citation_id: string;
  text: string;
  score: number | null;
  source: RAGSource;
};

export type RAGCitation = {
  citation_id: string;
  source: RAGSource;
};

export type RAGRun = {
  id: string;
  conversation_id: string;
  query: string;
  answer: string | null;
  status: string;
  strategy: "semantic" | "keyword" | "hybrid";
  top_k: number;
  knowledge_base_ids: string[];
  evidence: RAGEvidence[];
  citations: RAGCitation[];
  provider: string | null;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number | null;
  error_type: string | null;
  prompt_template_id: string | null;
  created_at: string;
  completed_at: string | null;
};

export type RAGConversationDetail = {
  conversation: RAGConversation;
  turns: RAGRun[];
};

export type AnswerRagTurnPayload = {
  query: string;
  knowledge_base_ids: string[];
  strategy: "semantic" | "keyword" | "hybrid";
  top_k: number;
  semantic_min_score?: number | null;
  prompt_template_id?: string | null;
};

export type RAGPromptTemplate = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  template: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

export type RAGPromptTemplatePayload = Pick<
  RAGPromptTemplate,
  "name" | "description" | "template"
>;

export type RAGEvaluationCase = {
  query: string;
  knowledge_base_ids: string[];
  expected_document_ids: string[];
};

export type RAGEvaluationSet = {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  cases: RAGEvaluationCase[];
  revision: number;
  created_at: string;
  updated_at: string;
};

export type RAGEvaluationSetPayload = Pick<
  RAGEvaluationSet,
  "name" | "description" | "cases"
>;

export type RAGEvaluationRun = {
  id: string;
  evaluation_set_id: string;
  strategy: "semantic" | "keyword" | "hybrid";
  top_k: number;
  status: string;
  metrics: Record<string, number>;
  results: Array<Record<string, unknown>>;
  error_type: string | null;
  created_at: string;
  completed_at: string | null;
};

export type RAGComparisonModels = {
  provider: string | null;
  configured: boolean;
  models: string[];
  comparison_enabled: boolean;
};

export type RAGModelComparisonPayload = {
  query: string;
  knowledge_base_ids: string[];
  strategy: "semantic" | "keyword" | "hybrid";
  top_k: number;
  semantic_min_score?: number | null;
  prompt_template_id?: string | null;
  models: string[];
};

export type RAGModelComparison = {
  id: string;
  query: string;
  strategy: string;
  top_k: number;
  knowledge_base_ids: string[];
  prompt_template_id: string | null;
  evidence: RAGEvidence[];
  results: Array<Record<string, unknown>>;
  status: string;
  error_type: string | null;
  created_at: string;
  completed_at: string | null;
};

export type WorkspaceEmbeddingUsage = {
  period_start: string;
  as_of: string;
  quota: { tokens_limit: number; budget_micros: number };
  totals: {
    records: number;
    completed: number;
    reserved: number;
    unknown: number;
    estimated_tokens: number | null;
    estimated_cost_micros: number | null;
  };
  items: Array<{
    id: string;
    provider: string;
    model: string;
    status: "completed" | "reserved" | "unknown";
    estimated_tokens: number;
    estimated_cost_micros: number;
    recorded_at: string;
  }>;
};
