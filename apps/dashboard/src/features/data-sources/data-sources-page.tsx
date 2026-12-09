"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/ui/data-table";
import { ConfirmDialog, Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type Connector, type DataSource } from "@/lib/api/client";
import { connectorSyncModes, isConnectorExecutable } from "@/lib/connectors";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import { SourceOperationsDrawer } from "./source-operations-drawer";

const sourceSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
  connector_id: z.string().min(1, "Choose an executable connector."),
  description: z.string().max(1000).optional(),
  sync_mode: z.enum(["full_refresh", "incremental", "streaming"]),
  configuration: z
    .string()
    .min(2, "Use a JSON object, for example {}.")
    .refine((value) => {
      try {
        const parsed: unknown = JSON.parse(value);
        return (
          typeof parsed === "object" &&
          parsed !== null &&
          !Array.isArray(parsed)
        );
      } catch {
        return false;
      }
    }, "Configuration must be a valid JSON object."),
});

type SourceForm = z.infer<typeof sourceSchema>;

export function SourceFormFields({
  connectors,
  source,
  pending,
  onCancel,
  onSubmit,
}: {
  connectors: Connector[];
  source?: DataSource;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: SourceForm) => void;
}) {
  const form = useForm<SourceForm>({
    resolver: zodResolver(sourceSchema),
    defaultValues: {
      name: source?.name ?? "",
      connector_id: source?.connector_id ?? "",
      description: source?.description ?? "",
      sync_mode: source?.sync_mode ?? "full_refresh",
      configuration: JSON.stringify(source?.configuration ?? {}, null, 2),
    },
  });
  const selectedConnectorId = form.watch("connector_id");
  const selectedConnector = connectors.find(
    (connector) => connector.id === selectedConnectorId,
  );
  const executableConnectors = connectors.filter(isConnectorExecutable);
  const syncModes: DataSource["sync_mode"][] =
    connectorSyncModes(selectedConnector);
  if (!selectedConnector) syncModes.push("full_refresh");
  if (source && !syncModes.includes(source.sync_mode)) {
    syncModes.push(source.sync_mode);
  }
  if (syncModes.length === 0) syncModes.push("full_refresh");
  const connectorField = form.register("connector_id");
  const isWebhook = selectedConnector?.capabilities.webhooks === true;
  const isFileConnector =
    selectedConnector?.capabilities.files === true &&
    (selectedConnector.category === "file" ||
      selectedConnector.category === "document");
  const isObjectStorageConnector =
    selectedConnector?.capabilities.files === true &&
    selectedConnector.category === "cloud_storage";

  return (
    <form
      className="form-stack"
      onSubmit={form.handleSubmit(onSubmit)}
      noValidate
    >
      <label className="form-field">
        <span>
          Source name <b aria-hidden="true">*</b>
        </span>
        <input autoComplete="off" {...form.register("name")} />
        {form.formState.errors.name && (
          <small role="alert">{form.formState.errors.name.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>
          Connector <b aria-hidden="true">*</b>
        </span>
        <select
          disabled={Boolean(source)}
          {...connectorField}
          onChange={(event) => {
            void connectorField.onChange(event);
            if (source) return;
            const nextConnector = connectors.find(
              (connector) => connector.id === event.target.value,
            );
            const nextModes = connectorSyncModes(nextConnector);
            const selectedMode = form.getValues("sync_mode");
            if (!nextModes.some((mode) => mode === selectedMode)) {
              form.setValue("sync_mode", nextModes[0] ?? "full_refresh");
            }
          }}
        >
          <option value="">Select an executable connector</option>
          {connectors.map((connector) => {
            const executable = isConnectorExecutable(connector);
            return (
              <option
                disabled={!executable}
                key={connector.id}
                value={connector.id}
              >
                {connector.name} ·{" "}
                {executable
                  ? connector.status
                  : `${connector.status} — not executable`}
              </option>
            );
          })}
        </select>
        {form.formState.errors.connector_id && (
          <small role="alert">
            {form.formState.errors.connector_id.message}
          </small>
        )}
        {source && (
          <small>Connector type cannot be changed after creation.</small>
        )}
        {!source && executableConnectors.length === 0 && (
          <small role="alert">
            No executable connectors are available. Planned entries cannot be
            selected.
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Description</span>
        <textarea rows={3} {...form.register("description")} />
        {form.formState.errors.description && (
          <small role="alert">
            {form.formState.errors.description.message}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Synchronization mode</span>
        <select {...form.register("sync_mode")}>
          {syncModes.map((mode) => (
            <option key={mode} value={mode}>
              {mode.replaceAll("_", " ")}
              {mode === "streaming" ? " · manual sync unavailable" : ""}
            </option>
          ))}
        </select>
        {isWebhook ? (
          <small>
            Inbound webhook events are ingested through the signed webhook
            endpoint. The API requires a stored mode value, but webhook delivery
            does not use pull-sync.
          </small>
        ) : selectedConnector?.capabilities.incremental ? (
          <small>
            Incremental sync is advertised by the connector. Backend validation
            may require a configured cursor or pagination strategy.
          </small>
        ) : (
          <small>
            Manual sync uses full refresh for this connector. Scheduled sync is
            not available in this phase.
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Connector configuration (JSON)</span>
        <textarea
          className="code-input"
          spellCheck={false}
          rows={7}
          {...form.register("configuration")}
        />
        <small>
          Connector-specific settings are sent to the backend. Never include a
          password, token, API key or webhook secret; secrets belong in a
          workspace credential.
        </small>
        {isFileConnector && (
          <small>
            File connectors read a path relative to the API configured file
            root. The dashboard has no file upload endpoint.
          </small>
        )}
        {isObjectStorageConnector && (
          <small>
            S3-compatible connectors read from a configured bucket and prefix;
            the dashboard does not upload objects. Keep access keys in a
            workspace credential.
          </small>
        )}
        {form.formState.errors.configuration && (
          <small role="alert">
            {form.formState.errors.configuration.message}
          </small>
        )}
      </label>
      <div className="form-actions">
        <button
          className="button button-secondary"
          disabled={pending}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={
            pending ||
            (!source &&
              (!selectedConnector || !isConnectorExecutable(selectedConnector)))
          }
          type="submit"
        >
          {pending ? "Saving…" : source ? "Save changes" : "Create source"}
        </button>
      </div>
    </form>
  );
}

export function DataSourcesPage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const searchFromUrl = searchParams.get("search") ?? "";
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchFromUrl);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [formDrawerOpen, setFormDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<DataSource>();
  const [operating, setOperating] = useState<DataSource>();
  const [deleting, setDeleting] = useState<DataSource>();

  useEffect(() => {
    setSearch(searchFromUrl);
    setPage(1);
  }, [searchFromUrl]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const sourcesQuery = useQuery({
    queryKey: queryKeys.dataSources(
      workspace?.id ?? workspaceSlug,
      page,
      debouncedSearch,
    ),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.dataSources(workspace.id, page, signal, debouncedSearch);
    },
    enabled: Boolean(workspace && permissions.has("data_sources.read")),
  });
  const connectorsQuery = useQuery({
    queryKey: queryKeys.connectors,
    queryFn: ({ signal }) => api.connectors(signal),
    enabled: Boolean(workspace && permissions.has("data_sources.read")),
  });

  const invalidateSources = async () => {
    if (!workspace) return;
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["workspace", workspace.id, "data-sources"],
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.overview(workspace.id),
      }),
    ]);
  };
  const createMutation = useMutation({
    mutationFn: (values: SourceForm) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.createDataSource(workspace.id, {
        connector_id: values.connector_id,
        name: values.name,
        description: values.description || null,
        sync_mode: values.sync_mode,
        configuration: JSON.parse(values.configuration) as Record<
          string,
          unknown
        >,
      });
    },
    onSuccess: async (response) => {
      notify.success("Data source created.");
      setFormDrawerOpen(false);
      setOperating(response.data);
      await invalidateSources();
    },
    onError: (error) => notify.fromError(error),
  });
  const updateMutation = useMutation({
    mutationFn: (values: SourceForm) => {
      if (!workspace || !editing)
        throw new Error("Source is no longer available.");
      return api.updateDataSource(workspace.id, editing.id, {
        name: values.name,
        description: values.description || null,
        sync_mode: values.sync_mode,
        configuration: JSON.parse(values.configuration) as Record<
          string,
          unknown
        >,
      });
    },
    onSuccess: async () => {
      notify.success("Data source updated.");
      setFormDrawerOpen(false);
      setEditing(undefined);
      await invalidateSources();
    },
    onError: (error) => notify.fromError(error),
  });
  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!workspace || !deleting)
        throw new Error("Source is no longer available.");
      return api.deleteDataSource(workspace.id, deleting.id);
    },
    onSuccess: async () => {
      notify.success("Data source removed.");
      setDeleting(undefined);
      await invalidateSources();
    },
    onError: (error) => notify.fromError(error),
  });

  const connectorNames = useMemo(
    () =>
      new Map(
        (connectorsQuery.data ?? []).map((connector) => [
          connector.id,
          connector.name,
        ]),
      ),
    [connectorsQuery.data],
  );
  const connectorById = useMemo(
    () =>
      new Map(
        (connectorsQuery.data ?? []).map((connector) => [
          connector.id,
          connector,
        ]),
      ),
    [connectorsQuery.data],
  );
  const columns = useMemo<ColumnDef<DataSource, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Source",
        cell: ({ row }) => (
          <div className="table-primary-cell">
            <strong>{row.original.name}</strong>
            <span>{row.original.description || "No description"}</span>
          </div>
        ),
      },
      {
        id: "connector",
        accessorFn: (row) =>
          connectorNames.get(row.connector_id) ?? "Unregistered connector",
        header: "Connector",
      },
      {
        accessorKey: "sync_mode",
        header: "Sync mode",
        cell: ({ getValue }) => String(getValue()).replaceAll("_", " "),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "updated_at",
        header: "Last updated",
        cell: ({ getValue }) => formatDate(String(getValue())),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div className="table-actions">
            <button
              className="text-button"
              onClick={() => setOperating(row.original)}
              type="button"
            >
              Operations
            </button>
            {permissions.has("data_sources.update") && (
              <button
                className="text-button"
                onClick={() => {
                  setEditing(row.original);
                  setFormDrawerOpen(true);
                }}
                type="button"
              >
                Edit
              </button>
            )}
            {permissions.has("data_sources.delete") && (
              <button
                aria-label={`Delete ${row.original.name}`}
                className="icon-button icon-danger"
                onClick={() => setDeleting(row.original)}
                type="button"
              >
                <Trash2 aria-hidden="true" size={15} />
              </button>
            )}
          </div>
        ),
      },
    ],
    [connectorNames, permissions],
  );

  if (!workspace)
    return (
      <div className="page-content">
        <LoadingState label="Loading workspace" />
      </div>
    );
  if (!permissions.has("data_sources.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );
  return (
    <Page>
      <PageHeader
        title="Data sources"
        description="Configure workspace connectors, run supported ingestion operations and inspect their results."
        actions={
          <>
            <button
              className="button button-secondary"
              disabled={sourcesQuery.isFetching}
              onClick={() => void sourcesQuery.refetch()}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} /> Refresh
            </button>
            {permissions.has("data_sources.create") && (
              <button
                className="button button-primary"
                onClick={() => {
                  setEditing(undefined);
                  setFormDrawerOpen(true);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={16} /> New data source
              </button>
            )}
          </>
        }
      />
      {connectorsQuery.isError && (
        <ErrorState
          error={connectorsQuery.error}
          onRetry={() => void connectorsQuery.refetch()}
        />
      )}
      {sourcesQuery.isPending ? (
        <LoadingState label="Loading data sources" />
      ) : sourcesQuery.isError ? (
        <ErrorState
          error={sourcesQuery.error}
          onRetry={() => void sourcesQuery.refetch()}
        />
      ) : sourcesQuery.data.data.length === 0 && !debouncedSearch ? (
        <EmptyState
          title="No data sources yet"
          description="Create a source with an executable connector. Planned connectors cannot be used for ingestion."
          action={
            permissions.has("data_sources.create") ? (
              <button
                className="button button-primary"
                onClick={() => setFormDrawerOpen(true)}
                type="button"
              >
                <Plus aria-hidden="true" size={16} /> Create data source
              </button>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={sourcesQuery.data.data}
          emptyDescription="No data sources match the current search."
          searchPlaceholder="Search source names"
          serverPagination={{
            page,
            pageSize: sourcesQuery.data.pagination.page_size,
            totalItems: sourcesQuery.data.pagination.total_items,
            totalPages: sourcesQuery.data.pagination.total_pages,
            onPageChange: setPage,
          }}
          serverSearch={{ value: search, onChange: setSearch }}
        />
      )}
      <Drawer
        description="Set connector options and keep credentials in workspace credential storage."
        onOpenChange={(open) => {
          setFormDrawerOpen(open);
          if (!open) setEditing(undefined);
        }}
        open={formDrawerOpen}
        title={editing ? "Edit data source" : "New data source"}
      >
        {connectorsQuery.isPending ? (
          <LoadingState label="Loading registered connectors" />
        ) : connectorsQuery.isError ? (
          <ErrorState
            error={connectorsQuery.error}
            onRetry={() => void connectorsQuery.refetch()}
          />
        ) : connectorsQuery.data.length === 0 ? (
          <EmptyState
            title="No connectors registered"
            description="The connector registry returned no entries."
          />
        ) : (
          <SourceFormFields
            connectors={connectorsQuery.data}
            onCancel={() => setFormDrawerOpen(false)}
            onSubmit={(values) => {
              if (editing) updateMutation.mutate(values);
              else createMutation.mutate(values);
            }}
            pending={createMutation.isPending || updateMutation.isPending}
            source={editing}
          />
        )}
      </Drawer>
      <SourceOperationsDrawer
        key={operating?.id ?? "no-source"}
        canUpdate={permissions.has("data_sources.update")}
        connector={
          operating ? connectorById.get(operating.connector_id) : undefined
        }
        connectorError={connectorsQuery.error}
        connectorStatus={
          connectorsQuery.isPending
            ? "pending"
            : connectorsQuery.isError
              ? "error"
              : "success"
        }
        onRetryConnector={() => void connectorsQuery.refetch()}
        onOpenChange={(open) => {
          if (!open) setOperating(undefined);
        }}
        open={Boolean(operating)}
        source={operating}
        workspaceId={workspace.id}
      />
      <ConfirmDialog
        confirmLabel="Delete data source"
        description={`This will remove metadata for “${deleting?.name ?? "this source"}”. It does not delete external source files or downstream copies.`}
        onConfirm={() => deleteMutation.mutate()}
        onOpenChange={(open) => {
          if (!open) setDeleting(undefined);
        }}
        open={Boolean(deleting)}
        pending={deleteMutation.isPending}
        title="Remove data source?"
      />
    </Page>
  );
}
