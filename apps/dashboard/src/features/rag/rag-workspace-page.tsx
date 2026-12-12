"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenText, MessageSquareText, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page, PageHeader } from "@/components/ui/page";
import {
  api,
  type AnswerRagTurnPayload,
  type RAGConversation,
  type RAGRun,
} from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import "./rag-workspace.css";

function sourceLabel(run: RAGRun, citationId: string): string {
  const source = run.evidence.find(
    (item) => item.citation_id === citationId,
  )?.source;
  if (!source) return "Source details unavailable";
  const ordinal = source.ordinal;
  const version = source.version;
  const document = source.document_id;
  const details = [
    typeof document === "string" ? `Document ${document.slice(0, 8)}` : null,
    typeof version === "number" ? `version ${version}` : null,
    typeof ordinal === "number" ? `chunk ${ordinal + 1}` : null,
  ].filter((value): value is string => value !== null);
  return details.join(" · ") || "Retrieved source";
}

export function RAGWorkspacePage({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, permissions } = useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const [selectedKnowledgeBaseIds, setSelectedKnowledgeBaseIds] = useState<
    string[]
  >([]);
  const [strategy, setStrategy] =
    useState<AnswerRagTurnPayload["strategy"]>("hybrid");
  const [draft, setDraft] = useState("");
  const canRead = Boolean(workspace && permissions.has("datasets.read"));

  const knowledgeBases = useQuery({
    queryKey: ["knowledge-bases", workspace?.id],
    queryFn: ({ signal }) => api.knowledgeBases(workspace!.id, signal),
    enabled: canRead,
  });
  const conversations = useQuery({
    queryKey: ["rag-conversations", workspace?.id],
    queryFn: ({ signal }) => api.ragConversations(workspace!.id, signal),
    enabled: canRead,
  });
  const conversation = useQuery({
    queryKey: ["rag-conversation", workspace?.id, selectedConversationId],
    queryFn: ({ signal }) =>
      api.ragConversation(workspace!.id, selectedConversationId!, signal),
    enabled: canRead && Boolean(selectedConversationId),
  });

  useEffect(() => {
    if (!conversations.data) return;
    const containsSelected = conversations.data.items.some(
      (item) => item.id === selectedConversationId,
    );
    if (!containsSelected) {
      setSelectedConversationId(conversations.data.items[0]?.id ?? null);
    }
  }, [conversations.data, selectedConversationId]);

  useEffect(() => {
    if (!knowledgeBases.data) return;
    const activeIds = new Set(
      knowledgeBases.data.items
        .filter((item) => item.status === "active")
        .map((item) => item.id),
    );
    setSelectedKnowledgeBaseIds((selected) =>
      selected.filter((id) => activeIds.has(id)),
    );
  }, [knowledgeBases.data]);

  const createConversation = useMutation({
    mutationFn: () =>
      api.createRagConversation(workspace!.id, "New conversation"),
    onSuccess: (created) => {
      queryClient.setQueryData<{ items: RAGConversation[] }>(
        ["rag-conversations", workspace?.id],
        (current) => ({
          items: [
            created,
            ...(current?.items.filter((item) => item.id !== created.id) ?? []),
          ],
        }),
      );
      setSelectedConversationId(created.id);
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversations", workspace?.id],
      });
    },
  });

  const answer = useMutation({
    mutationFn: (input: {
      query: string;
      conversationId: string;
      knowledgeBaseIds: string[];
      strategy: AnswerRagTurnPayload["strategy"];
    }) =>
      api.answerRagTurn(workspace!.id, input.conversationId, {
        query: input.query,
        knowledge_base_ids: input.knowledgeBaseIds,
        strategy: input.strategy,
        top_k: 8,
      }),
    onSuccess: (_run, input) => {
      setDraft("");
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversation", workspace?.id, input.conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversations", workspace?.id],
      });
    },
    onError: (_error, input) => {
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversation", workspace?.id, input.conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversations", workspace?.id],
      });
    },
  });

  function submitQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = draft.trim();
    if (
      query &&
      selectedConversationId &&
      selectedKnowledgeBaseIds.length > 0 &&
      !answer.isPending
    ) {
      answer.mutate({
        query,
        conversationId: selectedConversationId,
        knowledgeBaseIds: selectedKnowledgeBaseIds,
        strategy,
      });
    }
  }

  if (!workspace) {
    return (
      <Page>
        <LoadingState label="Loading workspace" />
      </Page>
    );
  }
  if (!permissions.has("datasets.read")) {
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  }

  const activeKnowledgeBases =
    knowledgeBases.data?.items.filter((item) => item.status === "active") ?? [];

  return (
    <Page>
      <PageHeader
        title="Ask your knowledge base"
        description="Get evidence-backed answers from documents you can access."
        breadcrumbs={[
          {
            label: "Knowledge bases",
            href: `/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`,
          },
          { label: "Ask" },
        ]}
        actions={
          <Link
            className="button button-secondary"
            href={`/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`}
          >
            Manage knowledge bases
          </Link>
        }
      />

      <div className="rag-workspace">
        <aside className="rag-sidebar page-section" aria-label="Conversations">
          <div className="rag-sidebar-heading">
            <h2>Conversations</h2>
            <button
              aria-label="Start a new conversation"
              className="button button-secondary button-small"
              disabled={createConversation.isPending}
              onClick={() => createConversation.mutate()}
              type="button"
            >
              <Plus aria-hidden="true" size={16} />
              New
            </button>
          </div>
          {createConversation.isError && (
            <ErrorState error={createConversation.error} />
          )}
          {conversations.isPending ? (
            <LoadingState label="Loading conversations" />
          ) : conversations.isError ? (
            <ErrorState
              error={conversations.error}
              onRetry={() => void conversations.refetch()}
            />
          ) : conversations.data.items.length === 0 ? (
            <p className="rag-sidebar-empty">
              Start a conversation to save questions and answers in this
              workspace.
            </p>
          ) : (
            <ul className="rag-conversation-list">
              {conversations.data.items.map((item) => (
                <li key={item.id}>
                  <button
                    aria-current={
                      item.id === selectedConversationId ? "true" : undefined
                    }
                    className="rag-conversation-button"
                    onClick={() => setSelectedConversationId(item.id)}
                    type="button"
                  >
                    <MessageSquareText aria-hidden="true" size={16} />
                    <span>{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="rag-main page-section" aria-label="RAG assistant">
          <div className="rag-controls">
            {knowledgeBases.isPending ? (
              <LoadingState label="Loading knowledge bases" />
            ) : knowledgeBases.isError ? (
              <ErrorState
                error={knowledgeBases.error}
                onRetry={() => void knowledgeBases.refetch()}
              />
            ) : activeKnowledgeBases.length === 0 ? (
              <EmptyState
                title="No active knowledge bases"
                description="Create a knowledge base and index a document before asking questions."
                action={
                  <Link
                    className="button button-primary"
                    href={`/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`}
                  >
                    Open knowledge bases
                  </Link>
                }
              />
            ) : (
              <>
                <fieldset className="rag-knowledge-bases">
                  <legend>
                    <BookOpenText aria-hidden="true" size={17} />
                    Search these knowledge bases
                  </legend>
                  {activeKnowledgeBases.map((item) => (
                    <label className="rag-knowledge-base-option" key={item.id}>
                      <input
                        checked={selectedKnowledgeBaseIds.includes(item.id)}
                        onChange={(event) => {
                          setSelectedKnowledgeBaseIds((selected) =>
                            event.target.checked
                              ? [...selected, item.id]
                              : selected.filter((id) => id !== item.id),
                          );
                        }}
                        type="checkbox"
                      />
                      <span>
                        <strong>{item.name}</strong>
                        <small>
                          {item.provider} · {item.model}
                          {item.provider === "openai" &&
                          !item.external_embedding_authorized
                            ? " · external query embedding not authorized"
                            : ""}
                        </small>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <label className="rag-strategy-field">
                  Retrieval strategy
                  <select
                    onChange={(event) =>
                      setStrategy(
                        event.target.value as AnswerRagTurnPayload["strategy"],
                      )
                    }
                    value={strategy}
                  >
                    <option value="hybrid">Hybrid (semantic + keyword)</option>
                    <option value="semantic">Semantic</option>
                    <option value="keyword">Keyword only</option>
                  </select>
                </label>
                <p className="rag-consent-note">
                  External answer generation requires both workspace provider
                  authorization and explicit permission on every source
                  document. Embedding consent is separate.
                </p>
              </>
            )}
          </div>

          {selectedConversationId && conversation.isPending ? (
            <LoadingState label="Loading conversation" />
          ) : selectedConversationId && conversation.isError ? (
            <ErrorState
              error={conversation.error}
              onRetry={() => void conversation.refetch()}
            />
          ) : selectedConversationId && conversation.data?.turns.length ? (
            <ol className="rag-turn-list" aria-label="Conversation turns">
              {conversation.data.turns.map((run) => (
                <li className="rag-turn" key={run.id}>
                  <article className="rag-question">
                    <h3>You asked</h3>
                    <p>{run.query}</p>
                  </article>
                  <article
                    className={`rag-answer rag-answer-${run.status}`}
                    aria-label={`Answer status: ${run.status}`}
                  >
                    <div className="rag-answer-heading">
                      <h3>Answer</h3>
                      <span className="rag-run-status">{run.status}</span>
                    </div>
                    <p className="rag-answer-text">
                      {run.answer ??
                        (run.error_type
                          ? `Answer unavailable (${run.error_type}).`
                          : "Answer unavailable.")}
                    </p>
                    {run.citations.length > 0 && (
                      <section className="rag-citations" aria-label="Citations">
                        <h4>Sources</h4>
                        <ol>
                          {run.citations.map((citation) => (
                            <li key={citation.citation_id}>
                              <span className="rag-citation-id">
                                [{citation.citation_id.slice(0, 8)}]
                              </span>
                              {sourceLabel(run, citation.citation_id)}
                            </li>
                          ))}
                        </ol>
                      </section>
                    )}
                    {run.evidence.length > 0 && (
                      <details className="rag-evidence">
                        <summary>
                          Retrieved evidence ({run.evidence.length})
                        </summary>
                        <ol>
                          {run.evidence.map((item) => (
                            <li key={item.citation_id}>
                              <p>{item.text}</p>
                              <small>
                                {sourceLabel(run, item.citation_id)}
                                {typeof item.score === "number"
                                  ? ` · relevance ${item.score.toFixed(3)}`
                                  : ""}
                              </small>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </article>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState
              title={
                selectedConversationId
                  ? "Ask your first question"
                  : "Choose a conversation"
              }
              description={
                selectedConversationId
                  ? "Answers include evidence and validated citations when the available sources support a response."
                  : "Select an existing conversation or start a new one to begin."
              }
              action={
                !selectedConversationId ? (
                  <button
                    className="button button-primary"
                    disabled={createConversation.isPending}
                    onClick={() => createConversation.mutate()}
                    type="button"
                  >
                    Start a conversation
                  </button>
                ) : undefined
              }
            />
          )}

          {answer.isError && <ErrorState error={answer.error} />}
          <form className="rag-composer" onSubmit={submitQuestion}>
            <label htmlFor="rag-question">Your question</label>
            <textarea
              id="rag-question"
              maxLength={4000}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask a question about the selected sources…"
              required
              rows={3}
              value={draft}
            />
            <div className="rag-composer-footer">
              <p>Answers are limited to evidence returned for this request.</p>
              <button
                className="button button-primary"
                disabled={
                  answer.isPending ||
                  !selectedConversationId ||
                  selectedKnowledgeBaseIds.length === 0 ||
                  activeKnowledgeBases.length === 0 ||
                  !draft.trim()
                }
                type="submit"
              >
                <Send aria-hidden="true" size={15} />
                {answer.isPending ? "Searching and answering…" : "Ask"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </Page>
  );
}
