export const queryKeys = {
  me: ["identity", "me"] as const,
  workspaces: ["workspaces"] as const,
  pendingInvitations: ["invitations", "pending"] as const,
  workspaceSearch: (search: string) =>
    ["workspaces", "search", search] as const,
  commandSearch: (workspaceId: string, resource: string, search: string) =>
    ["workspace", workspaceId, "command-search", resource, search] as const,
  workspace: (workspaceId: string) => ["workspace", workspaceId] as const,
  access: (workspaceId: string) =>
    ["workspace", workspaceId, "access"] as const,
  workspaceOnboarding: (workspaceId: string) =>
    ["workspace", workspaceId, "onboarding"] as const,
  workspaceReadiness: (workspaceId: string) =>
    ["workspace", workspaceId, "onboarding", "readiness"] as const,
  overview: (workspaceId: string) =>
    ["workspace", workspaceId, "overview"] as const,
  connectors: ["connectors"] as const,
  storageConnections: (workspaceId: string) =>
    ["workspace", workspaceId, "storage", "connections"] as const,
  storageOverview: (workspaceId: string) =>
    ["workspace", workspaceId, "storage", "overview"] as const,
  storageObjects: (workspaceId: string, page: number) =>
    ["workspace", workspaceId, "storage", "objects", page] as const,
  storageHolds: (workspaceId: string, objectId: string) =>
    [
      "workspace",
      workspaceId,
      "storage",
      "objects",
      objectId,
      "holds",
    ] as const,
  credentialMetadata: (workspaceId: string) =>
    ["workspace", workspaceId, "credentials", "metadata"] as const,
  dataSources: (workspaceId: string, page: number, search = "") =>
    ["workspace", workspaceId, "data-sources", { page, search }] as const,
  dataSource: (workspaceId: string, sourceId: string) =>
    ["workspace", workspaceId, "data-sources", sourceId] as const,
  sourceRuns: (workspaceId: string, sourceId: string, page = 1) =>
    [
      "workspace",
      workspaceId,
      "data-sources",
      sourceId,
      "runs",
      { page },
    ] as const,
  sourceRun: (workspaceId: string, sourceId: string, runId: string) =>
    [
      "workspace",
      workspaceId,
      "data-sources",
      sourceId,
      "runs",
      runId,
    ] as const,
  sourceBatches: (
    workspaceId: string,
    sourceId: string,
    runId: string,
    page = 1,
  ) =>
    [
      "workspace",
      workspaceId,
      "data-sources",
      sourceId,
      "runs",
      runId,
      "batches",
      { page },
    ] as const,
  sourceCheckpoints: (workspaceId: string, sourceId: string) =>
    [
      "workspace",
      workspaceId,
      "data-sources",
      sourceId,
      "checkpoints",
    ] as const,
  sourceRawFiles: (workspaceId: string, sourceId: string, page = 1) =>
    [
      "workspace",
      workspaceId,
      "data-sources",
      sourceId,
      "files",
      { page },
    ] as const,
  pipelines: (workspaceId: string, page = 1, search = "") =>
    ["workspace", workspaceId, "pipelines", { page, search }] as const,
  pipeline: (workspaceId: string, pipelineId: string) =>
    ["workspace", workspaceId, "pipelines", pipelineId] as const,
  pipelineVersions: (workspaceId: string, pipelineId: string) =>
    ["workspace", workspaceId, "pipelines", pipelineId, "versions"] as const,
  pipelineVersionComparison: (
    workspaceId: string,
    pipelineId: string,
    baseVersionId: string,
    targetVersionId: string,
  ) =>
    [
      "workspace",
      workspaceId,
      "pipelines",
      pipelineId,
      "versions",
      "compare",
      baseVersionId,
      targetVersionId,
    ] as const,
  pipelineSchedules: (workspaceId: string, pipelineId: string) =>
    ["workspace", workspaceId, "pipelines", pipelineId, "schedules"] as const,
  pipelineScheduleOccurrences: (
    workspaceId: string,
    pipelineId: string,
    scheduleId: string,
  ) =>
    [
      "workspace",
      workspaceId,
      "pipelines",
      pipelineId,
      "schedules",
      scheduleId,
      "occurrences",
    ] as const,
  pipelineRuns: (workspaceId: string, page = 1, status = "") =>
    ["workspace", workspaceId, "pipeline-runs", { page, status }] as const,
  pipelineRun: (workspaceId: string, runId: string) =>
    ["workspace", workspaceId, "pipeline-runs", runId] as const,
  pipelineTasks: (workspaceId: string, runId: string) =>
    ["workspace", workspaceId, "pipeline-runs", runId, "tasks"] as const,
  datasets: (workspaceId: string, page = 1, search = "") =>
    ["workspace", workspaceId, "datasets", { page, search }] as const,
  dataset: (workspaceId: string, datasetId: string) =>
    ["workspace", workspaceId, "datasets", datasetId] as const,
  datasetVersions: (workspaceId: string, datasetId: string) =>
    ["workspace", workspaceId, "datasets", datasetId, "versions"] as const,
  datasetLineage: (workspaceId: string, datasetId: string) =>
    ["workspace", workspaceId, "datasets", datasetId, "lineage"] as const,
  datasetFieldClassifications: (workspaceId: string, datasetId: string) =>
    [
      "workspace",
      workspaceId,
      "datasets",
      datasetId,
      "classifications",
    ] as const,
  glossaryTerms: (workspaceId: string, page = 1, search = "") =>
    ["workspace", workspaceId, "glossary-terms", { page, search }] as const,
  processingRuns: (workspaceId: string, page: number) =>
    ["workspace", workspaceId, "processing-runs", { page }] as const,
  processingQuarantine: (workspaceId: string, runId: string) =>
    ["workspace", workspaceId, "processing-runs", runId, "quarantine"] as const,
  auditLogs: (workspaceId: string, page: number) =>
    ["workspace", workspaceId, "audit-logs", { page }] as const,
  monitoring: (workspaceId: string, resource: string, params?: string) =>
    ["workspace", workspaceId, "monitoring", resource, params] as const,
  platformMonitoring: (resource: string, params?: string) =>
    ["platform", "monitoring", resource, params] as const,
  storageExports: (workspaceId: string) =>
    ["workspace", workspaceId, "storage", "exports"] as const,
  storageRetention: (workspaceId: string) =>
    ["workspace", workspaceId, "storage", "retention"] as const,
};
