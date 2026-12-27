"use client";

import { useQuery } from "@tanstack/react-query";
import { LibraryBig, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AccessDenied,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { api, type KnowledgeBase } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import "../datasets/dataset-inventory.css";
import "./knowledge-workspace-picker.css";

type Data = { id: string; base: string; selected: KnowledgeBase | null };
type Props = {
  workspaceSlug: string;
  title: string;
  description: string;
  scopeNote: string;
  detailTab?: "overview" | "embeddings" | "vector-index";
  render: (scope: Data) => React.ReactNode;
};

export function KnowledgeWorkspacePicker({ workspaceSlug, ...props }: Props) {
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
        <LoadingState label="Checking knowledge workspace access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <Picker
      key={workspace.id}
      id={workspace.id}
      base={`/w/${encodeURIComponent(workspace.slug)}`}
      {...props}
    />
  );
}

function Picker({
  id,
  base,
  title,
  description,
  scopeNote,
  detailTab = "overview",
  render,
}: Omit<Props, "workspaceSlug"> & { id: string; base: string }) {
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<KnowledgeBase | null>(null);
  const query = useQuery({
    queryKey: ["knowledge-bases", id, offset],
    queryFn: ({ signal }) => api.knowledgeBases(id, signal, offset),
  });
  const found = query.data?.items ?? [];
  return (
    <Page className="knowledge-workspace-picker">
      <header className="dataset-inventory-hero knowledge-workspace-hero">
        <div>
          <p className="dataset-kicker">
            <LibraryBig size={17} aria-hidden="true" /> AI and knowledge
          </p>
          <h1>{title}</h1>
          <p>{description}</p>
          <div className="dataset-hero-actions">
            <Link href={`${base}/knowledge-bases`}>Open knowledge bases</Link>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Knowledge base</span>
          <strong>{selected?.name ?? "Not selected"}</strong>
          <small>{scopeNote}</small>
        </aside>
      </header>
      <section
        className="dataset-panel"
        aria-labelledby="knowledge-picker-title"
      >
        <header className="dataset-toolbar">
          <div>
            <h2 id="knowledge-picker-title">Choose a knowledge base</h2>
            <p>The list is limited to this workspace.</p>
          </div>
          {selected && (
            <Link
              className="button button-secondary"
              href={`${base}/knowledge-bases/${encodeURIComponent(selected.id)}?tab=${detailTab}`}
            >
              Open selected base <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          )}
        </header>
        <div className="knowledge-picker-control">
          {query.isPending ? (
            <LoadingState label="Loading knowledge bases" />
          ) : query.isError ? (
            <ErrorState
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : !found.length ? (
            <p role="status">No knowledge bases were returned.</p>
          ) : (
            <label className="form-field">
              <span>Knowledge base</span>
              <select
                value={selected?.id ?? ""}
                onChange={(event) => {
                  const id = event.target.value;
                  if (id !== selected?.id)
                    setSelected(found.find((item) => item.id === id) ?? null);
                }}
              >
                <option value="">Choose a knowledge base</option>
                {selected && !found.some((item) => item.id === selected.id) && (
                  <option value={selected.id}>
                    {selected.name} (selected)
                  </option>
                )}
                {found.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {query.data && query.data.total > query.data.limit && (
          <nav className="dataset-pager" aria-label="Knowledge base choices">
            <span>
              Page {Math.floor(query.data.offset / query.data.limit) + 1} of{" "}
              {Math.ceil(query.data.total / query.data.limit)}
            </span>
            <div>
              <button
                className="button button-secondary button-small"
                type="button"
                disabled={!offset}
                onClick={() =>
                  setOffset(Math.max(0, offset - (query.data?.limit ?? 25)))
                }
              >
                Previous
              </button>
              <button
                className="button button-secondary button-small"
                type="button"
                disabled={offset + query.data.limit >= query.data.total}
                onClick={() => setOffset(offset + (query.data?.limit ?? 25))}
              >
                Next
              </button>
            </div>
          </nav>
        )}
      </section>
      {render({ id, base, selected })}
    </Page>
  );
}
