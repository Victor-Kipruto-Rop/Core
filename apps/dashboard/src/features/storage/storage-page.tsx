"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Cloud, Download, Plus, RefreshCw, UploadCloud } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/ui/data-table";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  api,
  type CredentialMetadata,
  type StorageConnection,
  type StorageObject,
} from "@/lib/api/client";
import { formatBytes, formatCount, formatDate } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";
import { useWorkspaceScope } from "../workspaces/hooks";
import "../datasets/dataset-inventory.css";
import "./storage-console.css";

const connectionSchema = z
  .object({
    name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
    provider: z.enum(["minio", "aws_s3", "cloudflare_r2"]),
    endpoint: z.string().trim().max(2048),
    region: z.string().trim().max(64),
    bucket: z.string().trim().min(1, "Enter a bucket name.").max(255),
    base_prefix: z.string().trim().max(1024),
    credential_id: z.string(),
  })
  .superRefine((value, context) => {
    if (value.provider === "aws_s3" && !value.region) {
      context.addIssue({
        code: "custom",
        path: ["region"],
        message: "Enter the AWS region.",
      });
    }
    if (value.provider !== "aws_s3" && !value.endpoint) {
      context.addIssue({
        code: "custom",
        path: ["endpoint"],
        message: "Enter the provider endpoint.",
      });
    }
    if (value.provider === "cloudflare_r2" && !value.credential_id) {
      context.addIssue({
        code: "custom",
        path: ["credential_id"],
        message: "Choose a scoped R2 credential.",
      });
    }
  });

type ConnectionForm = z.infer<typeof connectionSchema>;

function isStorageProvider(
  value: string | null,
): value is ConnectionForm["provider"] {
  return value === "minio" || value === "aws_s3" || value === "cloudflare_r2";
}

const credentialSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(255),
  access_key_id: z.string().trim().min(1, "Enter the access key ID."),
  secret_access_key: z.string().min(1, "Enter the secret access key."),
  session_token: z.string(),
});

type CredentialForm = z.infer<typeof credentialSchema>;
const MAX_DIRECT_UPLOAD_BYTES = 5 * 1024 * 1024;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(new Error("The selected file could not be read."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("The selected file could not be encoded."));
        return;
      }
      const separator = reader.result.indexOf(",");
      if (separator < 0) {
        reject(new Error("The selected file could not be encoded."));
        return;
      }
      resolve(reader.result.slice(separator + 1));
    };
    reader.readAsDataURL(file);
  });
}

function CredentialFields({
  pending,
  onCancel,
  onSubmit,
}: {
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: CredentialForm) => void;
}) {
  const form = useForm<CredentialForm>({
    resolver: zodResolver(credentialSchema),
    defaultValues: {
      name: "",
      access_key_id: "",
      secret_access_key: "",
      session_token: "",
    },
  });
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <label className="form-field">
        <span>Credential name</span>
        <input autoComplete="off" {...form.register("name")} />
        {form.formState.errors.name && (
          <small role="alert">{form.formState.errors.name.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Access key ID</span>
        <input autoComplete="off" {...form.register("access_key_id")} />
        {form.formState.errors.access_key_id && (
          <small role="alert">
            {form.formState.errors.access_key_id.message}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Secret access key</span>
        <input
          autoComplete="off"
          type="password"
          {...form.register("secret_access_key")}
        />
        {form.formState.errors.secret_access_key && (
          <small role="alert">
            {form.formState.errors.secret_access_key.message}
          </small>
        )}
      </label>
      <label className="form-field">
        <span>Session token (optional)</span>
        <input
          autoComplete="off"
          type="password"
          {...form.register("session_token")}
        />
      </label>
      <small>
        The secret is encrypted by the API. It will not be shown again after you
        save it.
      </small>
      <div className="dialog-actions">
        <button
          className="button button-secondary"
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={pending}
          type="submit"
        >
          {pending ? "Saving…" : "Save credential"}
        </button>
      </div>
    </form>
  );
}

export function ConnectionFields({
  credentials,
  initialProvider = "minio",
  pending,
  onCancel,
  onSubmit,
}: {
  credentials: CredentialMetadata[];
  initialProvider?: ConnectionForm["provider"];
  pending: boolean;
  onCancel: () => void;
  onSubmit: (values: ConnectionForm) => void;
}) {
  const form = useForm<ConnectionForm>({
    resolver: zodResolver(connectionSchema),
    defaultValues: {
      name: "",
      provider: initialProvider,
      endpoint: initialProvider === "minio" ? "http://minio:9000" : "",
      region: "us-east-1",
      bucket: "",
      base_prefix: "",
      credential_id: "",
    },
  });
  const provider = form.watch("provider");
  return (
    <form
      className="form-stack"
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <label className="form-field">
        <span>Connection name</span>
        <input autoComplete="off" {...form.register("name")} />
        {form.formState.errors.name && (
          <small role="alert">{form.formState.errors.name.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Provider</span>
        <select
          {...form.register("provider")}
          onChange={(event) => {
            form.setValue(
              "provider",
              event.target.value as ConnectionForm["provider"],
            );
            form.setValue(
              "endpoint",
              event.target.value === "minio" ? "http://minio:9000" : "",
            );
          }}
        >
          <option value="minio">MinIO</option>
          <option value="aws_s3">AWS S3</option>
          <option value="cloudflare_r2">Cloudflare R2</option>
        </select>
      </label>
      {provider !== "aws_s3" && (
        <label className="form-field">
          <span>
            {provider === "minio" ? "MinIO endpoint" : "R2 account endpoint"}
          </span>
          <input autoComplete="url" {...form.register("endpoint")} />
          {form.formState.errors.endpoint && (
            <small role="alert">{form.formState.errors.endpoint.message}</small>
          )}
        </label>
      )}
      <label className="form-field">
        <span>
          {provider === "aws_s3" ? "AWS region" : "Region (optional)"}
        </span>
        <input autoComplete="off" {...form.register("region")} />
        {form.formState.errors.region && (
          <small role="alert">{form.formState.errors.region.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Existing bucket</span>
        <input autoComplete="off" {...form.register("bucket")} />
        {form.formState.errors.bucket && (
          <small role="alert">{form.formState.errors.bucket.message}</small>
        )}
      </label>
      <label className="form-field">
        <span>Base prefix (optional)</span>
        <input autoComplete="off" {...form.register("base_prefix")} />
      </label>
      <label className="form-field">
        <span>
          Workspace credential{" "}
          {provider === "cloudflare_r2" ? "" : "(optional)"}
        </span>
        <select {...form.register("credential_id")}>
          <option value="">
            {provider === "aws_s3"
              ? "Use workload identity"
              : "Select a credential"}
          </option>
          {credentials.map((credential) => (
            <option key={credential.id} value={credential.id}>
              {credential.name} · {credential.credential_type}
            </option>
          ))}
        </select>
        {form.formState.errors.credential_id && (
          <small role="alert">
            {form.formState.errors.credential_id.message}
          </small>
        )}
        <small>
          Store access keys in a workspace credential. This form never sends
          secret values.
        </small>
      </label>
      <div className="dialog-actions">
        <button
          className="button button-secondary"
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={pending}
          type="submit"
        >
          {pending ? "Creating…" : "Create connection"}
        </button>
      </div>
    </form>
  );
}

export function StoragePage({ workspaceSlug }: { workspaceSlug: string }) {
  return <StorageWorkspace key={workspaceSlug} workspaceSlug={workspaceSlug} />;
}

function StorageWorkspace({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  const router = useRouter();
  const searchParams = useSearchParams();
  const providerParameter = searchParams.get("provider");
  const initialProvider = isStorageProvider(providerParameter)
    ? providerParameter
    : undefined;
  const queryClient = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [credentialDrawerOpen, setCredentialDrawerOpen] = useState(false);
  const [uploadDrawerOpen, setUploadDrawerOpen] = useState(false);
  const [objectPage, setObjectPage] = useState(1);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadConnectionId, setUploadConnectionId] = useState("");
  const [uploadLayer, setUploadLayer] = useState<
    "bronze" | "documents" | "artifacts"
  >("documents");
  const [uploadInputKey, setUploadInputKey] = useState(0);
  const uploadAbortController = useRef<AbortController | null>(null);
  const [holdObject, setHoldObject] = useState<StorageObject | null>(null);
  const [holdReason, setHoldReason] = useState("");
  const [releaseReason, setReleaseReason] = useState("");
  const onboardingMode =
    searchParams.get("onboarding") === "1" &&
    accessQuery.data?.role === "owner";
  const onboardingOpened = useRef(false);
  const workspaceId = workspace?.id ?? workspaceSlug;
  const connectionsQuery = useQuery({
    queryKey: queryKeys.storageConnections(workspaceId),
    queryFn: ({ signal }) => api.storageConnections(workspaceId, signal),
    enabled: Boolean(workspace && permissions.has("storage.connections.read")),
  });
  const overviewQuery = useQuery({
    queryKey: queryKeys.storageOverview(workspaceId),
    queryFn: ({ signal }) => api.storageOverview(workspaceId, signal),
    enabled: Boolean(workspace && permissions.has("storage.connections.read")),
  });
  const objectsQuery = useQuery({
    queryKey: queryKeys.storageObjects(workspaceId, objectPage),
    queryFn: ({ signal }) =>
      api.storageObjects(workspaceId, objectPage, signal),
    enabled: Boolean(workspace && permissions.has("storage.connections.read")),
  });
  const holdsQuery = useQuery({
    queryKey: queryKeys.storageHolds(workspaceId, holdObject?.id ?? ""),
    queryFn: ({ signal }) =>
      api.storageHolds(workspaceId, holdObject?.id ?? "", signal),
    enabled: Boolean(
      workspace && holdObject && permissions.has("storage.holds.manage"),
    ),
  });
  const credentialsQuery = useQuery({
    queryKey: queryKeys.credentialMetadata(workspaceId),
    queryFn: ({ signal }) => api.credentialMetadata(workspaceId, signal),
    enabled: Boolean(
      drawerOpen && workspace && permissions.has("credentials.read_metadata"),
    ),
  });
  useEffect(() => {
    if (!onboardingMode || onboardingOpened.current) return;
    onboardingOpened.current = true;
    setDrawerOpen(true);
  }, [onboardingMode]);
  const createMutation = useMutation({
    mutationFn: (values: ConnectionForm) =>
      api.createStorageConnection(workspaceId, {
        name: values.name,
        provider: values.provider,
        endpoint: values.provider === "aws_s3" ? null : values.endpoint,
        region: values.region || null,
        bucket: values.bucket,
        base_prefix: values.base_prefix,
        credential_id: values.credential_id || null,
      }),
    onSuccess: async () => {
      setDrawerOpen(false);
      notify.success("Storage connection created. Test it before use.");
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.storageConnections(workspaceId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.storageOverview(workspaceId),
        }),
      ]);
      if (onboardingMode) {
        router.replace(`/onboarding/${encodeURIComponent(workspaceSlug)}`);
      }
    },
    onError: (error) => notify.fromError(error),
  });
  const credentialMutation = useMutation({
    mutationFn: (values: CredentialForm) =>
      api.createCredential(workspaceId, {
        name: values.name,
        credential_type: "s3",
        plaintext_value: JSON.stringify({
          access_key_id: values.access_key_id,
          secret_access_key: values.secret_access_key,
          ...(values.session_token
            ? { session_token: values.session_token }
            : {}),
        }),
      }),
    onSuccess: async () => {
      setCredentialDrawerOpen(false);
      notify.success("Storage credential saved.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.credentialMetadata(workspaceId),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const testMutation = useMutation({
    mutationFn: (connectionId: string) =>
      api.testStorageConnection(workspaceId, connectionId),
    onSuccess: async () => {
      notify.success("Bucket access verified.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.storageConnections(workspaceId),
      });
    },
    onError: async (error) => {
      notify.fromError(error);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.storageConnections(workspaceId),
      });
    },
  });
  const uploadMutation = useMutation({
    mutationFn: async ({
      file,
      connectionId,
      layer,
    }: {
      file: File;
      connectionId: string;
      layer: "bronze" | "documents" | "artifacts";
    }) => {
      if (file.size === 0 || file.size > MAX_DIRECT_UPLOAD_BYTES) {
        throw new Error("Choose a file between 1 byte and 5 MB.");
      }
      uploadAbortController.current = new AbortController();
      return api.uploadStorageObject(
        workspaceId,
        {
          connection_id: connectionId,
          layer,
          filename: file.name,
          content_type: file.type || "application/octet-stream",
          content_base64: await fileToBase64(file),
          idempotency_key: crypto.randomUUID(),
        },
        uploadAbortController.current.signal,
      );
    },
    onSuccess: async () => {
      uploadAbortController.current = null;
      setUploadDrawerOpen(false);
      setUploadFile(null);
      setUploadInputKey((current) => current + 1);
      setObjectPage(1);
      notify.success("File uploaded and registered.");
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.storageOverview(workspaceId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.storageObjects(workspaceId, 1),
        }),
      ]);
    },
    onError: (error) => {
      uploadAbortController.current = null;
      if (error instanceof DOMException && error.name === "AbortError") {
        notify.info("Upload cancelled.");
        return;
      }
      notify.fromError(error);
    },
  });
  const downloadMutation = useMutation({
    mutationFn: (objectId: string) =>
      api.downloadSmallStorageObject(workspaceId, objectId),
    onSuccess: (result) => {
      const bytes = Uint8Array.from(atob(result.content_base64), (character) =>
        character.charCodeAt(0),
      );
      const url = URL.createObjectURL(
        new Blob([bytes], { type: result.content_type }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = result.filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      notify.success("Download ready.");
    },
    onError: (error) => notify.fromError(error),
  });
  const placeHoldMutation = useMutation({
    mutationFn: ({ objectId, reason }: { objectId: string; reason: string }) =>
      api.placeStorageHold(workspaceId, objectId, reason),
    onSuccess: async (hold) => {
      setHoldReason("");
      notify.success("Object hold placed.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.storageHolds(workspaceId, hold.object_id),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const releaseHoldMutation = useMutation({
    mutationFn: ({ holdId, reason }: { holdId: string; reason: string }) =>
      api.releaseStorageHold(workspaceId, holdId, reason),
    onSuccess: async (hold) => {
      setReleaseReason("");
      notify.success("Object hold released.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.storageHolds(workspaceId, hold.object_id),
      });
    },
    onError: (error) => notify.fromError(error),
  });
  const columns = useMemo<ColumnDef<StorageConnection, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Connection",
        cell: ({ row }) => (
          <div className="table-primary-cell with-icon">
            <span className="connector-icon">
              <Cloud aria-hidden="true" size={16} />
            </span>
            <span>
              <strong>{row.original.name}</strong>
              <small>{row.original.bucket}</small>
            </span>
          </div>
        ),
      },
      {
        accessorKey: "provider",
        header: "Provider",
        cell: ({ row }) => row.original.provider.replaceAll("_", " "),
      },
      {
        accessorKey: "health_status",
        header: "Health",
        cell: ({ row }) => <StatusBadge status={row.original.health_status} />,
      },
      {
        accessorKey: "last_tested_at",
        header: "Last tested",
        cell: ({ row }) => formatDate(row.original.last_tested_at),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          permissions.has("storage.connections.manage") ? (
            <button
              className="button button-secondary button-small"
              disabled={testMutation.isPending}
              onClick={() => testMutation.mutate(row.original.id)}
              type="button"
            >
              {testMutation.isPending &&
              testMutation.variables === row.original.id
                ? "Testing…"
                : "Test connection"}
            </button>
          ) : null,
      },
    ],
    [permissions, testMutation],
  );
  const objectColumns = useMemo<ColumnDef<StorageObject, unknown>[]>(
    () => [
      {
        accessorKey: "object_key",
        header: "Object key",
        cell: ({ row }) => (
          <span className="mono">{row.original.object_key}</span>
        ),
      },
      {
        accessorKey: "storage_layer",
        header: "Layer",
        cell: ({ row }) => row.original.storage_layer,
      },
      {
        accessorKey: "byte_size",
        header: "Size",
        cell: ({ row }) => formatBytes(row.original.byte_size),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "created_at",
        header: "Created",
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        id: "download",
        header: "Download",
        cell: ({ row }) =>
          row.original.status !== "committed" ? null : row.original.byte_size <=
            MAX_DIRECT_UPLOAD_BYTES ? (
            <button
              className="button button-secondary button-small"
              disabled={downloadMutation.isPending}
              onClick={() => downloadMutation.mutate(row.original.id)}
              type="button"
              aria-label={`Download ${row.original.object_key}`}
            >
              <Download aria-hidden="true" size={14} />
              {downloadMutation.isPending &&
              downloadMutation.variables === row.original.id
                ? "Preparing…"
                : "Download"}
            </button>
          ) : (
            <a
              className="button button-secondary button-small"
              href={`/api/backend/workspaces/${encodeURIComponent(workspaceId)}/storage/objects/${encodeURIComponent(row.original.id)}/stream`}
              aria-label={`Download ${row.original.object_key}`}
            >
              <Download aria-hidden="true" size={14} /> Download
            </a>
          ),
      },
      {
        id: "holds",
        header: "Holds",
        cell: ({ row }) =>
          permissions.has("storage.holds.manage") ? (
            <button
              className="button button-secondary button-small"
              onClick={() => {
                setHoldReason("");
                setReleaseReason("");
                setHoldObject(row.original);
              }}
              type="button"
            >
              Manage holds
            </button>
          ) : null,
      },
    ],
    [downloadMutation, permissions, workspaceId],
  );
  const writableConnections = (connectionsQuery.data ?? []).filter(
    (connection) =>
      connection.write_enabled && connection.status === "configured",
  );

  if (workspaceQuery.isPending || accessQuery.isPending)
    return (
      <Page>
        <LoadingState label="Loading workspace" />
      </Page>
    );
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState error={workspaceQuery.error ?? accessQuery.error} />
      </Page>
    );
  if (!workspace || !permissions.has("storage.connections.read"))
    return (
      <Page>
        <AccessDenied
          href={`/w/${encodeURIComponent(workspaceSlug)}/overview`}
        />
      </Page>
    );

  const refreshing =
    connectionsQuery.isFetching ||
    overviewQuery.isFetching ||
    objectsQuery.isFetching;
  const refresh = () => {
    void Promise.all([
      connectionsQuery.refetch(),
      overviewQuery.refetch(),
      objectsQuery.refetch(),
    ]);
  };
  return (
    <Page className="storage-console">
      <header className="dataset-inventory-hero storage-hero">
        <div>
          <p className="dataset-kicker">
            <Cloud size={17} aria-hidden="true" /> Data management
          </p>
          <h1>Cloud storage</h1>
          <p>
            Review the workspace object inventory and manage access to existing
            buckets. A registered connection is not verified until its bucket
            access check succeeds.
          </p>
          <div className="dataset-hero-actions">
            {permissions.has("storage.connections.manage") && (
              <button
                className="button button-primary"
                onClick={() => {
                  createMutation.reset();
                  setDrawerOpen(true);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={16} /> Add connection
              </button>
            )}
            {permissions.has("storage.connections.manage") && (
              <button
                className="button button-secondary"
                onClick={() => setUploadDrawerOpen(true)}
                type="button"
              >
                <UploadCloud aria-hidden="true" size={16} /> Upload a file
              </button>
            )}
            {permissions.has("credentials.create") && (
              <button
                className="button button-secondary"
                onClick={() => setCredentialDrawerOpen(true)}
                type="button"
              >
                Add credential
              </button>
            )}
            <button
              className="button button-secondary"
              disabled={refreshing}
              onClick={refresh}
              type="button"
            >
              <RefreshCw aria-hidden="true" size={15} />{" "}
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Registered connections</span>
          <strong>
            {overviewQuery.isSuccess
              ? formatCount(overviewQuery.data.connection_count)
              : "—"}
          </strong>
          <small>
            {overviewQuery.isError
              ? "Connection count unavailable"
              : "Count returned by Core for this workspace"}
          </small>
        </aside>
      </header>
      {overviewQuery.isPending ? (
        <LoadingState label="Loading storage usage" />
      ) : overviewQuery.isError ? (
        <ErrorState
          error={overviewQuery.error}
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : (
        <div className="metric-grid" aria-label="Storage usage">
          {[
            {
              label: "Stored",
              value: formatBytes(overviewQuery.data.used_bytes),
            },
            {
              label: "Reserved",
              value: formatBytes(overviewQuery.data.reserved_bytes),
            },
            {
              label: "Objects",
              value: formatCount(overviewQuery.data.object_count),
            },
          ].map((metric) => (
            <div className="metric-card" key={metric.label}>
              <span className="metric-top">{metric.label}</span>
              <strong className="metric-value">{metric.value}</strong>
              <span className="metric-footnote">Workspace metadata</span>
            </div>
          ))}
        </div>
      )}
      <Section
        title="Connections"
        description="Configured destinations and their most recent bucket access checks."
      >
        {connectionsQuery.isPending ? (
          <LoadingState label="Loading storage connections" />
        ) : connectionsQuery.isError ? (
          <ErrorState
            error={connectionsQuery.error}
            onRetry={() => void connectionsQuery.refetch()}
          />
        ) : connectionsQuery.data.length === 0 ? (
          <EmptyState
            title="No storage connections"
            description="Add an existing MinIO, AWS S3 or R2 bucket to verify workspace access."
            action={
              permissions.has("storage.connections.manage") ? (
                <button
                  className="button button-primary"
                  onClick={() => setDrawerOpen(true)}
                  type="button"
                >
                  Add connection
                </button>
              ) : undefined
            }
          />
        ) : (
          <DataTable
            columns={columns}
            data={connectionsQuery.data}
            searchPlaceholder="Search connections"
          />
        )}
      </Section>
      <Section
        title="Objects"
        description="Objects registered in this workspace."
      >
        {objectsQuery.isPending ? (
          <LoadingState label="Loading storage objects" />
        ) : objectsQuery.isError ? (
          <ErrorState
            error={objectsQuery.error}
            onRetry={() => void objectsQuery.refetch()}
          />
        ) : objectsQuery.data.data.length === 0 && objectPage === 1 ? (
          <EmptyState
            title="No stored objects"
            description="Uploaded and published objects will appear here after they are committed."
          />
        ) : (
          <DataTable
            columns={objectColumns}
            data={objectsQuery.data.data}
            searchPlaceholder="Search this page"
            serverPagination={{
              page: objectPage,
              pageSize: objectsQuery.data.pagination.page_size,
              totalPages: objectsQuery.data.pagination.total_pages,
              totalItems: objectsQuery.data.pagination.total_items,
              onPageChange: setObjectPage,
            }}
          />
        )}
      </Section>
      <Drawer
        description="Upload a file up to 5 MB to Bronze, documents, or artifacts using a writable storage connection."
        onOpenChange={(open) => {
          if (!open && uploadMutation.isPending) {
            uploadAbortController.current?.abort();
          }
          setUploadDrawerOpen(open);
        }}
        open={uploadDrawerOpen}
        title="Upload a file"
      >
        {connectionsQuery.isPending ? (
          <LoadingState label="Loading writable storage connections" />
        ) : connectionsQuery.isError ? (
          <ErrorState
            error={connectionsQuery.error}
            onRetry={() => void connectionsQuery.refetch()}
          />
        ) : writableConnections.length === 0 ? (
          <EmptyState
            title="No writable storage connections"
            description="Add a configured storage connection with write access before uploading."
            action={
              <button
                className="button button-primary"
                onClick={() => {
                  setUploadDrawerOpen(false);
                  setDrawerOpen(true);
                }}
                type="button"
              >
                <Plus aria-hidden="true" size={16} /> Add connection
              </button>
            }
          />
        ) : (
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!uploadFile || !uploadConnectionId) return;
              uploadMutation.mutate({
                file: uploadFile,
                connectionId: uploadConnectionId,
                layer: uploadLayer,
              });
            }}
          >
            <label className="form-field">
              <span>Storage connection</span>
              <select
                required
                value={uploadConnectionId}
                onChange={(event) => setUploadConnectionId(event.target.value)}
              >
                <option value="">Choose a connection</option>
                {writableConnections.map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {connection.name} · {connection.bucket}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Storage layer</span>
              <select
                value={uploadLayer}
                onChange={(event) =>
                  setUploadLayer(event.target.value as typeof uploadLayer)
                }
              >
                <option value="documents">Documents</option>
                <option value="bronze">Bronze</option>
                <option value="artifacts">Artifacts</option>
              </select>
            </label>
            <label className="form-field">
              <span>File</span>
              <input
                key={uploadInputKey}
                type="file"
                required
                onChange={(event) =>
                  setUploadFile(event.target.files?.[0] ?? null)
                }
              />
            </label>
            {uploadFile && uploadFile.size > MAX_DIRECT_UPLOAD_BYTES && (
              <small role="alert">Choose a file no larger than 5 MB.</small>
            )}
            <button
              className="button button-primary"
              type="submit"
              disabled={
                uploadMutation.isPending ||
                !uploadFile ||
                !uploadConnectionId ||
                uploadFile.size > MAX_DIRECT_UPLOAD_BYTES
              }
            >
              <UploadCloud aria-hidden="true" size={16} />
              {uploadMutation.isPending ? "Uploading…" : "Upload file"}
            </button>
            {uploadMutation.isPending && (
              <button
                className="button button-secondary"
                type="button"
                onClick={() => uploadAbortController.current?.abort()}
              >
                Cancel upload
              </button>
            )}
          </form>
        )}
      </Drawer>
      <Drawer
        description="Reference an existing bucket and workspace credential. The bucket is checked only when you run Test connection."
        onOpenChange={setDrawerOpen}
        open={drawerOpen}
        title="Add storage connection"
      >
        {credentialsQuery.isError ? (
          <ErrorState
            error={credentialsQuery.error}
            onRetry={() => void credentialsQuery.refetch()}
          />
        ) : (
          <ConnectionFields
            credentials={credentialsQuery.data ?? []}
            initialProvider={initialProvider}
            pending={createMutation.isPending}
            onCancel={() => setDrawerOpen(false)}
            onSubmit={(values) => createMutation.mutate(values)}
          />
        )}
      </Drawer>
      <Drawer
        description="Save a scoped S3-compatible access key in this workspace. Use a short-lived identity where your provider supports it."
        onOpenChange={setCredentialDrawerOpen}
        open={credentialDrawerOpen}
        title="Add storage credential"
      >
        {credentialDrawerOpen && (
          <CredentialFields
            pending={credentialMutation.isPending}
            onCancel={() => setCredentialDrawerOpen(false)}
            onSubmit={(values) => credentialMutation.mutate(values)}
          />
        )}
      </Drawer>
      <Drawer
        description="A hold prevents deletion through Core. It does not configure immutable retention at the storage provider."
        onOpenChange={(open) => {
          if (!open) setHoldObject(null);
        }}
        open={Boolean(holdObject)}
        title="Object holds"
      >
        {holdObject && (
          <div className="form-stack">
            <p className="mono">{holdObject.object_key}</p>
            {holdsQuery.isPending ? (
              <LoadingState label="Loading object holds" />
            ) : holdsQuery.isError ? (
              <ErrorState
                error={holdsQuery.error}
                onRetry={() => void holdsQuery.refetch()}
              />
            ) : (
              <>
                <div>
                  <strong>Hold history</strong>
                  {holdsQuery.data.length === 0 ? (
                    <p>No holds have been recorded for this object.</p>
                  ) : (
                    <ul>
                      {holdsQuery.data.map((hold) => (
                        <li key={hold.id}>
                          <StatusBadge status={hold.status} /> {hold.reason} ·{" "}
                          {formatDate(hold.created_at)}
                          {hold.status === "active" && (
                            <button
                              className="button button-secondary button-small"
                              disabled={
                                releaseHoldMutation.isPending ||
                                releaseReason.trim().length < 10
                              }
                              onClick={() =>
                                releaseHoldMutation.mutate({
                                  holdId: hold.id,
                                  reason: releaseReason.trim(),
                                })
                              }
                              type="button"
                            >
                              Release this hold
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {holdsQuery.data.some((hold) => hold.status === "active") && (
                  <label className="form-field">
                    <span>Reason for release</span>
                    <textarea
                      maxLength={2000}
                      minLength={10}
                      value={releaseReason}
                      onChange={(event) => setReleaseReason(event.target.value)}
                    />
                  </label>
                )}
              </>
            )}
            <form
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (holdReason.trim().length < 10) return;
                placeHoldMutation.mutate({
                  objectId: holdObject.id,
                  reason: holdReason.trim(),
                });
              }}
            >
              <label className="form-field">
                <span>Reason for new hold</span>
                <textarea
                  maxLength={2000}
                  minLength={10}
                  required
                  value={holdReason}
                  onChange={(event) => setHoldReason(event.target.value)}
                />
              </label>
              <button
                className="button button-primary"
                disabled={
                  placeHoldMutation.isPending || holdReason.trim().length < 10
                }
                type="submit"
              >
                {placeHoldMutation.isPending ? "Placing hold…" : "Place hold"}
              </button>
            </form>
          </div>
        )}
      </Drawer>
    </Page>
  );
}
