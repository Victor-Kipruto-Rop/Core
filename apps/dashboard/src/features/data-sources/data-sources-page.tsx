"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ArrowUpRight,
  Database,
  Plug2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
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
import { errorMessage } from "@/lib/api/errors";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type Connector,
  type CredentialMetadata,
  type DataSource,
} from "@/lib/api/client";
import { connectorSyncModes, isConnectorExecutable } from "@/lib/connectors";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import { workspaceOnboardingPath } from "../workspaces/workspace-entry-paths";
import { SourceOperationsDrawer } from "./source-operations-drawer";
import {
  isStorageConnector,
  StorageCredentialCreator,
  StorageSourceFields,
  validateStorageConfiguration,
  type CredentialDraft,
} from "./storage-source-fields";
import "./source-registry.css";

const sourceSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
  connector_id: z.string().min(1, "Choose an executable connector."),
  credential_id: z.string().optional(),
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
  credentials = [],
  source,
  pending,
  defaultSyncMode = "full_refresh",
  requireConnectionTest = false,
  canUseCredentials = true,
  onCreateCredential,
  onCancel,
  onSubmit,
}: {
  connectors: Connector[];
  credentials?: CredentialMetadata[];
  source?: DataSource;
  pending: boolean;
  defaultSyncMode?: SourceForm["sync_mode"];
  requireConnectionTest?: boolean;
  canUseCredentials?: boolean;
  onCreateCredential?: (draft: CredentialDraft) => Promise<string>;
  onCancel: () => void;
  onSubmit: (values: SourceForm) => void;
}) {
  const credentialHelp = useId();
  const form = useForm<SourceForm>({
    resolver: zodResolver(sourceSchema),
    defaultValues: {
      name: source?.name ?? "",
      connector_id: source?.connector_id ?? "",
      credential_id: source?.credential_id ?? "",
      description: source?.description ?? "",
      sync_mode: source?.sync_mode ?? defaultSyncMode,
      configuration: JSON.stringify(source?.configuration ?? {}, null, 2),
    },
  });
  const selectedConnectorId = form.watch("connector_id");
  const selectedConnector = connectors.find(
    (connector) => connector.id === selectedConnectorId,
  );
  const canTestConnector = (connector: Connector) =>
    connector.capabilities.test === true &&
    connector.capabilities.webhooks !== true;
  const selectableConnectors = connectors.filter(
    (connector) =>
      isConnectorExecutable(connector) &&
      (!requireConnectionTest || canTestConnector(connector)),
  );
  const syncModes: DataSource["sync_mode"][] =
    connectorSyncModes(selectedConnector);
  if (!selectedConnector) {
    syncModes.push("full_refresh");
    if (!syncModes.includes(defaultSyncMode)) syncModes.push(defaultSyncMode);
  }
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
  const connectorKey = selectedConnector?.key;
  const storageConnector = isStorageConnector(connectorKey)
    ? connectorKey
    : undefined;
  const configuration = form.watch("configuration");
  const [addedCredentialId, setAddedCredentialId] = useState("");
  const submitForm = (values: SourceForm) => {
    if (storageConnector) {
      const issue = validateStorageConfiguration(storageConnector, values);
      if (issue) {
        form.setError("configuration", { type: "manual", message: issue });
        return;
      }
      if (storageConnector === "google-drive") {
        const config = JSON.parse(values.configuration) as {
          mime_types?: string[];
        };
        if (Array.isArray(config.mime_types))
          config.mime_types = config.mime_types.filter(Boolean);
        onSubmit({ ...values, configuration: JSON.stringify(config) });
        return;
      }
    }
    onSubmit(values);
  };

  return (
    <form
      className="form-stack"
      onSubmit={form.handleSubmit(submitForm)}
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
            if (
              nextConnector?.key !== selectedConnector?.key &&
              (isStorageConnector(nextConnector?.key) || storageConnector)
            ) {
              form.setValue("configuration", "{}");
              form.clearErrors("configuration");
            }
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
            const testable =
              !requireConnectionTest || canTestConnector(connector);
            return (
              <option
                disabled={!executable || !testable}
                key={connector.id}
                value={connector.id}
              >
                {connector.name} ·{" "}
                {executable
                  ? testable
                    ? connector.status
                    : `${connector.status}; connection test unavailable`
                  : `${connector.status}; not executable`}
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
        {!source && selectableConnectors.length === 0 && (
          <small role="alert">
            {requireConnectionTest
              ? "No executable connector with connection testing is available."
              : "No executable connectors are available. Planned entries cannot be selected."}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Workspace credential</span>
        <select
          aria-label="Workspace credential"
          aria-describedby={credentialHelp}
          disabled={Boolean(source) || !canUseCredentials}
          {...form.register("credential_id")}
          value={form.watch("credential_id") ?? ""}
        >
          <option value="">No credential</option>
          {addedCredentialId &&
            !credentials.some(
              (credential) => credential.id === addedCredentialId,
            ) && (
              <option value={addedCredentialId}>
                Newly saved workspace credential
              </option>
            )}
          {canUseCredentials &&
            credentials
              .filter((credential) => credential.status === "active")
              .map((credential) => (
                <option key={credential.id} value={credential.id}>
                  {credential.name} · {credential.credential_type}
                </option>
              ))}
        </select>
        <small id={credentialHelp}>
          {canUseCredentials
            ? "Credentials are encrypted by the API and are never shown again after creation."
            : "Your workspace role cannot attach stored credentials to a source."}
        </small>
      </label>
      {storageConnector &&
        !source &&
        canUseCredentials &&
        onCreateCredential && (
          <StorageCredentialCreator
            key={`credential:${storageConnector}`}
            connector={storageConnector}
            onCreate={onCreateCredential}
            onSelect={(id) => {
              setAddedCredentialId(id);
              form.setValue("credential_id", id, { shouldDirty: true });
            }}
          />
        )}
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
      {storageConnector ? (
        <StorageSourceFields
          key={`configuration:${storageConnector}`}
          connector={storageConnector}
          value={configuration}
          onChange={(value) => {
            form.setValue("configuration", value, { shouldDirty: true });
            form.clearErrors("configuration");
          }}
          error={form.formState.errors.configuration?.message}
        />
      ) : (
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
          {form.formState.errors.configuration && (
            <small role="alert">
              {form.formState.errors.configuration.message}
            </small>
          )}
        </label>
      )}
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
              (!selectedConnector ||
                !selectableConnectors.includes(selectedConnector)))
          }
          type="submit"
        >
          {pending ? "Saving…" : source ? "Save changes" : "Create source"}
        </button>
      </div>
    </form>
  );
}

export function DataSourcesPage({
  workspaceSlug,
  onboardingEntry = false,
}: {
  workspaceSlug: string;
  onboardingEntry?: boolean;
}) {
  const { workspace, permissions, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchFromUrl = searchParams.get("search") ?? "";
  const onboardingMode =
    onboardingEntry &&
    accessQuery.data?.role === "owner" &&
    accessQuery.data.onboarding_completed === false;
  const canCreateSources = permissions.has("data_sources.create");
  const canUseCredentials =
    permissions.has("credentials.use") &&
    permissions.has("credentials.read_metadata");
  const onboardingSourceId = searchParams.get("source_id");
  const onboardingOpened = useRef(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchFromUrl);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [formDrawerOpen, setFormDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<DataSource>();
  const [operating, setOperating] = useState<DataSource>();
  const [deleting, setDeleting] = useState<DataSource>();
  const [onboardingError, setOnboardingError] = useState<string>();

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
  const onboardingSourceQuery = useQuery({
    queryKey: queryKeys.dataSource(
      workspace?.id ?? workspaceSlug,
      onboardingSourceId ?? "",
    ),
    queryFn: async ({ signal }) => {
      if (!workspace || !onboardingSourceId)
        throw new Error("The saved data source is unavailable.");
      return api.dataSource(workspace.id, onboardingSourceId, signal);
    },
    enabled: Boolean(onboardingMode && workspace && onboardingSourceId),
  });
  const connectorsQuery = useQuery({
    queryKey: queryKeys.connectors,
    queryFn: ({ signal }) => api.connectors(signal),
    enabled: Boolean(workspace && permissions.has("data_sources.read")),
  });
  const setupQuery = useQuery({
    queryKey: queryKeys.workspaceOnboarding(workspace?.id ?? workspaceSlug),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.workspaceOnboarding(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace && canCreateSources),
  });
  const credentialsQuery = useQuery({
    queryKey: queryKeys.credentialMetadata(workspace?.id ?? workspaceSlug),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return api.credentialMetadata(workspace.id, signal);
    },
    enabled: Boolean(workspace && canUseCredentials),
  });

  useEffect(() => {
    if (!onboardingMode || onboardingOpened.current) return;
    if (onboardingSourceId) {
      if (onboardingSourceQuery.isPending) return;
      onboardingOpened.current = true;
      if (onboardingSourceQuery.data) {
        setOperating(onboardingSourceQuery.data.data);
      } else {
        setOnboardingError(
          onboardingSourceQuery.error
            ? `The saved data source could not be loaded: ${errorMessage(onboardingSourceQuery.error)}`
            : "The saved data source could not be found. Resume setup or choose to skip this step.",
        );
      }
      return;
    }
    if (connectorsQuery.isPending) return;
    onboardingOpened.current = true;
    setFormDrawerOpen(true);
  }, [
    connectorsQuery.isPending,
    onboardingMode,
    onboardingSourceId,
    onboardingSourceQuery.data,
    onboardingSourceQuery.error,
    onboardingSourceQuery.isPending,
  ]);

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
        credential_id: values.credential_id || null,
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
      if (onboardingMode && workspace) {
        try {
          const setup = await api.updateWorkspaceOnboardingStep(workspace.id, {
            step: "source",
            status: "pending",
            source_id: response.data.id,
          });
          queryClient.setQueryData(
            queryKeys.workspaceOnboarding(workspace.id),
            setup.data,
          );
        } catch (error) {
          setOnboardingError(
            `Source saved, but setup could not record it: ${errorMessage(error)}`,
          );
        }
      }
      await invalidateSources();
    },
    onError: (error) => notify.fromError(error),
  });

  const handleOnboardingTestSuccess = async () => {
    if (!onboardingMode || !workspace || !operating) return;
    setOnboardingError(undefined);
    try {
      const setup = await api.updateWorkspaceOnboardingStep(workspace.id, {
        step: "source",
        status: "connected",
        source_id: operating.id,
      });
      queryClient.setQueryData(
        queryKeys.workspaceOnboarding(workspace.id),
        setup.data,
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.workspaceReadiness(workspace.id),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.access(workspace.id),
        }),
      ]);
      router.replace(workspaceOnboardingPath(workspaceSlug));
    } catch (error) {
      setOnboardingError(
        `Connection test passed, but setup could not be updated: ${errorMessage(error)}`,
      );
    }
  };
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
          <div className="source-registry-cell">
            <span className="source-registry-icon">
              <Database aria-hidden="true" size={16} />
            </span>
            <div className="table-primary-cell">
              <strong>{row.original.name}</strong>
              {row.original.description && (
                <span>{row.original.description}</span>
              )}
            </div>
          </div>
        ),
      },
      {
        id: "connector",
        accessorFn: (row) =>
          connectorNames.get(row.connector_id) ??
          "Connector details unavailable",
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
    <Page className="source-registry-page">
      <header className="source-registry-hero">
        <div>
          <p className="source-registry-kicker">
            <Plug2 aria-hidden="true" size={14} /> Data engineering
          </p>
          <h1>Data sources</h1>
          <p className="source-registry-intro">
            Register what Core can ingest. Open a source’s operations to test a
            connection, import supported data, or check prior runs.
          </p>
          <div className="source-hero-actions">
            {canCreateSources && (
              <button
                className="source-registry-primary"
                onClick={() => {
                  setEditing(undefined);
                  setFormDrawerOpen(true);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={17} /> New data source
              </button>
            )}
            {permissions.has("connectors.read") && (
              <Link
                className="source-registry-secondary"
                href={`/w/${encodeURIComponent(workspaceSlug)}/connectors`}
              >
                Browse connectors <ArrowUpRight aria-hidden="true" size={14} />
              </Link>
            )}
          </div>
        </div>
        <div className="source-registry-scope">
          <span>Workspace</span>
          <strong>{workspace.name}</strong>
          <p>
            {canCreateSources
              ? "You can register new sources here."
              : "Source registration requires create permission."}
          </p>
        </div>
      </header>
      {onboardingMode && (
        <section className="inline-alert" aria-label="Workspace setup">
          <p>
            Add and test a source to complete this optional setup step. Your
            workspace&apos;s preferred sync mode is preselected where supported.
          </p>
          <Link
            className="text-button"
            href={workspaceOnboardingPath(workspaceSlug)}
          >
            Back to workspace setup
          </Link>
        </section>
      )}
      {onboardingError && (
        <div className="inline-alert error-alert" role="alert">
          {onboardingError}
        </div>
      )}
      {canCreateSources && setupQuery.isError && (
        <ErrorState
          error={setupQuery.error}
          onRetry={() => void setupQuery.refetch()}
        />
      )}
      {connectorsQuery.isError && (
        <ErrorState
          error={connectorsQuery.error}
          onRetry={() => void connectorsQuery.refetch()}
        />
      )}
      <section
        className="source-registry-panel"
        aria-labelledby="source-registry-list"
      >
        <div className="source-registry-panel-title">
          <div>
            <p className="source-registry-panel-kicker">Inventory</p>
            <h2 id="source-registry-list">Source registry</h2>
            {!sourcesQuery.isPending && !sourcesQuery.isError && (
              <p role="status">
                {sourcesQuery.data.pagination.total_items.toLocaleString()}{" "}
                {debouncedSearch ? "matching sources" : "registered sources"}
              </p>
            )}
          </div>
          <button
            className="button button-secondary"
            disabled={sourcesQuery.isFetching}
            onClick={() => {
              void sourcesQuery.refetch();
              void connectorsQuery.refetch();
            }}
            type="button"
          >
            <RefreshCw aria-hidden="true" size={15} /> Refresh
          </button>
        </div>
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
      </section>
      <Drawer
        description="Set connector options and keep credentials in workspace credential storage."
        onOpenChange={(open) => {
          setFormDrawerOpen(open);
          if (!open) setEditing(undefined);
        }}
        open={formDrawerOpen}
        title={editing ? "Edit data source" : "New data source"}
      >
        {canCreateSources && setupQuery.isPending ? (
          <LoadingState label="Loading workspace setup preferences" />
        ) : canCreateSources && setupQuery.isError ? (
          <ErrorState
            error={setupQuery.error}
            onRetry={() => void setupQuery.refetch()}
          />
        ) : canUseCredentials && credentialsQuery.isPending ? (
          <LoadingState label="Loading workspace credentials" />
        ) : canUseCredentials && credentialsQuery.isError ? (
          <ErrorState
            error={credentialsQuery.error}
            onRetry={() => void credentialsQuery.refetch()}
          />
        ) : connectorsQuery.isPending ? (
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
            credentials={credentialsQuery.data ?? []}
            onCreateCredential={
              permissions.has("credentials.create") && canUseCredentials
                ? async (draft) => {
                    const stored = await api.createCredential(
                      workspace.id,
                      draft,
                    );
                    queryClient.setQueryData<CredentialMetadata[]>(
                      queryKeys.credentialMetadata(workspace.id),
                      (current) => [...(current ?? []), stored],
                    );
                    return stored.id;
                  }
                : undefined
            }
            defaultSyncMode={
              setupQuery.data?.preferences.default_sync_mode ?? "full_refresh"
            }
            onCancel={() => setFormDrawerOpen(false)}
            onSubmit={(values) => {
              if (editing) updateMutation.mutate(values);
              else createMutation.mutate(values);
            }}
            pending={createMutation.isPending || updateMutation.isPending}
            requireConnectionTest={onboardingMode}
            canUseCredentials={canUseCredentials}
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
        onTestSuccess={handleOnboardingTestSuccess}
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
