"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, MessageSquareText, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { api, type RAGRun } from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import "../datasets/dataset-inventory.css";
import "./conversations-page.css";

const clock = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
function dateLabel(date: string) {
  const time = Date.parse(date);
  return Number.isFinite(time)
    ? `${clock.format(time)} UTC`
    : "Time unavailable";
}

export function ConversationsPage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, permissions, workspaceQuery, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isError || accessQuery.isError) {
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
  }
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending)) {
    return (
      <Page>
        <LoadingState label="Checking conversation access" />
      </Page>
    );
  }
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <ConversationHistory
      key={workspace.id}
      workspaceId={workspace.id}
      slug={workspace.slug}
    />
  );
}

function ConversationHistory({
  workspaceId,
  slug,
}: {
  workspaceId: string;
  slug: string;
}) {
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const workspaceUrl = `/w/${encodeURIComponent(slug)}`;
  const history = useQuery({
    queryKey: ["rag-conversations", workspaceId],
    queryFn: ({ signal }) => api.ragConversations(workspaceId, signal),
    staleTime: 0,
  });
  const items = history.isSuccess ? history.data.items : [];
  const visible = items.filter((item) =>
    item.title.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const active = visible.find((item) => item.id === selected) ?? null;
  const detail = useQuery({
    queryKey: ["rag-conversation-private-history", workspaceId, active?.id],
    queryFn: ({ signal }) =>
      api.ragConversation(workspaceId, active!.id, signal),
    enabled: Boolean(active),
    staleTime: 0,
    gcTime: 0,
  });
  return (
    <Page className="conversation-history">
      <header className="dataset-inventory-hero">
        <div>
          <p className="dataset-kicker">
            <MessageSquareText size={17} aria-hidden="true" /> AI and knowledge
          </p>
          <h1>Conversations</h1>
          <p>
            Review your saved questions and sources. Browsing your history does
            not run a model.
          </p>
          <div className="dataset-hero-actions">
            <Link href={`${workspaceUrl}/ai-playground`}>
              Open AI playground <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Visible history</span>
          <strong>{history.isSuccess ? items.length : "Unavailable"}</strong>
          <small>Up to 100 of your latest conversations</small>
        </aside>
      </header>
      <div className="conversation-history-layout">
        <section
          className="dataset-panel"
          aria-labelledby="conversation-list-title"
        >
          <header className="dataset-toolbar">
            <div>
              <h2 id="conversation-list-title">Saved conversations</h2>
              <p>Only conversations you started appear here.</p>
            </div>
          </header>
          {history.isPending ? (
            <LoadingState label="Loading conversations" />
          ) : history.isError ? (
            <ErrorState
              error={history.error}
              onRetry={() => void history.refetch()}
            />
          ) : (
            <>
              <label className="form-field conversation-filter">
                <span>
                  <Search size={15} aria-hidden="true" /> Filter by title
                </span>
                <input
                  type="search"
                  value={filter}
                  onChange={(event) => {
                    setFilter(event.target.value);
                    setSelected(null);
                  }}
                />
              </label>
              {!visible.length ? (
                <EmptyState
                  title={
                    items.length
                      ? "No matching conversation"
                      : "No saved conversations"
                  }
                  description={
                    items.length
                      ? "Try a different title."
                      : "Start a conversation in the AI playground to save it here."
                  }
                />
              ) : (
                <ul className="conversation-threads">
                  {visible.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="conversation-thread"
                        aria-pressed={active?.id === item.id}
                        onClick={() => setSelected(item.id)}
                      >
                        <strong>{item.title}</strong>
                        <time dateTime={item.updated_at}>
                          {dateLabel(item.updated_at)}
                        </time>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
        <section
          className="dataset-panel"
          aria-labelledby="conversation-detail-title"
        >
          <header className="dataset-toolbar">
            <div>
              <h2 id="conversation-detail-title">
                {active?.title ?? "Transcript"}
              </h2>
              <p>Questions and recorded outcomes in chronological order.</p>
            </div>
            {active && detail.isSuccess && !detail.isFetching && (
              <Link
                className="button button-secondary"
                href={`${workspaceUrl}/ai-playground?mode=answer&conversation=${encodeURIComponent(active.id)}`}
              >
                Continue in playground{" "}
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            )}
          </header>
          {!active ? (
            <EmptyState
              title="Choose a conversation"
              description="Select a saved conversation to inspect its history."
            />
          ) : detail.isPending || detail.isFetching ? (
            <LoadingState label="Checking transcript and sources" />
          ) : detail.isError ? (
            <ErrorState
              error={detail.error}
              onRetry={() => void detail.refetch()}
            />
          ) : !detail.data.turns.length ? (
            <EmptyState
              title="No turns yet"
              description="This conversation has not recorded an answer attempt."
            />
          ) : (
            <ol className="conversation-transcript">
              {detail.data.turns.map((run) => (
                <li key={run.id}>
                  <TranscriptTurn run={run} />
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Page>
  );
}

function TranscriptTurn({ run }: { run: RAGRun }) {
  const sourcesUnavailable = run.error_type === "history_sources_unavailable";
  return (
    <article>
      <time dateTime={run.created_at}>{dateLabel(run.created_at)}</time>
      <h3>{run.query}</h3>
      <p className="conversation-turn-status">
        {sourcesUnavailable
          ? "Sources no longer available"
          : run.status.replaceAll("_", " ")}
      </p>
      <p>
        {sourcesUnavailable
          ? "This answer and its excerpts are hidden because one or more original sources can no longer be opened."
          : (run.answer ?? "No answer was recorded for this turn.")}
      </p>
      {!sourcesUnavailable && run.evidence.length > 0 && (
        <details>
          <summary>Retrieved evidence ({run.evidence.length})</summary>
          <ol>
            {run.evidence.map((item) => (
              <li key={item.citation_id}>
                <p>{item.text}</p>
                {item.source.document_id && (
                  <small>Document {item.source.document_id}</small>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}
