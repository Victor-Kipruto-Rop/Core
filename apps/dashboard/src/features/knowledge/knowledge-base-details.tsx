"use client";

import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import "./knowledge-base-details.css";
import { useWorkspaceScope } from "../workspaces/hooks";

const detailTabs = [
  { id: "overview", label: "Overview" },
  { id: "embeddings", label: "Embeddings" },
  { id: "chunks", label: "Chunks" },
  { id: "vector-index", label: "Vector index" },
] as const;
type DetailTab = (typeof detailTabs)[number]["id"];

export function KnowledgeBaseDetails({
  workspaceSlug,
  kbId,
  initialTab = "overview",
}: {
  workspaceSlug: string;
  kbId: string;
  initialTab?: DetailTab;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [storageObjectId, setStorageObjectId] = useState("");
  const [uploadConnectionId, setUploadConnectionId] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [externalEmbeddingAllowed, setExternalEmbeddingAllowed] =
    useState(false);
  const [externalLlmAllowed, setExternalLlmAllowed] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [monthlyTokenLimit, setMonthlyTokenLimit] = useState("1000000");
  const [monthlyBudgetDollars, setMonthlyBudgetDollars] = useState("25");
  const [activeTab, setActiveTab] = useState<DetailTab>(initialTab);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [documentGrantDrafts, setDocumentGrantDrafts] = useState<
    Record<string, string[]>
  >({});
  const enabled = Boolean(workspace && permissions.has("datasets.read"));
  const kb = useQuery({
    queryKey: ["knowledge-base", workspace?.id, kbId],
    queryFn: ({ signal }) => api.knowledgeBase(workspace!.id, kbId, signal),
    enabled,
  });
  const externalEmbeddingRequired =
    kb.data?.provider === "openai" && kb.data.external_embedding_authorized;
  const documents = useQuery({
    queryKey: ["knowledge-documents", workspace?.id, kbId],
    queryFn: ({ signal }) =>
      api.knowledgeBaseDocuments(workspace!.id, kbId, signal),
    enabled,
  });
  const visibleDocuments = documents.data?.items ?? [];
  const chunkDocumentId = visibleDocuments.some(
    (document) => document.id === selectedDocumentId,
  )
    ? selectedDocumentId
    : (visibleDocuments[0]?.id ?? "");
  const documentChunks = useQuery({
    queryKey: [
      "knowledge-document-chunks",
      workspace?.id,
      kbId,
      chunkDocumentId,
    ],
    queryFn: ({ signal }) =>
      api.knowledgeBaseDocumentChunks(
        workspace!.id,
        kbId,
        chunkDocumentId,
        signal,
      ),
    enabled: enabled && activeTab === "chunks" && Boolean(chunkDocumentId),
  });
  const indexStats = useQuery({
    queryKey: ["knowledge-index-stats", workspace?.id, kbId],
    queryFn: ({ signal }) =>
      api.knowledgeBaseIndexStats(workspace!.id, kbId, signal),
    enabled: enabled && activeTab === "vector-index",
  });
  const members = useQuery({
    queryKey: ["workspace-members", workspace?.id],
    queryFn: ({ signal }) => api.workspaceMembers(workspace!.id, signal),
    enabled: Boolean(workspace && permissions.has("members.read")),
  });
  const manageableDocuments = (documents.data?.items ?? []).filter(
    (document) => document.can_manage_access && permissions.has("members.read"),
  );
  const documentGrantQueries = useQueries({
    queries: manageableDocuments.map((document) => ({
      queryKey: ["knowledge-document-grants", workspace?.id, kbId, document.id],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.knowledgeBaseDocumentGrants(
          workspace!.id,
          kbId,
          document.id,
          signal,
        ),
      enabled: Boolean(workspace),
    })),
  });
  const documentGrantsById = new Map(
    manageableDocuments.map((document, index) => [
      document.id,
      documentGrantQueries[index],
    ]),
  );
  const storageConnections = useQuery({
    queryKey: ["knowledge-storage-connections", workspace?.id],
    queryFn: ({ signal }) => api.storageConnections(workspace!.id, signal),
    enabled,
  });
  const jobs = useQuery({
    queryKey: ["knowledge-jobs", workspace?.id, kbId],
    queryFn: ({ signal }) => api.knowledgeBaseJobs(workspace!.id, kbId, signal),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (job) => !["completed", "failed", "cancelled"].includes(job.status),
      )
        ? 2000
        : false,
  });
  const usage = useQuery({
    queryKey: ["knowledge-usage", workspace?.id, kbId],
    queryFn: ({ signal }) =>
      api.knowledgeBaseUsage(workspace!.id, kbId, signal),
    enabled,
  });
  const usageData = usage.data;
  useEffect(() => {
    if (!usageData) return;
    setMonthlyTokenLimit(String(usageData.quota.monthly_token_limit));
    setMonthlyBudgetDollars(
      String(usageData.quota.monthly_budget_micros / 1_000_000),
    );
  }, [usageData]);
  const snapshots = useQuery({
    queryKey: ["knowledge-snapshots", workspace?.id, kbId],
    queryFn: ({ signal }) =>
      api.knowledgeBaseSnapshots(workspace!.id, kbId, signal),
    enabled,
  });
  const search = useQuery({
    queryKey: ["knowledge-search", workspace?.id, kbId, submittedQuery],
    queryFn: () => api.searchKnowledgeBase(workspace!.id, kbId, submittedQuery),
    enabled: enabled && Boolean(submittedQuery),
  });
  const index = useMutation({
    mutationFn: () =>
      api.indexKnowledgeBaseObject(workspace!.id, kbId, storageObjectId.trim()),
    onSuccess: () => {
      setStorageObjectId("");
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-jobs", workspace?.id, kbId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-documents", workspace?.id, kbId],
      });
    },
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!uploadFile) throw new Error("Choose a document to upload.");
      if (uploadFile.size > 5 * 1024 * 1024)
        throw new Error("Documents must be 5 MiB or smaller.");
      const allowedTypes = new Set([
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "text/plain",
        "text/markdown",
        "text/html",
        "text/csv",
        "text/tab-separated-values",
        "application/json",
        "application/x-ndjson",
        "application/xml",
        "text/xml",
        "application/rtf",
      ]);
      const extensionTypes: Record<string, string> = {
        ".pdf": "application/pdf",
        ".docx":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".xlsx":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ".pptx":
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ".txt": "text/plain",
        ".md": "text/markdown",
        ".html": "text/html",
        ".csv": "text/csv",
        ".tsv": "text/tab-separated-values",
        ".json": "application/json",
        ".ndjson": "application/x-ndjson",
        ".xml": "application/xml",
        ".rtf": "application/rtf",
      };
      const extension = uploadFile.name.toLowerCase().match(/\.[^.]+$/)?.[0];
      const contentType =
        uploadFile.type || (extension ? extensionTypes[extension] : undefined);
      if (!contentType || !allowedTypes.has(contentType))
        throw new Error("Unsupported document type.");
      if (!uploadConnectionId)
        throw new Error("Choose a writable storage connection.");
      if (externalEmbeddingRequired && !externalEmbeddingAllowed)
        throw new Error("Confirm external embedding authorization first.");
      const bytes = await uploadFile.arrayBuffer();
      let binary = "";
      const byteArray = new Uint8Array(bytes);
      for (let offset = 0; offset < byteArray.length; offset += 0x8000) {
        binary += String.fromCharCode(
          ...byteArray.subarray(offset, offset + 0x8000),
        );
      }
      const stored = await api.uploadStorageObject(workspace!.id, {
        connection_id: uploadConnectionId,
        layer: "documents",
        filename: uploadFile.name,
        content_type: contentType,
        content_base64: btoa(binary),
        idempotency_key: crypto.randomUUID(),
        external_embedding_allowed: externalEmbeddingAllowed,
        external_llm_allowed: externalLlmAllowed,
      });
      return api.indexKnowledgeBaseObject(workspace!.id, kbId, stored.id);
    },
    onSuccess: () => {
      setUploadFile(null);
      setExternalEmbeddingAllowed(false);
      setExternalLlmAllowed(false);
      setUploadError(null);
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-jobs", workspace?.id, kbId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-documents", workspace?.id, kbId],
      });
    },
    onError: (error) => {
      setUploadError(
        error instanceof Error ? error.message : "Document upload failed.",
      );
    },
  });
  const createSnapshot = useMutation({
    mutationFn: () => api.createKnowledgeBaseSnapshot(workspace!.id, kbId),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["knowledge-snapshots", workspace?.id, kbId],
      }),
  });
  const restoreSnapshot = useMutation({
    mutationFn: (snapshotId: string) =>
      api.restoreKnowledgeBaseSnapshot(workspace!.id, kbId, snapshotId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-snapshots", workspace?.id, kbId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-documents", workspace?.id, kbId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-jobs", workspace?.id, kbId],
      });
    },
  });
  const updateQuota = useMutation({
    mutationFn: () =>
      api.updateKnowledgeBaseQuota(workspace!.id, kbId, {
        monthly_token_limit: Number(monthlyTokenLimit),
        monthly_budget_micros: Math.round(
          Number(monthlyBudgetDollars) * 1_000_000,
        ),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["knowledge-usage", workspace?.id, kbId],
      }),
  });
  const updateDocumentGrants = useMutation({
    mutationFn: ({
      documentId,
      userIds,
    }: {
      documentId: string;
      userIds: string[];
    }) =>
      api.updateKnowledgeBaseDocumentGrants(
        workspace!.id,
        kbId,
        documentId,
        userIds,
      ),
    onSuccess: async (result, variables) => {
      setDocumentGrantDrafts((drafts) => ({
        ...drafts,
        [variables.documentId]: result.user_ids,
      }));
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: [
            "knowledge-document-grants",
            workspace?.id,
            kbId,
            variables.documentId,
          ],
        }),
        queryClient.invalidateQueries({
          queryKey: ["knowledge-documents", workspace?.id, kbId],
        }),
      ]);
    },
  });
  function submitIndex(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    index.mutate();
  }
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittedQuery(searchText.trim());
  }
  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % detailTabs.length;
    if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + detailTabs.length) % detailTabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = detailTabs.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = detailTabs[nextIndex];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  }
  if (!workspace)
    return (
      <Page>
        <LoadingState label="Loading workspace" />
      </Page>
    );
  if (!permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return (
    <Page>
      {kb.isPending ? (
        <LoadingState label="Loading knowledge base" />
      ) : kb.isError ? (
        <ErrorState error={kb.error} onRetry={() => void kb.refetch()} />
      ) : (
        <>
          <PageHeader
            title={kb.data.name}
            description={`${kb.data.provider} · ${kb.data.model} · ${kb.data.dimension} dimensions`}
            actions={
              <Link
                className="button button-secondary"
                href={`/w/${encodeURIComponent(workspaceSlug)}/rag`}
              >
                Ask your knowledge base
              </Link>
            }
            breadcrumbs={[
              {
                label: "Knowledge bases",
                href: `/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`,
              },
              { label: kb.data.name },
            ]}
          />
          <div
            aria-label="Knowledge base details"
            className="knowledge-detail-tabs"
            role="tablist"
          >
            {detailTabs.map((tab, index) => (
              <button
                key={tab.id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                aria-controls={`knowledge-base-panel-${tab.id}`}
                aria-selected={activeTab === tab.id}
                className={
                  activeTab === tab.id
                    ? "button button-primary"
                    : "button button-secondary"
                }
                id={`knowledge-base-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                role="tab"
                tabIndex={activeTab === tab.id ? 0 : -1}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div
            id="knowledge-base-panel-overview"
            aria-labelledby="knowledge-base-tab-overview"
            role="tabpanel"
            tabIndex={0}
            hidden={activeTab !== "overview"}
          >
            <Section title="Overview">
              <p>{kb.data.description || "No description"}</p>
              <StatusBadge status={kb.data.status} />
            </Section>
            <Section
              title="Documents"
              description="Index an existing workspace storage object by its ID. Original files remain in storage."
            >
              {permissions.has("datasets.create") && (
                <>
                  <form
                    className="form-stack"
                    onSubmit={(event) => {
                      event.preventDefault();
                      upload.mutate();
                    }}
                  >
                    <label>
                      Upload a document
                      <input
                        type="file"
                        accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.html,.csv,.tsv,.json,.ndjson,.xml,.rtf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/markdown,text/html,text/csv,text/tab-separated-values,application/json,application/x-ndjson,application/xml,text/xml,application/rtf"
                        onChange={(event) =>
                          setUploadFile(event.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                    <label>
                      Storage connection
                      <select
                        value={uploadConnectionId}
                        onChange={(event) =>
                          setUploadConnectionId(event.target.value)
                        }
                      >
                        <option value="">Choose a writable connection</option>
                        {storageConnections.data
                          ?.filter(
                            (connection) =>
                              connection.status === "configured" &&
                              connection.write_enabled,
                          )
                          .map((connection) => (
                            <option key={connection.id} value={connection.id}>
                              {connection.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    {kb.data.provider === "openai" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={externalEmbeddingAllowed}
                          onChange={(event) =>
                            setExternalEmbeddingAllowed(event.target.checked)
                          }
                          required
                        />{" "}
                        Allow this document&apos;s contents to be sent to OpenAI
                        for embedding.
                      </label>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={externalLlmAllowed}
                        onChange={(event) =>
                          setExternalLlmAllowed(event.target.checked)
                        }
                      />{" "}
                      Allow this document&apos;s contents to be sent to the
                      configured external language model for answer generation.
                    </label>
                    <button
                      className="button button-primary"
                      type="submit"
                      disabled={upload.isPending}
                    >
                      {upload.isPending
                        ? "Uploading and queuing…"
                        : "Upload and index"}
                    </button>
                    {uploadError && <p role="alert">{uploadError}</p>}
                  </form>
                  <form onSubmit={submitIndex} className="form-stack">
                    <label>
                      Or index an existing storage object ID
                      <input
                        required
                        value={storageObjectId}
                        onChange={(event) =>
                          setStorageObjectId(event.target.value)
                        }
                      />
                    </label>
                    <button
                      className="button button-secondary"
                      type="submit"
                      disabled={index.isPending}
                    >
                      {index.isPending ? "Queuing…" : "Index document"}
                    </button>
                    {index.isError && <ErrorState error={index.error} />}
                  </form>
                </>
              )}
              {documents.isPending ? (
                <LoadingState label="Loading documents" />
              ) : documents.isError ? (
                <ErrorState
                  error={documents.error}
                  onRetry={() => void documents.refetch()}
                />
              ) : documents.data.items.length === 0 ? (
                <EmptyState
                  title="No indexed documents"
                  description="Choose a stored workspace document to index."
                />
              ) : (
                <ul>
                  {documents.data.items.map((document) => {
                    const grantsQuery = documentGrantsById.get(document.id);
                    const availableMembers = (members.data ?? []).filter(
                      (member) =>
                        member.status === "active" &&
                        member.suspended_at === null,
                    );
                    const currentUserIds = grantsQuery?.data?.user_ids ?? [];
                    const selectedUserIds =
                      documentGrantDrafts[document.id] ?? currentUserIds;
                    const hasGrantChanges =
                      selectedUserIds.length !== currentUserIds.length ||
                      selectedUserIds.some(
                        (userId) => !currentUserIds.includes(userId),
                      );
                    return (
                      <li key={document.id}>
                        <span>{document.storage_object_id}</span> ·{" "}
                        <StatusBadge status={document.status} /> ·{" "}
                        {document.chunk_count} chunks
                        {document.can_manage_access && (
                          <div className="form-stack">
                            {permissions.has("members.read") ? (
                              members.isError ? (
                                <ErrorState
                                  error={members.error}
                                  onRetry={() => void members.refetch()}
                                />
                              ) : grantsQuery?.isPending ||
                                members.isPending ? (
                                <LoadingState label="Loading document access" />
                              ) : grantsQuery?.isError ? (
                                <ErrorState
                                  error={grantsQuery.error}
                                  onRetry={() => void grantsQuery.refetch()}
                                />
                              ) : (
                                <>
                                  <label>
                                    Users with access to this document
                                    <select
                                      multiple
                                      size={Math.max(
                                        2,
                                        Math.min(availableMembers.length, 6),
                                      )}
                                      value={selectedUserIds}
                                      onChange={(event) => {
                                        const userIds = Array.from(
                                          event.currentTarget.selectedOptions,
                                          (option) => option.value,
                                        );
                                        setDocumentGrantDrafts((drafts) => ({
                                          ...drafts,
                                          [document.id]: userIds,
                                        }));
                                      }}
                                    >
                                      {availableMembers.map((member) => (
                                        <option
                                          key={member.user_id}
                                          value={member.user_id}
                                        >
                                          {member.display_name} ({member.email})
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                  {document.owner_user_id === null && (
                                    <small>
                                      This legacy document has no owner; only
                                      workspace access managers can change its
                                      grants.
                                    </small>
                                  )}
                                  <button
                                    className="button button-secondary"
                                    type="button"
                                    disabled={
                                      updateDocumentGrants.isPending ||
                                      !hasGrantChanges
                                    }
                                    onClick={() =>
                                      updateDocumentGrants.mutate({
                                        documentId: document.id,
                                        userIds: selectedUserIds,
                                      })
                                    }
                                  >
                                    {updateDocumentGrants.isPending
                                      ? "Saving access…"
                                      : "Save document access"}
                                  </button>
                                  {updateDocumentGrants.isError && (
                                    <ErrorState
                                      error={updateDocumentGrants.error}
                                    />
                                  )}
                                </>
                              )
                            ) : (
                              <small>
                                Workspace member-list permission is required to
                                manage document grants.
                              </small>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
            <Section
              title="Indexing jobs"
              description="Counts come from persisted worker updates."
            >
              {jobs.isPending ? (
                <LoadingState label="Loading jobs" />
              ) : jobs.isError ? (
                <ErrorState
                  error={jobs.error}
                  onRetry={() => void jobs.refetch()}
                />
              ) : jobs.data.items.length === 0 ? (
                <EmptyState
                  title="No indexing jobs"
                  description="Jobs appear after an indexing request."
                />
              ) : (
                <ul>
                  {jobs.data.items.map((job) => (
                    <li key={job.id}>
                      <StatusBadge status={job.status} /> ·{" "}
                      {job.processed_chunks} / {job.total_chunks} chunks
                      {job.error_type ? ` · ${job.error_type}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <div
            id="knowledge-base-panel-embeddings"
            aria-labelledby="knowledge-base-tab-embeddings"
            role="tabpanel"
            tabIndex={0}
            hidden={activeTab !== "embeddings"}
          >
            <Section
              title="Embedding configuration"
              description="This configuration is fixed for the active vector collection."
            >
              <dl>
                <dt>Provider</dt>
                <dd>{kb.data.provider}</dd>
                <dt>Model</dt>
                <dd>{kb.data.model}</dd>
                <dt>Vector dimension</dt>
                <dd>{kb.data.dimension}</dd>
                <dt>Chunking strategy</dt>
                <dd>{kb.data.chunking_strategy}</dd>
                <dt>External embedding authorization</dt>
                <dd>
                  {kb.data.external_embedding_authorized
                    ? "Authorized"
                    : "Not authorized"}
                </dd>
              </dl>
            </Section>
            <Section
              title="Embedding usage and quotas"
              description="Usage is a conservative token and spend estimate; cached provider calls may be counted."
            >
              {usage.isPending ? (
                <LoadingState label="Loading embedding usage" />
              ) : usage.isError ? (
                <ErrorState
                  error={usage.error}
                  onRetry={() => void usage.refetch()}
                />
              ) : (
                <>
                  <p>
                    {usage.data.month_to_date.estimated_input_tokens.toLocaleString()}{" "}
                    / {usage.data.quota.monthly_token_limit.toLocaleString()}{" "}
                    input tokens this month · $
                    {(
                      usage.data.month_to_date.estimated_cost_micros / 1_000_000
                    ).toFixed(4)}{" "}
                    / $
                    {(
                      usage.data.quota.monthly_budget_micros / 1_000_000
                    ).toFixed(2)}
                  </p>
                  {permissions.has("members.update") && (
                    <form
                      className="form-stack"
                      onSubmit={(event) => {
                        event.preventDefault();
                        updateQuota.mutate();
                      }}
                    >
                      <label>
                        Workspace monthly token limit
                        <input
                          type="number"
                          min={1}
                          value={monthlyTokenLimit}
                          onChange={(event) =>
                            setMonthlyTokenLimit(event.target.value)
                          }
                        />
                      </label>
                      <label>
                        Workspace monthly embedding budget (USD)
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          value={monthlyBudgetDollars}
                          onChange={(event) =>
                            setMonthlyBudgetDollars(event.target.value)
                          }
                        />
                      </label>
                      <button
                        className="button button-secondary"
                        type="submit"
                        disabled={updateQuota.isPending}
                      >
                        {updateQuota.isPending ? "Saving…" : "Update quota"}
                      </button>
                      {updateQuota.isError && (
                        <ErrorState error={updateQuota.error} />
                      )}
                    </form>
                  )}
                </>
              )}
            </Section>
          </div>
          <div
            id="knowledge-base-panel-chunks"
            aria-labelledby="knowledge-base-tab-chunks"
            role="tabpanel"
            tabIndex={0}
            hidden={activeTab !== "chunks"}
          >
            <Section
              title="Indexed chunks"
              description="Inspect the current indexed version and source offsets for a document you can access."
            >
              {documents.isPending ? (
                <LoadingState label="Loading documents" />
              ) : documents.isError ? (
                <ErrorState
                  error={documents.error}
                  onRetry={() => void documents.refetch()}
                />
              ) : visibleDocuments.length === 0 ? (
                <EmptyState
                  title="No accessible documents"
                  description="Index a document or request access to inspect its chunks."
                />
              ) : (
                <>
                  <label>
                    Document
                    <select
                      value={chunkDocumentId}
                      onChange={(event) =>
                        setSelectedDocumentId(event.target.value)
                      }
                    >
                      {visibleDocuments.map((document) => (
                        <option key={document.id} value={document.id}>
                          {document.storage_object_id} · {document.chunk_count}{" "}
                          chunks
                        </option>
                      ))}
                    </select>
                  </label>
                  {documentChunks.isPending ? (
                    <LoadingState label="Loading chunks" />
                  ) : documentChunks.isError ? (
                    <ErrorState
                      error={documentChunks.error}
                      onRetry={() => void documentChunks.refetch()}
                    />
                  ) : documentChunks.data.items.length === 0 ? (
                    <EmptyState
                      title="No chunks in the current version"
                      description="Chunks appear after indexing completes."
                    />
                  ) : (
                    <ol>
                      {documentChunks.data.items.map((chunk) => (
                        <li key={chunk.id}>
                          <strong>
                            Chunk {chunk.ordinal + 1} · source{" "}
                            {chunk.source_start}–{chunk.source_end}
                          </strong>
                          <p>{chunk.text}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}
            </Section>
          </div>
          <div
            id="knowledge-base-panel-vector-index"
            aria-labelledby="knowledge-base-tab-vector-index"
            role="tabpanel"
            tabIndex={0}
            hidden={activeTab !== "vector-index"}
          >
            <Section
              title="Vector index"
              description="Live point counts respect the document access granted to your account."
            >
              {indexStats.isPending ? (
                <LoadingState label="Loading vector index details" />
              ) : indexStats.isError ? (
                <ErrorState
                  error={indexStats.error}
                  onRetry={() => void indexStats.refetch()}
                />
              ) : (
                <dl>
                  <dt>Provider</dt>
                  <dd>{indexStats.data.provider}</dd>
                  <dt>Model</dt>
                  <dd>{indexStats.data.model}</dd>
                  <dt>Dimensions</dt>
                  <dd>{indexStats.data.dimension}</dd>
                  <dt>Accessible vector points</dt>
                  <dd>{indexStats.data.point_count.toLocaleString()}</dd>
                </dl>
              )}
            </Section>
            <Section
              title="Vector index snapshots"
              description="Snapshots are stored by Qdrant on its persistent volume. Keep an off-site copy for disaster recovery."
            >
              {permissions.has("datasets.update") && (
                <button
                  className="button button-secondary"
                  type="button"
                  onClick={() => createSnapshot.mutate()}
                  disabled={createSnapshot.isPending}
                >
                  {createSnapshot.isPending ? "Creating…" : "Create snapshot"}
                </button>
              )}
              {createSnapshot.isError && (
                <ErrorState error={createSnapshot.error} />
              )}
              {snapshots.isPending ? (
                <LoadingState label="Loading snapshots" />
              ) : snapshots.isError ? (
                <ErrorState
                  error={snapshots.error}
                  onRetry={() => void snapshots.refetch()}
                />
              ) : snapshots.data.items.length === 0 ? (
                <EmptyState
                  title="No snapshots"
                  description="Create a snapshot before a risky index operation."
                />
              ) : (
                <ul>
                  {snapshots.data.items.map((snapshot) => (
                    <li key={snapshot.id}>
                      {snapshot.snapshot_name} · {snapshot.point_count} points ·{" "}
                      {snapshot.checksum ? "checksum verified" : "no checksum"}
                      {permissions.has("datasets.update") && (
                        <button
                          className="button button-secondary"
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                "Restore will overwrite this vector collection. Continue?",
                              )
                            ) {
                              restoreSnapshot.mutate(snapshot.id);
                            }
                          }}
                          disabled={restoreSnapshot.isPending}
                        >
                          Restore
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {restoreSnapshot.isError && (
                <ErrorState error={restoreSnapshot.error} />
              )}
            </Section>
            <Section
              title="Search testing"
              description="Results include similarity scores and source storage object IDs."
            >
              <form onSubmit={submitSearch} className="form-stack">
                <label>
                  Search query
                  <input
                    required
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                  />
                </label>
                <button className="button button-secondary" type="submit">
                  Search
                </button>
              </form>
              {submittedQuery &&
                (search.isPending ? (
                  <LoadingState label="Searching vectors" />
                ) : search.isError ? (
                  <ErrorState
                    error={search.error}
                    onRetry={() => void search.refetch()}
                  />
                ) : search.data.items.length === 0 ? (
                  <EmptyState
                    title="No matches"
                    description="Try another query or index a document."
                  />
                ) : (
                  <ol>
                    {search.data.items.map((hit) => (
                      <li key={hit.id}>
                        <strong>Score {hit.score.toFixed(3)}</strong>
                        <p>{hit.payload.text}</p>
                        <small>
                          Source object: {hit.payload.storage_object_id}
                        </small>
                      </li>
                    ))}
                  </ol>
                ))}
            </Section>
          </div>
          <Link
            className="text-button"
            href={`/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`}
          >
            Back to knowledge bases
          </Link>
        </>
      )}
    </Page>
  );
}
