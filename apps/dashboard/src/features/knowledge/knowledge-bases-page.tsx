"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Drawer } from "@/components/ui/dialog";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api, type KnowledgeBaseCreate } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";

export function KnowledgeBasesPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<KnowledgeBaseCreate>({
    name: "",
    description: "",
    provider: "openai",
    model: "text-embedding-3-small",
    dimension: 1536,
    external_embedding_authorized: false,
    cost_per_million_tokens_micros: 20_000,
    chunk_size: 800,
    chunk_overlap: 100,
    chunking_strategy: "fixed",
    semantic_similarity_threshold: 0.72,
  });
  const query = useQuery({
    queryKey: ["knowledge-bases", workspace?.id],
    queryFn: ({ signal }) => api.knowledgeBases(workspace!.id, signal),
    enabled: Boolean(workspace && permissions.has("datasets.read")),
  });
  const create = useMutation({
    mutationFn: () => api.createKnowledgeBase(workspace!.id, form),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({
        queryKey: ["knowledge-bases", workspace?.id],
      });
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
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
      <PageHeader
        title="Knowledge bases"
        description="Index workspace documents and test vector search."
        actions={
          <>
            <Link
              className="button button-secondary"
              href={`/w/${encodeURIComponent(workspaceSlug)}/rag`}
            >
              Ask your knowledge base
            </Link>
            {permissions.has("datasets.create") && (
              <button
                className="button button-primary"
                onClick={() => setOpen(true)}
                type="button"
              >
                Create knowledge base
              </button>
            )}
          </>
        }
      />
      {query.isPending ? (
        <LoadingState label="Loading knowledge bases" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState
          title="No knowledge bases"
          description="Create one to index stored documents."
        />
      ) : (
        <div className="page-section">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Provider</th>
                  <th>Model</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link
                        className="table-link"
                        href={`/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases/${item.id}`}
                      >
                        {item.name}
                      </Link>
                    </td>
                    <td>{item.provider}</td>
                    <td>{item.model}</td>
                    <td>
                      <StatusBadge status={item.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Drawer
        open={open}
        onOpenChange={setOpen}
        title="Create knowledge base"
        description="The model and dimension are fixed for this index."
      >
        <form onSubmit={submit} className="form-stack">
          <label>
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
          <label>
            Description
            <input
              maxLength={2000}
              value={form.description}
              onChange={(event) =>
                setForm({ ...form, description: event.target.value })
              }
            />
          </label>
          <label>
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
            <label>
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
          <label>
            Estimated price per million input tokens (micro-USD)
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
          <label>
            Embedding model
            <input
              required
              value={form.model}
              onChange={(event) =>
                setForm({ ...form, model: event.target.value })
              }
            />
          </label>
          <label>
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
          <label>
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
          <label>
            Chunk overlap
            <input
              required
              type="number"
              min={0}
              max={form.chunk_size - 1}
              value={form.chunk_overlap}
              onChange={(event) =>
                setForm({ ...form, chunk_overlap: Number(event.target.value) })
              }
            />
          </label>
          <label>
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
            <label>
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
              disabled={create.isPending}
              type="submit"
            >
              {create.isPending ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </Drawer>
    </Page>
  );
}
