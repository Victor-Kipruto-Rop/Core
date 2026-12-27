"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowUpRight, LibraryBig, Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type KnowledgeBaseCreate } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import "../datasets/dataset-inventory.css";
import "./knowledge-registry.css";

export function KnowledgeBasesPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() => {
            if (workspaceQuery.isError) void workspaceQuery.refetch();
            if (accessQuery.isError) void accessQuery.refetch();
          }}
        />
      </Page>
    );
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Checking knowledge base access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <KnowledgeRegistry
      key={workspace.id}
      workspace={workspace}
      canCreate={permissions.has("datasets.create")}
    />
  );
}

function KnowledgeRegistry({
  workspace,
  canCreate,
}: {
  workspace: NonNullable<ReturnType<typeof useWorkspaceScope>["workspace"]>;
  canCreate: boolean;
}) {
  const base = `/w/${encodeURIComponent(workspace.slug)}`;
  const opener = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<KnowledgeBaseCreate>({
    name: "",
    description: "",
    provider: "ollama",
    model: "nomic-embed-text",
    dimension: 768,
    external_embedding_authorized: false,
    cost_per_million_tokens_micros: 0,
    chunk_size: 800,
    chunk_overlap: 100,
    chunking_strategy: "fixed",
    semantic_similarity_threshold: 0.72,
  });
  const query = useQuery({
    queryKey: ["knowledge-bases", workspace.id, offset],
    queryFn: ({ signal }) => api.knowledgeBases(workspace.id, signal, offset),
  });
  const create = useMutation({
    mutationFn: () =>
      api.createKnowledgeBase(workspace.id, {
        ...form,
        name: form.name.trim(),
        model: form.model.trim(),
      }),
    onSuccess: () => {
      setOpen(false);
      setOffset(0);
      setForm((current) => ({ ...current, name: "", description: "" }));
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-bases", workspace?.id],
      });
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !canCreate ||
      create.isPending ||
      !form.name.trim() ||
      !form.model.trim() ||
      (form.provider === "openai" && !form.external_embedding_authorized)
    )
      return;
    create.mutate();
  }
  const response = query.data;
  return (
    <Page className="knowledge-registry">
      <header className="dataset-inventory-hero knowledge-hero">
        <div>
          <p className="dataset-kicker">
            <LibraryBig aria-hidden="true" size={17} /> AI and knowledge
          </p>
          <h1>Knowledge bases</h1>
          <p>
            Organize documents into workspace indexes. Choose an embedding
            provider for each base; creating the index does not generate
            embeddings or require a text model for answers.
          </p>
          <div className="dataset-hero-actions">
            {canCreate && (
              <button
                ref={opener}
                className="button button-primary"
                onClick={() => {
                  create.reset();
                  setOpen(true);
                }}
                type="button"
              >
                <Plus size={16} aria-hidden="true" /> Create knowledge base
              </button>
            )}
            <Link href={`${base}/rag`}>
              Ask your knowledge base{" "}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Workspace knowledge bases</span>
          <strong>
            {query.isSuccess ? query.data.total.toLocaleString() : "—"}
          </strong>
          <small>
            {query.isError
              ? "Count unavailable"
              : "Saved indexes, not embedding health"}
          </small>
        </aside>
      </header>
      <section
        className="dataset-panel"
        aria-labelledby="knowledge-registry-title"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="knowledge-registry-title">Workspace indexes</h2>
            <p>Open a base to inspect its documents, indexing and usage.</p>
          </div>
        </header>
        <div className="dataset-results" aria-busy={query.isFetching}>
          {query.isPending ? (
            <LoadingState label="Loading knowledge bases" />
          ) : query.isError ? (
            <ErrorState
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : response?.items.length ? (
            <>
              <ul className="knowledge-list" aria-label="Knowledge bases">
                {response.items.map((item) => (
                  <li key={item.id}>
                    <div className="knowledge-name">
                      <span aria-hidden="true">
                        <LibraryBig size={18} />
                      </span>
                      <div>
                        <Link
                          className="table-link"
                          href={`${base}/knowledge-bases/${encodeURIComponent(item.id)}`}
                        >
                          {item.name}{" "}
                          <ArrowUpRight size={13} aria-hidden="true" />
                        </Link>
                        {item.description && <p>{item.description}</p>}
                      </div>
                    </div>
                    <dl>
                      <div>
                        <dt>Provider</dt>
                        <dd>
                          {item.provider === "ollama"
                            ? "Local (Ollama)"
                            : item.provider === "openai"
                              ? "OpenAI"
                              : item.provider}
                        </dd>
                      </div>
                      <div>
                        <dt>Embedding model</dt>
                        <dd>{item.model}</dd>
                      </div>
                      <div>
                        <dt>Dimensions</dt>
                        <dd>{item.dimension.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Index status</dt>
                        <dd>
                          <StatusBadge status={item.status} />
                        </dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
              {response.total > response.limit && (
                <nav
                  className="dataset-pager"
                  aria-label="Knowledge base pages"
                >
                  <span>
                    Page {Math.floor(response.offset / response.limit) + 1} of{" "}
                    {Math.ceil(response.total / response.limit)}
                  </span>
                  <div>
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={offset <= 0}
                      onClick={() =>
                        setOffset(Math.max(0, offset - response.limit))
                      }
                    >
                      Previous
                    </button>
                    <button
                      className="button button-secondary button-small"
                      type="button"
                      disabled={offset + response.limit >= response.total}
                      onClick={() => setOffset(offset + response.limit)}
                    >
                      Next
                    </button>
                  </div>
                </nav>
              )}
            </>
          ) : (
            <EmptyState
              title="No knowledge bases"
              description={
                canCreate
                  ? "Create a base to organize documents before indexing."
                  : "No knowledge bases are registered in this workspace."
              }
            />
          )}
        </div>
      </section>
      {canCreate && (
        <Drawer
          open={open}
          onOpenChange={(value) => {
            if (!create.isPending) setOpen(value);
          }}
          onCloseAutoFocus={(event) => {
            if (opener.current?.isConnected) {
              event.preventDefault();
              opener.current.focus();
            }
          }}
          title="Create knowledge base"
          description="The embedding model and dimensions are fixed for this index. Local and external embeddings need their respective provider available before indexing."
        >
          <form onSubmit={submit} className="form-stack">
            <label className="form-field">
              Name
              <input
                required
                maxLength={255}
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
              />
            </label>
            <label className="form-field">
              Description
              <input
                maxLength={2000}
                value={form.description}
                onChange={(event) =>
                  setForm({ ...form, description: event.target.value })
                }
              />
            </label>
            <label className="form-field">
              Provider
              <select
                value={form.provider}
                onChange={(event) => {
                  const provider = event.target
                    .value as KnowledgeBaseCreate["provider"];
                  setForm({
                    ...form,
                    provider,
                    model:
                      provider === "openai"
                        ? "text-embedding-3-small"
                        : "nomic-embed-text",
                    dimension: provider === "openai" ? 1536 : 768,
                    external_embedding_authorized: false,
                    cost_per_million_tokens_micros:
                      provider === "openai" ? 20_000 : 0,
                  });
                }}
              >
                <option value="ollama">Local (Ollama)</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>
            {form.provider === "openai" && (
              <label className="knowledge-consent">
                <input
                  type="checkbox"
                  checked={form.external_embedding_authorized}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      external_embedding_authorized: event.target.checked,
                    })
                  }
                  required
                />{" "}
                I authorize sending document and search text to OpenAI.
              </label>
            )}
            <label className="form-field">
              Configured budget estimate per million input tokens (micro-USD)
              <input
                type="number"
                min={0}
                max={1_000_000_000}
                value={form.cost_per_million_tokens_micros}
                onChange={(event) =>
                  setForm({
                    ...form,
                    cost_per_million_tokens_micros: Number(event.target.value),
                  })
                }
              />
            </label>
            <label className="form-field">
              Embedding model
              <input
                required
                value={form.model}
                onChange={(event) =>
                  setForm({ ...form, model: event.target.value })
                }
              />
            </label>
            <label className="form-field">
              Vector dimension
              <input
                required
                type="number"
                min={1}
                max={8192}
                value={form.dimension}
                onChange={(event) =>
                  setForm({ ...form, dimension: Number(event.target.value) })
                }
              />
            </label>
            <label className="form-field">
              Chunk size
              <input
                required
                type="number"
                min={32}
                max={8000}
                value={form.chunk_size}
                onChange={(event) =>
                  setForm({ ...form, chunk_size: Number(event.target.value) })
                }
              />
            </label>
            <label className="form-field">
              Chunk overlap
              <input
                required
                type="number"
                min={0}
                max={form.chunk_size - 1}
                value={form.chunk_overlap}
                onChange={(event) =>
                  setForm({
                    ...form,
                    chunk_overlap: Number(event.target.value),
                  })
                }
              />
            </label>
            <label className="form-field">
              Chunking strategy
              <select
                value={form.chunking_strategy}
                onChange={(event) =>
                  setForm({
                    ...form,
                    chunking_strategy: event.target
                      .value as KnowledgeBaseCreate["chunking_strategy"],
                  })
                }
              >
                <option value="fixed">Fixed size</option>
                <option value="recursive">Recursive</option>
                <option value="token">Token</option>
                <option value="heading">Heading-aware</option>
                <option value="semantic">
                  Semantic (uses the embedding provider)
                </option>
              </select>
            </label>
            {form.chunking_strategy === "semantic" && (
              <label className="form-field">
                Similarity threshold
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.01}
                  value={form.semantic_similarity_threshold}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      semantic_similarity_threshold: Number(event.target.value),
                    })
                  }
                />
              </label>
            )}
            {create.isError && <ErrorState error={create.error} />}
            <div className="dialog-actions">
              <button
                className="button button-primary"
                disabled={
                  create.isPending ||
                  !form.name.trim() ||
                  !form.model.trim() ||
                  (form.provider === "openai" &&
                    !form.external_embedding_authorized)
                }
                type="submit"
              >
                {create.isPending ? "Creating…" : "Create"}
              </button>
            </div>
          </form>
        </Drawer>
      )}
    </Page>
  );
}
