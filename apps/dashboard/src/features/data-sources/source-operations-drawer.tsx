"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ConfirmDialog, Drawer } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type Connector,
  type DataSource,
  type IngestionRun,
  type SourcePreview,
  type SourceStream,
} from "@/lib/api/client";
import { connectorSyncModes } from "@/lib/connectors";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";

function isActiveRun(run: IngestionRun): boolean {
  return run.status === "queued" || run.status === "running";
}

function PreviewTable({ preview }: { preview: SourcePreview }) {
  const columns = useMemo(
    () => [
      ...new Set(preview.records.flatMap((record) => Object.keys(record))),
    ],
    [preview.records],
  );
  if (preview.records.length === 0) {
    return (
      <EmptyState
        title="No preview records"
        description="The connector returned no rows for this stream."
      />
    );
  }
  if (columns.length === 0) {
    return (
      <EmptyState
        title="Preview records have no fields"
        description={`${formatCount(preview.count)} empty records were returned.`}
      />
    );
  }
  return (
    <div className="table-scroll">
      <table aria-label="Source preview records" className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.records.map((record, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column) => {
                const value = record[column];
                return (
                  <td key={column}>
                    {value === null || value === undefined
                      ? "N/A"
                      : typeof value === "object"
                        ? JSON.stringify(value)
                        : String(value)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="page-description">
        Showing {formatCount(preview.count)} records. This request is bounded to
        20 rows; the API maximum is 100.
      </p>
    </div>
  );
}

function SchemaStreams({ streams }: { streams: SourceStream[] }) {
  if (streams.length === 0) {
    return (
      <EmptyState
        title="No streams discovered"
        description="The connector returned no stream definitions."
      />
    );
  }
  return (
    <div className="activity-list">
      {streams.map((stream) => (
        <article className="activity-row" key={stream.name}>
          <div className="activity-main">
            <strong>{stream.name}</strong>
            <span>
              Cursor: {stream.cursor_field ?? "none"} · Primary key:{" "}
              {stream.primary_key.length > 0
                ? stream.primary_key.join(", ")
                : "none"}
            </span>
            {stream.fields.length > 0 ? (
              <ul className="schema-field-list">
                {stream.fields.map((field) => (
                  <li key={field.name}>
                    <code>{field.name}</code>
                    <span>{field.data_type}</span>
                    <span>{field.nullable ? "nullable" : "required"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <span>No fields returned by schema discovery.</span>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export function SourceOperationsDrawer({
  open,
  onOpenChange,
  workspaceId,
  source,
  connector,
  connectorStatus,
  connectorError,
  onRetryConnector,
  onTestSuccess,
  canUpdate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  source: DataSource | undefined;
  connector: Connector | undefined;
  connectorStatus: "pending" | "error" | "success";
  connectorError?: unknown;
  onRetryConnector: () => void;
  onTestSuccess?: () => void | Promise<void>;
  canUpdate: boolean;
}) {
  const queryClient = useQueryClient();
  const [discoveredStreams, setDiscoveredStreams] = useState<SourceStream[]>();
  const [preview, setPreview] = useState<SourcePreview>();
  const [previewStream, setPreviewStream] = useState("");
  const [batchRunId, setBatchRunId] = useState("");
  const [cancellingRun, setCancellingRun] = useState<IngestionRun>();

  const enabled = open && Boolean(source);
  const sourceId = source?.id ?? "";
  const runsQuery = useQuery({
    queryKey: queryKeys.sourceRuns(workspaceId, sourceId),
    queryFn: async ({ signal }) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.ingestionRuns(workspaceId, source.id, {
        page: 1,
        pageSize: 100,
        signal,
      });
    },
    enabled,
    refetchInterval: (query) =>
      query.state.data?.data.some(isActiveRun) ? 2500 : false,
  });
  const checkpointsQuery = useQuery({
    queryKey: queryKeys.sourceCheckpoints(workspaceId, sourceId),
    queryFn: async ({ signal }) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.dataSourceCheckpoints(workspaceId, source.id, signal);
    },
    enabled,
  });
  const rawFilesQuery = useQuery({
    queryKey: queryKeys.sourceRawFiles(workspaceId, sourceId),
    queryFn: async ({ signal }) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.rawFiles(workspaceId, source.id, {
        page: 1,
        pageSize: 100,
        signal,
      });
    },
    enabled,
  });
  const batchesQuery = useQuery({
    queryKey: queryKeys.sourceBatches(workspaceId, sourceId, batchRunId),
    queryFn: async ({ signal }) => {
      if (!source || !batchRunId) throw new Error("Run is unavailable.");
      return api.ingestionBatches(workspaceId, source.id, batchRunId, {
        page: 1,
        pageSize: 100,
        signal,
      });
    },
    enabled: enabled && Boolean(batchRunId),
  });

  const invalidateOperations = async () => {
    if (!source) return;
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.sourceRuns(workspaceId, source.id),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.sourceCheckpoints(workspaceId, source.id),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.sourceRawFiles(workspaceId, source.id),
      }),
      queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "data-sources"],
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.overview(workspaceId),
      }),
    ]);
  };
  const testMutation = useMutation({
    mutationFn: () => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.testDataSource(workspaceId, source.id);
    },
    onSuccess: async (result) => {
      notify.success(
        `Connection test passed · ${formatCount(result.data.sample_count)} sample records.`,
      );
      await queryClient.invalidateQueries({
        queryKey: ["workspace", workspaceId, "data-sources"],
      });
      await onTestSuccess?.();
    },
    onError: (error) => notify.fromError(error),
  });
  const previewMutation = useMutation({
    mutationFn: (stream: string) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.previewDataSource(workspaceId, source.id, {
        stream: stream || undefined,
        limit: 20,
      });
    },
    onSuccess: (result) => setPreview(result.data),
    onError: (error) => notify.fromError(error),
  });
  const discoverMutation = useMutation({
    mutationFn: () => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.discoverDataSource(workspaceId, source.id);
    },
    onSuccess: (result) => {
      setDiscoveredStreams(result.data.streams);
      setPreviewStream("");
      setPreview(undefined);
      previewMutation.reset();
      notify.success(
        `Schema discovery completed · ${formatCount(result.data.streams.length)} streams.`,
      );
    },
    onError: (error) => notify.fromError(error),
  });
  const syncModes = connector ? connectorSyncModes(connector) : [];
  const syncMode =
    source?.sync_mode === "incremental" && syncModes.includes("incremental")
      ? "incremental"
      : "full_refresh";
  const syncMutation = useMutation({
    mutationFn: () => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.syncDataSource(workspaceId, source.id, { mode: syncMode });
    },
    onSuccess: async (result) => {
      if (result.data.status === "succeeded") {
        notify.success(
          `Sync completed · ${formatCount(result.data.records_extracted)} records extracted.`,
        );
      } else {
        notify.error(
          result.data.error_summary ??
            `Sync finished with status “${result.data.status}”.`,
        );
      }
      await invalidateOperations();
    },
    onError: (error) => notify.fromError(error),
  });
  const cancelMutation = useMutation({
    mutationFn: (runId: string) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.cancelIngestionRun(workspaceId, source.id, runId);
    },
    onSuccess: async () => {
      setCancellingRun(undefined);
      notify.success("Cancellation requested.");
      await invalidateOperations();
    },
    onError: (error) => notify.fromError(error),
  });
  const retryMutation = useMutation({
    mutationFn: (runId: string) => {
      if (!source) throw new Error("Data source is unavailable.");
      return api.retryIngestionRun(workspaceId, source.id, runId);
    },
    onSuccess: async (result) => {
      if (result.data.status === "succeeded") {
        notify.success("Ingestion retry completed.");
      } else {
        notify.error(
          result.data.error_summary ??
            `Retry finished with status “${result.data.status}”.`,
        );
      }
      await invalidateOperations();
    },
    onError: (error) => notify.fromError(error),
  });

  const previewSource = () => {
    setPreview(undefined);
    previewMutation.mutate(previewStream);
  };

  const isWebhook = connector?.capabilities.webhooks === true;
  const isFileConnector = connector?.capabilities.files === true;
  const isLocalFileConnector =
    isFileConnector &&
    (connector.category === "file" || connector.category === "document");
  const latestWebhookRun = runsQuery.data?.data.find(
    (run) => run.trigger_type === "webhook",
  );

  return (
    <>
      <Drawer
        description="Run supported connector operations and inspect workspace-scoped ingestion results."
        onOpenChange={onOpenChange}
        open={open}
        title={source?.name ?? "Data source"}
      >
        {!source ? (
          <EmptyState
            title="Select a data source"
            description="Choose a source from the workspace table to inspect operations."
          />
        ) : (
          <>
            <div className="detail-grid">
              <div className="detail-card">
                <span>Connector</span>
                <strong>{connector?.name ?? "Unregistered connector"}</strong>
              </div>
              <div className="detail-card">
                <span>Source status</span>
                <StatusBadge status={source.status} />
              </div>
              <div className="detail-card">
                <span>Sync mode</span>
                <strong>{source.sync_mode.replaceAll("_", " ")}</strong>
              </div>
            </div>

            {connector && (
              <Section
                title="Connector operations"
                description="Controls are available only when the registry advertises the capability and your workspace role permits updates."
              >
                <div className="operation-actions">
                  {connector.capabilities.preview &&
                    discoveredStreams &&
                    discoveredStreams.length > 0 && (
                      <label className="form-field preview-stream-select">
                        <span>Preview stream</span>
                        <select
                          onChange={(event) => {
                            setPreviewStream(event.target.value);
                            setPreview(undefined);
                            previewMutation.reset();
                          }}
                          value={previewStream}
                        >
                          <option value="">Connector default</option>
                          {discoveredStreams.map((stream) => (
                            <option key={stream.name} value={stream.name}>
                              {stream.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  {connector.capabilities.test && !isWebhook && canUpdate && (
                    <button
                      className="button button-secondary"
                      disabled={testMutation.isPending}
                      onClick={() => testMutation.mutate()}
                      type="button"
                    >
                      {testMutation.isPending ? "Testing…" : "Test connection"}
                    </button>
                  )}
                  {connector.capabilities.discover &&
                    !isWebhook &&
                    canUpdate && (
                      <button
                        className="button button-secondary"
                        disabled={discoverMutation.isPending}
                        onClick={() => discoverMutation.mutate()}
                        type="button"
                      >
                        {discoverMutation.isPending
                          ? "Discovering…"
                          : "Discover schema"}
                      </button>
                    )}
                  {connector.capabilities.preview && !isWebhook && (
                    <button
                      className="button button-secondary"
                      disabled={previewMutation.isPending}
                      onClick={previewSource}
                      type="button"
                    >
                      {previewMutation.isPending
                        ? "Loading preview…"
                        : "Preview records"}
                    </button>
                  )}
                  {canUpdate && syncModes.length > 0 && (
                    <button
                      className="button button-primary"
                      disabled={syncMutation.isPending}
                      onClick={() => syncMutation.mutate()}
                      type="button"
                    >
                      {syncMutation.isPending
                        ? "Syncing…"
                        : `Sync now · ${syncMode.replaceAll("_", " ")}`}
                    </button>
                  )}
                  {!canUpdate && (
                    <p className="page-description">
                      Your workspace role does not allow connector changes.
                    </p>
                  )}
                  {!isWebhook &&
                    !connector.capabilities.test &&
                    !connector.capabilities.discover &&
                    !connector.capabilities.preview &&
                    syncModes.length === 0 && (
                      <p className="page-description">
                        The backend does not advertise executable operations for
                        this connector.
                      </p>
                    )}
                </div>
                {previewMutation.isPending && (
                  <LoadingState label="Loading source preview" />
                )}
                {previewMutation.isError && (
                  <ErrorState
                    error={previewMutation.error}
                    onRetry={previewSource}
                  />
                )}
                {preview && <PreviewTable preview={preview} />}
              </Section>
            )}
            {!connector && (
              <Section
                title="Connector availability"
                description="Operation controls require the live connector registry response."
              >
                {connectorStatus === "pending" ? (
                  <LoadingState label="Loading connector capabilities" />
                ) : connectorStatus === "error" ? (
                  <ErrorState
                    error={connectorError}
                    onRetry={onRetryConnector}
                  />
                ) : (
                  <div className="inline-alert info-alert">
                    This data source refers to a connector that is not present
                    in the current registry. No connector operations are
                    available.
                  </div>
                )}
              </Section>
            )}

            {discoveredStreams && (
              <Section
                title="Discovered streams and schema"
                description="Definitions returned by the latest schema-discovery request."
              >
                <SchemaStreams streams={discoveredStreams} />
              </Section>
            )}
            {!discoveredStreams && connector?.capabilities.discover && (
              <Section
                title="Streams and schema"
                description="Discover schema to inspect streams and fields. The source-list API does not expose previously persisted schema definitions."
              >
                <EmptyState
                  title="Schema not loaded in this view"
                  description="Run Discover schema to retrieve the current stream definitions."
                />
              </Section>
            )}

            <Section
              title="Run history"
              description="Recent ingestion runs returned by this source’s workspace-scoped API."
            >
              {runsQuery.isPending ? (
                <LoadingState label="Loading ingestion runs" />
              ) : runsQuery.isError ? (
                <ErrorState
                  error={runsQuery.error}
                  onRetry={() => void runsQuery.refetch()}
                />
              ) : runsQuery.data.data.length === 0 ? (
                <EmptyState
                  title="No ingestion runs"
                  description="No sync or inbound webhook run has been recorded for this source."
                />
              ) : (
                <div className="activity-list">
                  {runsQuery.data.data.map((run) => (
                    <article
                      className="activity-row run-history-row"
                      key={run.id}
                    >
                      <div className="activity-main">
                        <strong>
                          {run.trigger_type.replaceAll("_", " ")} ·{" "}
                          {run.mode.replaceAll("_", " ")}
                        </strong>
                        <span>
                          {formatDate(run.created_at)} ·{" "}
                          {formatCount(run.records_extracted)} records ·{" "}
                          {formatCount(run.batches_written)} batches
                        </span>
                        {run.error_summary && (
                          <span role="alert">{run.error_summary}</span>
                        )}
                        {run.cancel_requested && (
                          <span>Cancellation requested</span>
                        )}
                      </div>
                      <StatusBadge status={run.status} />
                      <div className="table-actions">
                        <button
                          className="text-button"
                          onClick={() =>
                            setBatchRunId((current) =>
                              current === run.id ? "" : run.id,
                            )
                          }
                          type="button"
                        >
                          {batchRunId === run.id ? "Hide batches" : "Batches"}
                        </button>
                        {canUpdate && isActiveRun(run) && (
                          <button
                            className="text-button"
                            onClick={() => setCancellingRun(run)}
                            type="button"
                          >
                            Cancel
                          </button>
                        )}
                        {canUpdate &&
                          (run.status === "failed" ||
                            run.status === "cancelled") && (
                            <button
                              className="text-button"
                              disabled={retryMutation.isPending}
                              onClick={() => retryMutation.mutate(run.id)}
                              type="button"
                            >
                              {retryMutation.isPending ? "Retrying…" : "Retry"}
                            </button>
                          )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {batchRunId && (
                <div className="operation-subsection">
                  <h3>Run batches</h3>
                  {batchesQuery.isPending ? (
                    <LoadingState label="Loading run batches" />
                  ) : batchesQuery.isError ? (
                    <ErrorState
                      error={batchesQuery.error}
                      onRetry={() => void batchesQuery.refetch()}
                    />
                  ) : batchesQuery.data.data.length === 0 ? (
                    <EmptyState
                      title="No batches recorded"
                      description="This run did not persist any ingestion batches."
                    />
                  ) : (
                    <div className="activity-list">
                      {batchesQuery.data.data.map((batch) => (
                        <article className="activity-row" key={batch.id}>
                          <div className="activity-main">
                            <strong>{batch.stream}</strong>
                            <span>
                              {formatCount(batch.record_count)} records ·{" "}
                              {formatDate(batch.created_at)}
                            </span>
                            <span>Idempotency key {batch.idempotency_key}</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Section>

            <Section
              title="Checkpoints"
              description="Committed cursor values returned by the backend."
            >
              {checkpointsQuery.isPending ? (
                <LoadingState label="Loading checkpoints" />
              ) : checkpointsQuery.isError ? (
                <ErrorState
                  error={checkpointsQuery.error}
                  onRetry={() => void checkpointsQuery.refetch()}
                />
              ) : checkpointsQuery.data.data.length === 0 ? (
                <EmptyState
                  title="No checkpoints"
                  description="No committed stream checkpoints are available yet."
                />
              ) : (
                <div className="activity-list">
                  {checkpointsQuery.data.data.map((checkpoint) => (
                    <article
                      className="activity-row"
                      key={`${checkpoint.stream}-${checkpoint.version}`}
                    >
                      <div className="activity-main">
                        <strong>{checkpoint.stream}</strong>
                        <span>
                          {checkpoint.type} · version {checkpoint.version} ·{" "}
                          {formatDate(checkpoint.committed_at)}
                        </span>
                        <code>{JSON.stringify(checkpoint.value)}</code>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </Section>

            {isFileConnector && (
              <Section
                title="File and object input guidance"
                description="Ingestion connectors read from configured sources; this dashboard does not upload source files."
              >
                {isLocalFileConnector ? (
                  <div className="inline-alert info-alert">
                    Configure the relative file path in the connector settings.
                    The API resolves it inside its configured connector file
                    root and rejects paths outside that root. Source files are
                    limited to 100 MiB. Mount the input file where the API can
                    read it, then use Test connection, Discover schema and Sync.
                  </div>
                ) : (
                  <div className="inline-alert info-alert">
                    Configure the S3-compatible bucket and prefix and attach
                    access keys through a workspace credential. The connector
                    reads source objects from the configured storage service; it
                    does not upload them. Each source object is limited to 16
                    MiB.
                  </div>
                )}
              </Section>
            )}

            {isWebhook && (
              <Section
                title="Inbound webhook"
                description="Webhook delivery status is derived from webhook-triggered ingestion runs; there is no separate status endpoint."
              >
                <div className="inline-alert info-alert">
                  POST JSON objects to{" "}
                  <code>
                    /api/v1/workspaces/{workspaceId}/data-sources/{source.id}
                    /webhook
                  </code>{" "}
                  with <code>Idempotency-Key</code> and{" "}
                  <code>X-Webhook-Signature</code> headers. Sign the raw request
                  body with the workspace webhook credential. Payloads are
                  limited to 1 MiB. Connection test, schema discovery, preview
                  and pull-sync are not supported for inbound webhooks.
                </div>
                <div className="detail-card webhook-latest-status">
                  <span>Latest recorded delivery</span>
                  {latestWebhookRun ? (
                    <div className="table-actions">
                      <StatusBadge status={latestWebhookRun.status} />
                      <span>
                        {formatDate(latestWebhookRun.created_at)} ·{" "}
                        {formatCount(latestWebhookRun.records_extracted)}{" "}
                        records
                      </span>
                    </div>
                  ) : (
                    <strong>No webhook delivery has been recorded.</strong>
                  )}
                </div>
              </Section>
            )}

            <Section
              title="Raw file manifests"
              description="Raw objects written by successful ingestion batches."
            >
              {rawFilesQuery.isPending ? (
                <LoadingState label="Loading raw file manifests" />
              ) : rawFilesQuery.isError ? (
                <ErrorState
                  error={rawFilesQuery.error}
                  onRetry={() => void rawFilesQuery.refetch()}
                />
              ) : rawFilesQuery.data.data.length === 0 ? (
                <EmptyState
                  title="No raw objects"
                  description="The backend has not recorded raw-object manifests for this source."
                />
              ) : (
                <div className="activity-list">
                  {rawFilesQuery.data.data.map((file) => (
                    <article className="activity-row" key={file.id}>
                      <div className="activity-main">
                        <strong>{file.object_key}</strong>
                        <span>
                          {file.storage_backend} · {file.content_type} ·{" "}
                          {formatBytes(file.byte_size)} ·{" "}
                          {formatCount(file.record_count)} records
                        </span>
                        <span>
                          SHA-256 {file.checksum_sha256} ·{" "}
                          {formatDate(file.created_at)}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </Section>
          </>
        )}
      </Drawer>
      <ConfirmDialog
        confirmLabel="Cancel ingestion"
        description={`Cancel the ${cancellingRun?.status ?? "active"} run started ${formatDate(cancellingRun?.created_at)}?`}
        onConfirm={() => {
          if (cancellingRun) cancelMutation.mutate(cancellingRun.id);
        }}
        onOpenChange={(isOpen) => {
          if (!isOpen && !cancelMutation.isPending) setCancellingRun(undefined);
        }}
        open={Boolean(cancellingRun)}
        pending={cancelMutation.isPending}
        title="Cancel this ingestion run?"
      />
    </>
  );
}
