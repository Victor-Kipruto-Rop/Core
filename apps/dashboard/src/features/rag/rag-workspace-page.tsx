"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenText,
  FlaskConical,
  GitCompare,
  MessageSquareText,
  Plus,
  Send,
  Trash2,
  WandSparkles,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
  type RAGEvaluationSet,
  type RAGEvaluationSetPayload,
  type RAGModelComparison,
  type RAGModelComparisonPayload,
  type RAGConversation,
  type RAGPromptTemplate,
  type RAGRun,
} from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import { ApiError } from "@/lib/api/errors";
import { workspaceAISetupPath } from "../workspaces/workspace-entry-paths";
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

function runMetadata(run: RAGRun): string {
  const details = [run.provider, run.model].filter((value): value is string =>
    Boolean(value),
  );
  if (run.input_tokens !== null || run.output_tokens !== null) {
    details.push(
      `${run.input_tokens ?? 0} input / ${run.output_tokens ?? 0} output tokens`,
    );
  }
  if (run.completed_at) {
    const latencyMs =
      run.latency_ms ??
      Date.parse(run.completed_at) - Date.parse(run.created_at);
    if (Number.isFinite(latencyMs)) {
      details.push(`${Math.max(0, latencyMs)} ms`);
    }
  }
  return details.join(" · ");
}

export function RAGWorkspacePage({
  workspaceSlug,
  initialTool = "ask",
  heading = "Ask your knowledge base",
  retrievalHref,
  initialConversationId,
}: {
  workspaceSlug: string;
  initialTool?: "ask" | "evaluations";
  heading?: string;
  retrievalHref?: string;
  initialConversationId?: string;
}) {
  const { workspace, permissions, accessQuery } =
    useWorkspaceScope(workspaceSlug);
  const queryClient = useQueryClient();
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(
    initialConversationId && /^[0-9a-f-]{36}$/i.test(initialConversationId)
      ? initialConversationId
      : null,
  );
  const [selectedKnowledgeBaseIds, setSelectedKnowledgeBaseIds] = useState<
    string[]
  >([]);
  const [strategy, setStrategy] =
    useState<AnswerRagTurnPayload["strategy"]>("hybrid");
  const [topK, setTopK] = useState("8");
  const [semanticMinScore, setSemanticMinScore] = useState("");
  const [draft, setDraft] = useState("");
  const [streamedAnswer, setStreamedAnswer] = useState("");
  const answerAbortController = useRef<AbortController | null>(null);
  const [activeTool, setActiveTool] = useState<
    "ask" | "prompts" | "evaluations" | "comparison"
  >(initialTool);
  const [promptTemplateId, setPromptTemplateId] = useState("");
  const [editingPromptId, setEditingPromptId] = useState("");
  const [promptName, setPromptName] = useState("");
  const [promptDescription, setPromptDescription] = useState("");
  const [promptBody, setPromptBody] = useState(
    "Answer the question using the retrieved evidence: {{question}}",
  );
  const [promptRevision, setPromptRevision] = useState(1);
  const [evaluationName, setEvaluationName] = useState("");
  const [evaluationQuery, setEvaluationQuery] = useState("");
  const [expectedDocumentIds, setExpectedDocumentIds] = useState("");
  const [selectedEvaluationSetId, setSelectedEvaluationSetId] = useState("");
  const [comparisonQuery, setComparisonQuery] = useState("");
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const canRead = Boolean(workspace && permissions.has("datasets.read"));
  const canWrite = Boolean(workspace && permissions.has("datasets.update"));
  const canDelete = Boolean(workspace && permissions.has("datasets.delete"));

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
    enabled:
      canRead &&
      Boolean(
        conversations.data?.items.some(
          (item) => item.id === selectedConversationId,
        ),
      ),
  });
  const promptTemplates = useQuery({
    queryKey: ["rag-prompt-templates", workspace?.id],
    queryFn: ({ signal }) => api.ragPromptTemplates(workspace!.id, signal),
    enabled: canRead,
  });
  const evaluationSets = useQuery({
    queryKey: ["rag-evaluation-sets", workspace?.id],
    queryFn: ({ signal }) => api.ragEvaluationSets(workspace!.id, signal),
    enabled: canRead && activeTool === "evaluations",
  });
  const evaluationRuns = useQuery({
    queryKey: ["rag-evaluation-runs", workspace?.id, selectedEvaluationSetId],
    queryFn: ({ signal }) =>
      api.ragEvaluationRuns(workspace!.id, selectedEvaluationSetId, signal),
    enabled:
      canRead &&
      activeTool === "evaluations" &&
      Boolean(selectedEvaluationSetId),
  });
  const comparisonModels = useQuery({
    queryKey: ["rag-comparison-models", workspace?.id],
    queryFn: ({ signal }) => api.ragComparisonModels(workspace!.id, signal),
    enabled: canRead && activeTool === "comparison",
  });
  const modelComparisons = useQuery({
    queryKey: ["rag-model-comparisons", workspace?.id],
    queryFn: ({ signal }) => api.ragModelComparisons(workspace!.id, signal),
    enabled: canRead && activeTool === "comparison",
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
      topK: number;
      semanticMinScore: number | null;
      promptTemplateId: string | null;
    }) => {
      const controller = new AbortController();
      answerAbortController.current = controller;
      setStreamedAnswer("");
      return api.streamRagAnswerTurn(
        workspace!.id,
        input.conversationId,
        {
          query: input.query,
          knowledge_base_ids: input.knowledgeBaseIds,
          strategy: input.strategy,
          top_k: input.topK,
          semantic_min_score: input.semanticMinScore,
          prompt_template_id: input.promptTemplateId,
        },
        (text) => setStreamedAnswer((current) => current + text),
        controller.signal,
      );
    },
    onSuccess: (_run, input) => {
      setDraft("");
      setStreamedAnswer("");
      answerAbortController.current = null;
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversation", workspace?.id, input.conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversations", workspace?.id],
      });
    },
    onError: (_error, input) => {
      setStreamedAnswer("");
      answerAbortController.current = null;
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversation", workspace?.id, input.conversationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["rag-conversations", workspace?.id],
      });
    },
  });
  const savePromptTemplate = useMutation({
    mutationFn: (input: {
      id: string | null;
      name: string;
      description: string;
      template: string;
      expectedRevision: number;
    }) =>
      input.id
        ? api.updateRagPromptTemplate(workspace!.id, input.id, {
            name: input.name,
            description: input.description || null,
            template: input.template,
            expected_revision: input.expectedRevision,
          })
        : api.createRagPromptTemplate(workspace!.id, {
            name: input.name,
            description: input.description || null,
            template: input.template,
          }),
    onSuccess: (saved) => {
      setEditingPromptId(saved.id);
      setPromptRevision(saved.revision);
      setPromptName(saved.name);
      setPromptDescription(saved.description ?? "");
      setPromptBody(saved.template);
      setAnnouncement("Prompt template saved.");
      queryClient.setQueryData<{ items: RAGPromptTemplate[] }>(
        ["rag-prompt-templates", workspace?.id],
        (current) => ({
          items: [
            saved,
            ...(current?.items.filter((item) => item.id !== saved.id) ?? []),
          ],
        }),
      );
      void queryClient.invalidateQueries({
        queryKey: ["rag-prompt-templates", workspace?.id],
      });
    },
  });
  const deletePromptTemplate = useMutation({
    mutationFn: (templateId: string) =>
      api.deleteRagPromptTemplate(workspace!.id, templateId),
    onSuccess: (_result, templateId) => {
      if (promptTemplateId === templateId) setPromptTemplateId("");
      if (editingPromptId === templateId) {
        setEditingPromptId("");
        setPromptRevision(1);
        setPromptName("");
        setPromptDescription("");
        setPromptBody("");
      }
      setAnnouncement("Prompt template deleted.");
      void queryClient.invalidateQueries({
        queryKey: ["rag-prompt-templates", workspace?.id],
      });
    },
  });
  const createEvaluationSet = useMutation({
    mutationFn: (payload: RAGEvaluationSetPayload) =>
      api.createRagEvaluationSet(workspace!.id, payload),
    onSuccess: (created) => {
      setSelectedEvaluationSetId(created.id);
      setEvaluationName("");
      setAnnouncement("Evaluation set created.");
      queryClient.setQueryData<{ items: RAGEvaluationSet[] }>(
        ["rag-evaluation-sets", workspace?.id],
        (current) => ({
          items: [
            created,
            ...(current?.items.filter((item) => item.id !== created.id) ?? []),
          ],
        }),
      );
      void queryClient.invalidateQueries({
        queryKey: ["rag-evaluation-sets", workspace?.id],
      });
    },
  });
  const deleteEvaluationSet = useMutation({
    mutationFn: (evaluationSetId: string) =>
      api.deleteRagEvaluationSet(workspace!.id, evaluationSetId),
    onSuccess: (_result, evaluationSetId) => {
      if (selectedEvaluationSetId === evaluationSetId) {
        setSelectedEvaluationSetId("");
      }
      setAnnouncement("Evaluation set deleted.");
      void queryClient.invalidateQueries({
        queryKey: ["rag-evaluation-sets", workspace?.id],
      });
    },
  });
  const runEvaluation = useMutation({
    mutationFn: (evaluationSet: RAGEvaluationSet) =>
      api.runRagEvaluation(workspace!.id, evaluationSet.id, {
        strategy,
        top_k: Number(topK),
      }),
    onSuccess: (run, evaluationSet) => {
      setSelectedEvaluationSetId(evaluationSet.id);
      queryClient.setQueryData<{ items: (typeof run)[] }>(
        ["rag-evaluation-runs", workspace?.id, evaluationSet.id],
        (current) => ({ items: [run, ...(current?.items ?? [])] }),
      );
      setAnnouncement(`Evaluation run ${run.status}.`);
      void queryClient.invalidateQueries({
        queryKey: ["rag-evaluation-runs", workspace?.id, evaluationSet.id],
      });
    },
    onError: (_error, evaluationSet) => {
      void queryClient.invalidateQueries({
        queryKey: ["rag-evaluation-runs", workspace?.id, evaluationSet.id],
      });
    },
  });
  const compareModels = useMutation({
    mutationFn: (payload: RAGModelComparisonPayload) =>
      api.compareRagModels(workspace!.id, payload),
    onSuccess: (comparison) => {
      setAnnouncement(`Model comparison ${comparison.status}.`);
      void queryClient.invalidateQueries({
        queryKey: ["rag-model-comparisons", workspace?.id],
      });
    },
    onError: () => {
      void queryClient.invalidateQueries({
        queryKey: ["rag-model-comparisons", workspace?.id],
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
      const parsedTopK = Number(topK);
      const parsedMinimumScore =
        semanticMinScore === "" ? null : Number(semanticMinScore);
      if (!Number.isInteger(parsedTopK) || parsedTopK < 1 || parsedTopK > 50) {
        return;
      }
      if (
        parsedMinimumScore !== null &&
        (!Number.isFinite(parsedMinimumScore) ||
          parsedMinimumScore < 0 ||
          parsedMinimumScore > 1)
      ) {
        return;
      }
      answer.mutate({
        query,
        conversationId: selectedConversationId,
        knowledgeBaseIds: selectedKnowledgeBaseIds,
        strategy,
        topK: parsedTopK,
        semanticMinScore: parsedMinimumScore,
        promptTemplateId: promptTemplateId || null,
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
  const templates = promptTemplates.data?.items ?? [];
  const sets = evaluationSets.data?.items ?? [];
  const runs = evaluationRuns.data?.items ?? [];
  const promptSaveRetry = savePromptTemplate.variables;
  const promptDeleteRetry = deletePromptTemplate.variables;
  const evaluationCreateRetry = createEvaluationSet.variables;
  const evaluationDeleteRetry = deleteEvaluationSet.variables;
  const evaluationRunRetry = runEvaluation.variables;
  const comparisonRetry = compareModels.variables;

  function beginEditingPrompt(template: RAGPromptTemplate | null) {
    setEditingPromptId(template?.id ?? "");
    setPromptRevision(template?.revision ?? 1);
    setPromptName(template?.name ?? "");
    setPromptDescription(template?.description ?? "");
    setPromptBody(
      template?.template ??
        "Answer the question using the retrieved evidence: {{question}}",
    );
  }

  function evaluationSetPayload(): RAGEvaluationSetPayload {
    return {
      name: evaluationName,
      description: null,
      cases: [
        {
          query: evaluationQuery,
          knowledge_base_ids: selectedKnowledgeBaseIds,
          expected_document_ids: expectedDocumentIds
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean),
        },
      ],
    };
  }

  function modelComparisonPayload(): RAGModelComparisonPayload {
    return {
      query: comparisonQuery.trim(),
      knowledge_base_ids: selectedKnowledgeBaseIds,
      strategy,
      top_k: Number(topK),
      semantic_min_score:
        semanticMinScore === "" ? null : Number(semanticMinScore),
      prompt_template_id: promptTemplateId || null,
      models: selectedModels,
    };
  }

  return (
    <Page>
      <p
        className="sr-only"
        aria-atomic="true"
        aria-live="polite"
        role="status"
      >
        {announcement}
      </p>
      <PageHeader
        title={heading}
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
            href={
              retrievalHref ??
              `/w/${encodeURIComponent(workspaceSlug)}/knowledge-bases`
            }
          >
            {retrievalHref
              ? "Back to evidence search"
              : "Manage knowledge bases"}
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
          <nav className="rag-tool-tabs" aria-label="AI Playground tools">
            {[
              { id: "ask", label: "Answer", icon: MessageSquareText },
              { id: "prompts", label: "Prompt templates", icon: WandSparkles },
              { id: "evaluations", label: "Evaluations", icon: FlaskConical },
              { id: "comparison", label: "Compare models", icon: GitCompare },
            ].map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  aria-pressed={activeTool === tool.id}
                  className="rag-tool-tab"
                  key={tool.id}
                  onClick={() =>
                    setActiveTool(
                      tool.id as
                        | "ask"
                        | "prompts"
                        | "evaluations"
                        | "comparison",
                    )
                  }
                  type="button"
                >
                  <Icon aria-hidden="true" size={16} />
                  {tool.label}
                </button>
              );
            })}
          </nav>
          {activeTool === "prompts" && (
            <section
              className="rag-tool-panel"
              aria-labelledby="rag-prompts-title"
            >
              <div>
                <h2 id="rag-prompts-title">Managed prompt templates</h2>
                <p>
                  Templates add user-level guidance only; grounding and citation
                  requirements remain enforced by the service.
                </p>
              </div>
              {promptTemplates.isPending ? (
                <LoadingState label="Loading prompt templates" />
              ) : promptTemplates.isError ? (
                <ErrorState
                  error={promptTemplates.error}
                  onRetry={() => void promptTemplates.refetch()}
                />
              ) : (
                <ul className="rag-resource-list">
                  {templates.map((template) => (
                    <li key={template.id}>
                      <div>
                        <strong>{template.name}</strong>
                        <small>Revision {template.revision}</small>
                      </div>
                      <div className="rag-resource-actions">
                        {canWrite && (
                          <button
                            className="button button-secondary button-small"
                            onClick={() => beginEditingPrompt(template)}
                            type="button"
                          >
                            Edit
                          </button>
                        )}
                        {canDelete && (
                          <button
                            aria-label={`Delete ${template.name}`}
                            className="button button-secondary button-small"
                            disabled={deletePromptTemplate.isPending}
                            onClick={() =>
                              deletePromptTemplate.mutate(template.id)
                            }
                            type="button"
                          >
                            <Trash2 aria-hidden="true" size={15} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {savePromptTemplate.isError && promptSaveRetry && (
                <ErrorState
                  error={savePromptTemplate.error}
                  title="Could not save this prompt template"
                  retryLabel="Retry save"
                  onRetry={() => savePromptTemplate.mutate(promptSaveRetry)}
                />
              )}
              {deletePromptTemplate.isError && promptDeleteRetry && (
                <ErrorState
                  error={deletePromptTemplate.error}
                  title="Could not delete this prompt template"
                  retryLabel="Retry delete"
                  onRetry={() => deletePromptTemplate.mutate(promptDeleteRetry)}
                />
              )}
              {canWrite && (
                <form
                  className="rag-tool-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    savePromptTemplate.mutate({
                      id: editingPromptId || null,
                      name: promptName,
                      description: promptDescription,
                      template: promptBody,
                      expectedRevision: promptRevision,
                    });
                  }}
                >
                  <h3>
                    {editingPromptId ? "Edit template" : "Create template"}
                  </h3>
                  {editingPromptId && (
                    <button
                      className="button button-secondary button-small"
                      onClick={() => beginEditingPrompt(null)}
                      type="button"
                    >
                      Create a new template
                    </button>
                  )}
                  <label>
                    Name
                    <input
                      maxLength={120}
                      minLength={2}
                      onChange={(event) => setPromptName(event.target.value)}
                      required
                      value={promptName}
                    />
                  </label>
                  <label>
                    Description (optional)
                    <input
                      maxLength={500}
                      onChange={(event) =>
                        setPromptDescription(event.target.value)
                      }
                      value={promptDescription}
                    />
                  </label>
                  <label>
                    Template
                    <textarea
                      maxLength={8192}
                      onChange={(event) => setPromptBody(event.target.value)}
                      required
                      rows={5}
                      value={promptBody}
                    />
                  </label>
                  <p>
                    Supported placeholders: {"{{question}}"},{" "}
                    {"{{knowledge_base_names}}"}, {"{{retrieval_strategy}}"},{" "}
                    {"{{top_k}}"}
                  </p>
                  <button
                    className="button button-primary"
                    disabled={savePromptTemplate.isPending}
                    type="submit"
                  >
                    {savePromptTemplate.isPending
                      ? "Saving…"
                      : editingPromptId
                        ? "Save changes"
                        : "Create template"}
                  </button>
                </form>
              )}
            </section>
          )}
          {activeTool === "evaluations" && (
            <section
              className="rag-tool-panel"
              aria-labelledby="rag-evaluations-title"
            >
              <div>
                <h2 id="rag-evaluations-title">Retrieval evaluations</h2>
                <p>
                  Score ranked retrieval results against expected document IDs
                  using Precision@k, Recall@k, and reciprocal rank.
                </p>
              </div>
              {evaluationSets.isPending ? (
                <LoadingState label="Loading evaluation sets" />
              ) : evaluationSets.isError ? (
                <ErrorState
                  error={evaluationSets.error}
                  onRetry={() => void evaluationSets.refetch()}
                />
              ) : (
                <ul className="rag-resource-list">
                  {sets.map((evaluationSet) => (
                    <li key={evaluationSet.id}>
                      <div>
                        <strong>{evaluationSet.name}</strong>
                        <small>{evaluationSet.cases.length} cases</small>
                      </div>
                      <div className="rag-resource-actions">
                        <button
                          className="button button-secondary button-small"
                          disabled={
                            !canWrite ||
                            runEvaluation.isPending ||
                            evaluationSet.cases.some((item) =>
                              item.knowledge_base_ids.some(
                                (id) =>
                                  !activeKnowledgeBases.some(
                                    (knowledgeBase) => knowledgeBase.id === id,
                                  ),
                              ),
                            )
                          }
                          onClick={() => runEvaluation.mutate(evaluationSet)}
                          type="button"
                        >
                          {runEvaluation.isPending &&
                          runEvaluation.variables?.id === evaluationSet.id
                            ? "Running…"
                            : "Run"}
                        </button>
                        <button
                          className="button button-secondary button-small"
                          onClick={() =>
                            setSelectedEvaluationSetId(evaluationSet.id)
                          }
                          type="button"
                        >
                          History
                        </button>
                        {canDelete && (
                          <button
                            aria-label={`Delete ${evaluationSet.name}`}
                            className="button button-secondary button-small"
                            disabled={deleteEvaluationSet.isPending}
                            onClick={() =>
                              deleteEvaluationSet.mutate(evaluationSet.id)
                            }
                            type="button"
                          >
                            <Trash2 aria-hidden="true" size={15} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {createEvaluationSet.isError && evaluationCreateRetry && (
                <ErrorState
                  error={createEvaluationSet.error}
                  title="Could not create this evaluation set"
                  retryLabel="Retry create"
                  onRetry={() =>
                    createEvaluationSet.mutate(evaluationCreateRetry)
                  }
                />
              )}
              {deleteEvaluationSet.isError && evaluationDeleteRetry && (
                <ErrorState
                  error={deleteEvaluationSet.error}
                  title="Could not delete this evaluation set"
                  retryLabel="Retry delete"
                  onRetry={() =>
                    deleteEvaluationSet.mutate(evaluationDeleteRetry)
                  }
                />
              )}
              {runEvaluation.isError && evaluationRunRetry && (
                <ErrorState
                  error={runEvaluation.error}
                  title="Evaluation run failed"
                  retryLabel="Retry evaluation"
                  onRetry={() => runEvaluation.mutate(evaluationRunRetry)}
                />
              )}
              {canWrite && (
                <form
                  className="rag-tool-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    createEvaluationSet.mutate(evaluationSetPayload());
                  }}
                >
                  <h3>Create evaluation set</h3>
                  <label>
                    Set name
                    <input
                      maxLength={120}
                      minLength={2}
                      onChange={(event) =>
                        setEvaluationName(event.target.value)
                      }
                      required
                      value={evaluationName}
                    />
                  </label>
                  <label>
                    Test query
                    <input
                      maxLength={4000}
                      onChange={(event) =>
                        setEvaluationQuery(event.target.value)
                      }
                      required
                      value={evaluationQuery}
                    />
                  </label>
                  <label>
                    Expected document IDs (comma-separated UUIDs)
                    <input
                      onChange={(event) =>
                        setExpectedDocumentIds(event.target.value)
                      }
                      required
                      value={expectedDocumentIds}
                    />
                  </label>
                  <p>
                    Select the knowledge base(s) in the Ask tab before creating
                    this set.
                  </p>
                  <button
                    className="button button-primary"
                    disabled={
                      createEvaluationSet.isPending ||
                      selectedKnowledgeBaseIds.length === 0
                    }
                    type="submit"
                  >
                    {createEvaluationSet.isPending
                      ? "Creating…"
                      : "Create evaluation set"}
                  </button>
                </form>
              )}
              {evaluationRuns.isError && (
                <ErrorState
                  error={evaluationRuns.error}
                  onRetry={() => void evaluationRuns.refetch()}
                />
              )}
              {runs.length > 0 && (
                <section aria-label="Recent evaluation runs" aria-live="polite">
                  <h3>Recent runs</h3>
                  <ul className="rag-resource-list">
                    {runs.map((run) => (
                      <li key={run.id}>
                        <div>
                          <strong>{run.status}</strong>
                          <small>
                            Precision@k{" "}
                            {run.metrics.precision_at_k?.toFixed(3) ?? "—"} ·
                            Recall@k{" "}
                            {run.metrics.recall_at_k?.toFixed(3) ?? "—"} · MRR{" "}
                            {run.metrics.mean_reciprocal_rank?.toFixed(3) ??
                              "—"}
                          </small>
                          {run.error_type && (
                            <small role="alert">Error: {run.error_type}</small>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </section>
          )}
          {activeTool === "comparison" && (
            <section
              className="rag-tool-panel"
              aria-labelledby="rag-comparison-title"
            >
              <div>
                <h2 id="rag-comparison-title">Compare configured models</h2>
                <p>
                  Each model receives the same retrieved evidence. External
                  provider and source-consent checks apply to every call.
                </p>
              </div>
              {comparisonModels.isPending ? (
                <LoadingState label="Loading configured models" />
              ) : comparisonModels.isError ? (
                <ErrorState
                  error={comparisonModels.error}
                  onRetry={() => void comparisonModels.refetch()}
                />
              ) : !comparisonModels.data.comparison_enabled ? (
                <EmptyState
                  title="Model comparison is not configured"
                  description="Configure at least two allowlisted models before comparing outputs."
                />
              ) : (
                <>
                  <fieldset className="rag-model-options">
                    <legend>Choose two to four models</legend>
                    {comparisonModels.data.models.map((model) => (
                      <label key={model}>
                        <input
                          checked={selectedModels.includes(model)}
                          onChange={(event) =>
                            setSelectedModels((current) =>
                              event.target.checked
                                ? [...current, model].slice(0, 4)
                                : current.filter((item) => item !== model),
                            )
                          }
                          type="checkbox"
                        />
                        {model}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    Comparison question
                    <textarea
                      maxLength={4000}
                      onChange={(event) =>
                        setComparisonQuery(event.target.value)
                      }
                      required
                      rows={3}
                      value={comparisonQuery}
                    />
                  </label>
                  {compareModels.isError && comparisonRetry && (
                    <ErrorState
                      error={compareModels.error}
                      title="Model comparison failed"
                      retryLabel="Retry comparison"
                      onRetry={() => compareModels.mutate(comparisonRetry)}
                    />
                  )}
                  <button
                    className="button button-primary"
                    disabled={
                      compareModels.isPending ||
                      !canWrite ||
                      selectedModels.length < 2 ||
                      selectedKnowledgeBaseIds.length === 0 ||
                      !comparisonQuery.trim()
                    }
                    onClick={() =>
                      compareModels.mutate(modelComparisonPayload())
                    }
                    type="button"
                  >
                    {compareModels.isPending
                      ? "Comparing…"
                      : "Run model comparison"}
                  </button>
                  {compareModels.data && (
                    <ModelComparisonResults comparison={compareModels.data} />
                  )}
                  {modelComparisons.isError ? (
                    <ErrorState
                      error={modelComparisons.error}
                      onRetry={() => void modelComparisons.refetch()}
                    />
                  ) : modelComparisons.data?.items.length ? (
                    <section
                      aria-label="Recent model comparisons"
                      aria-live="polite"
                    >
                      <h3>Recent model comparisons</h3>
                      <ul className="rag-resource-list">
                        {modelComparisons.data.items.map((comparison) => (
                          <li key={comparison.id}>
                            <div>
                              <strong>{comparison.status}</strong>
                              <small>{comparison.query}</small>
                              {comparison.error_type && (
                                <small role="alert">
                                  Error: {comparison.error_type}
                                </small>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              )}
            </section>
          )}
          {activeTool === "ask" && (
            <>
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
                        <label
                          className="rag-knowledge-base-option"
                          key={item.id}
                        >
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
                            event.target
                              .value as AnswerRagTurnPayload["strategy"],
                          )
                        }
                        value={strategy}
                      >
                        <option value="hybrid">
                          Hybrid (semantic + keyword)
                        </option>
                        <option value="semantic">Semantic</option>
                        <option value="keyword">Keyword only</option>
                      </select>
                    </label>
                    <div className="rag-retrieval-options">
                      <label>
                        Maximum retrieved results
                        <input
                          aria-label="Maximum retrieved results"
                          max={50}
                          min={1}
                          onChange={(event) => setTopK(event.target.value)}
                          required
                          type="number"
                          value={topK}
                        />
                      </label>
                      <label>
                        Minimum semantic similarity (optional)
                        <input
                          aria-label="Minimum semantic similarity"
                          disabled={strategy === "keyword"}
                          max={1}
                          min={0}
                          onChange={(event) =>
                            setSemanticMinScore(event.target.value)
                          }
                          placeholder="Provider default"
                          step={0.01}
                          type="number"
                          value={semanticMinScore}
                        />
                      </label>
                    </div>
                    <p className="rag-consent-note">
                      External answer generation requires both workspace
                      provider authorization and explicit permission on every
                      source document. Embedding consent is separate.
                    </p>
                    {templates.length > 0 && (
                      <label className="rag-strategy-field">
                        Prompt template (optional)
                        <select
                          onChange={(event) =>
                            setPromptTemplateId(event.target.value)
                          }
                          value={promptTemplateId}
                        >
                          <option value="">Default grounded prompt</option>
                          {templates.map((template) => (
                            <option key={template.id} value={template.id}>
                              {template.name} · revision {template.revision}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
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
                        {runMetadata(run) && (
                          <p className="rag-run-metadata">{runMetadata(run)}</p>
                        )}
                        <p className="rag-answer-text">
                          {run.answer ??
                            (run.error_type
                              ? run.error_type === "history_sources_unavailable"
                                ? "The original sources are no longer available."
                                : `Answer unavailable (${run.error_type}).`
                              : "Answer unavailable.")}
                        </p>
                        {run.citations.length > 0 && (
                          <section
                            className="rag-citations"
                            aria-label="Citations"
                          >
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

              {answer.isPending && (
                <article
                  aria-label="Streaming answer"
                  className="rag-answer rag-answer-generating"
                  aria-live="polite"
                >
                  <div className="rag-answer-heading">
                    <h3>Answer</h3>
                    <span className="rag-run-status">generating</span>
                  </div>
                  <p className="rag-answer-text">
                    {streamedAnswer ||
                      "Retrieving evidence and starting the answer…"}
                  </p>
                </article>
              )}
              {answer.isError &&
                (answer.error instanceof ApiError &&
                answer.error.code === "WORKSPACE_AI_CONNECTION_REQUIRED" ? (
                  <div className="inline-alert" role="alert">
                    <p>
                      Generating an answer requires a connected workspace model.
                      Other Core tools are still available.
                    </p>
                    {accessQuery?.data?.role === "owner" &&
                    permissions.has("workspace.update") ? (
                      <Link
                        className="button button-secondary"
                        href={workspaceAISetupPath(workspaceSlug)}
                      >
                        Connect a model
                      </Link>
                    ) : (
                      <p>Ask your workspace owner to connect a model.</p>
                    )}
                  </div>
                ) : (
                  <ErrorState error={answer.error} />
                ))}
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
                  <p>
                    Answers are limited to evidence returned for this request.
                  </p>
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
                  {answer.isPending && (
                    <button
                      className="button button-secondary"
                      onClick={() => answerAbortController.current?.abort()}
                      type="button"
                    >
                      Cancel answer
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

function ModelComparisonResults({
  comparison,
}: {
  comparison: RAGModelComparison;
}) {
  return (
    <section
      className="rag-comparison-results"
      aria-label="Model comparison results"
    >
      <h3>Comparison: {comparison.status}</h3>
      {comparison.results.map((result, index) => {
        const model = typeof result.model === "string" ? result.model : "Model";
        const status =
          typeof result.status === "string" ? result.status : "unknown";
        const answer = typeof result.answer === "string" ? result.answer : null;
        const error =
          typeof result.error_type === "string" ? result.error_type : null;
        return (
          <article key={`${model}-${index}`}>
            <div className="rag-answer-heading">
              <h4>{model}</h4>
              <span className="rag-run-status">{status}</span>
            </div>
            <p className="rag-answer-text">
              {answer ??
                (error ? `Answer unavailable (${error}).` : "No answer.")}
            </p>
          </article>
        );
      })}
    </section>
  );
}
