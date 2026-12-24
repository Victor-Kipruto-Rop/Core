"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  AccessDenied,
  EmptyState,
  ErrorState,
  LoadingState,
} from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import {
  api,
  type RAGEvaluationRun,
  type RAGEvaluationSet,
  type RAGEvaluationSetPayload,
} from "@/lib/api/client";
import { useWorkspaceScope } from "../workspaces/hooks";
import "../datasets/dataset-inventory.css";
import "./ai-evaluations.css";

type Strategy = RAGEvaluationRun["strategy"];
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const asIds = (value: string) =>
  value
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((id) => id.toLowerCase());
const stamp = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function AIEvaluations({ workspaceSlug }: { workspaceSlug: string }) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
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
        <LoadingState label="Checking evaluation access" />
      </Page>
    );
  if (!workspace || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied href="/" />
      </Page>
    );
  return (
    <Evaluations
      key={workspace.id}
      workspaceId={workspace.id}
      slug={workspace.slug}
      canWrite={permissions.has("datasets.update")}
      canDelete={permissions.has("datasets.delete")}
    />
  );
}

function Evaluations({
  workspaceId,
  slug,
  canWrite,
  canDelete,
}: {
  workspaceId: string;
  slug: string;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const cache = useQueryClient();
  const [selectedId, setSelectedId] = useState("");
  const [editor, setEditor] = useState<"new" | RAGEvaluationSet | null>(null);
  const setsKey = ["rag-evaluation-sets", workspaceId];
  const sets = useQuery({
    queryKey: setsKey,
    queryFn: ({ signal }) => api.ragEvaluationSets(workspaceId, signal),
  });
  const selected = sets.isSuccess
    ? sets.data.items.find((item) => item.id === selectedId)
    : undefined;
  const saved = useMutation({
    mutationFn: (payload: RAGEvaluationSetPayload) =>
      editor && editor !== "new"
        ? api.updateRagEvaluationSet(workspaceId, editor.id, {
            ...payload,
            expected_revision: editor.revision,
          })
        : api.createRagEvaluationSet(workspaceId, payload),
    onSuccess: (item) => {
      setEditor(null);
      setSelectedId(item.id);
      void cache.invalidateQueries({ queryKey: setsKey });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteRagEvaluationSet(workspaceId, id),
    onSuccess: () => {
      setEditor(null);
      setSelectedId("");
      void cache.invalidateQueries({ queryKey: setsKey });
    },
  });
  const root = `/w/${encodeURIComponent(slug)}`;
  return (
    <Page className="evaluation-console">
      <header className="dataset-inventory-hero">
        <div>
          <p className="dataset-kicker">
            <FlaskConical size={17} aria-hidden="true" /> AI and knowledge
          </p>
          <h1>AI evaluations</h1>
          <p>
            Measure whether Core retrieves the documents you expect. These runs
            score retrieval, not generated answers.
          </p>
          <div className="dataset-hero-actions">
            <Link href={`${root}/ai-playground`}>
              Inspect evidence in AI playground
            </Link>
          </div>
        </div>
        <aside className="dataset-count">
          <span>Evaluation sets</span>
          <strong>
            {sets.isSuccess ? sets.data.items.length : "Unavailable"}
          </strong>
          <small>Keyword runs do not need a language or embedding model.</small>
        </aside>
      </header>
      <div className="evaluation-console-layout">
        <section
          className="dataset-panel"
          aria-labelledby="evaluation-sets-title"
        >
          <header className="dataset-toolbar">
            <div>
              <h2 id="evaluation-sets-title">Evaluation sets</h2>
              <p>Saved queries and expected documents.</p>
            </div>
            {canWrite && (
              <button
                className="button button-secondary"
                type="button"
                disabled={saved.isPending || remove.isPending}
                onClick={() => {
                  saved.reset();
                  setEditor("new");
                }}
              >
                New set
              </button>
            )}
          </header>
          {sets.isPending ? (
            <LoadingState label="Loading evaluation sets" />
          ) : sets.isError ? (
            <ErrorState
              error={sets.error}
              onRetry={() => void sets.refetch()}
            />
          ) : !sets.data.items.length ? (
            <EmptyState
              title="No evaluation sets"
              description={
                canWrite
                  ? "Create a set with at least one test query."
                  : "An editor can create sets for this workspace."
              }
            />
          ) : (
            <ul className="evaluation-sets">
              {sets.data.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={item.id === selected?.id}
                    onClick={() => {
                      setSelectedId(item.id);
                      setEditor(null);
                      remove.reset();
                    }}
                    disabled={saved.isPending || remove.isPending}
                  >
                    <strong>{item.name}</strong>
                    <small>
                      {item.cases.length}{" "}
                      {item.cases.length === 1 ? "case" : "cases"} · revision{" "}
                      {item.revision}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {editor && canWrite ? (
          <SetEditor
            key={editor === "new" ? "new" : editor.id}
            workspaceId={workspaceId}
            existing={editor === "new" ? null : editor}
            pending={saved.isPending}
            error={saved.error}
            onSubmit={(payload) => saved.mutate(payload)}
            onClose={() => setEditor(null)}
          />
        ) : selected ? (
          <RunConsole
            key={selected.id}
            workspaceId={workspaceId}
            evaluation={selected}
            canWrite={canWrite}
            onEdit={
              canWrite
                ? () => {
                    saved.reset();
                    setEditor(selected);
                  }
                : undefined
            }
            onRemove={
              canDelete
                ? () => {
                    if (
                      window.confirm(
                        `Delete “${selected.name}” and its run history?`,
                      )
                    )
                      remove.mutate(selected.id);
                  }
                : undefined
            }
            removePending={remove.isPending}
            removeError={remove.error}
          />
        ) : (
          <section className="dataset-panel">
            <EmptyState
              title="Choose an evaluation set"
              description="Open a set to inspect its cases or view saved runs."
            />
          </section>
        )}
      </div>
    </Page>
  );
}

type DraftCase = {
  key: number;
  query: string;
  bases: string[];
  expected: string;
};
function SetEditor({
  workspaceId,
  existing,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  workspaceId: string;
  existing: RAGEvaluationSet | null;
  pending: boolean;
  error: unknown;
  onSubmit: (payload: RAGEvaluationSetPayload) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [cases, setCases] = useState<DraftCase[]>(
    () =>
      existing?.cases.map((item, index) => ({
        key: index,
        query: item.query,
        bases: item.knowledge_base_ids,
        expected: item.expected_document_ids.join(", "),
      })) ?? [{ key: 0, query: "", bases: [], expected: "" }],
  );
  const [nextKey, setNextKey] = useState(cases.length);
  const [offset, setOffset] = useState(0);
  const [validation, setValidation] = useState("");
  const bases = useQuery({
    queryKey: ["knowledge-bases", workspaceId, offset],
    queryFn: ({ signal }) => api.knowledgeBases(workspaceId, signal, offset),
  });
  function patch(key: number, update: Partial<DraftCase>) {
    setCases((current) =>
      current.map((item) => (item.key === key ? { ...item, ...update } : item)),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = cases.map(({ query, bases, expected }) => ({
      query: query.trim(),
      knowledge_base_ids: bases,
      expected_document_ids: asIds(expected),
    }));
    const invalid = normalized.findIndex(
      (item) =>
        !item.query ||
        !item.knowledge_base_ids.length ||
        !item.expected_document_ids.length ||
        item.expected_document_ids.length > 100 ||
        item.expected_document_ids.some((id) => !uuidPattern.test(id)) ||
        new Set(item.expected_document_ids).size !==
          item.expected_document_ids.length,
    );
    if (name.trim().length < 2 || invalid !== -1) {
      setValidation(
        invalid === -1
          ? "Enter a name with at least two characters."
          : `Case ${invalid + 1} needs a test query, at least one source and 1 to 100 distinct document UUIDs.`,
      );
      return;
    }
    setValidation("");
    onSubmit({
      name: name.trim(),
      description: description.trim() || null,
      cases: normalized,
    });
  }
  return (
    <section
      className="dataset-panel"
      aria-labelledby="evaluation-editor-title"
    >
      <header className="dataset-toolbar">
        <div>
          <h2 id="evaluation-editor-title">
            {existing ? "Edit evaluation set" : "Create evaluation set"}
          </h2>
          <p>
            Use non-sensitive test queries and expected document IDs. Editors
            run cases; workspace readers can review them.
          </p>
        </div>
      </header>
      <form className="evaluation-fields" onSubmit={submit}>
        <label className="form-field">
          <span>Name</span>
          <input
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>Description (optional)</span>
          <textarea
            rows={2}
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        {bases.isError ? (
          <ErrorState
            error={bases.error}
            onRetry={() => void bases.refetch()}
          />
        ) : bases.isPending ? (
          <LoadingState label="Loading knowledge bases" />
        ) : (
          bases.data.total > bases.data.limit && (
            <nav
              className="evaluation-actions"
              aria-label="Knowledge base pages"
            >
              <button
                type="button"
                className="button button-secondary"
                disabled={offset === 0}
                onClick={() =>
                  setOffset(Math.max(0, offset - bases.data.limit))
                }
              >
                Previous sources
              </button>
              <button
                type="button"
                className="button button-secondary"
                disabled={offset + bases.data.limit >= bases.data.total}
                onClick={() => setOffset(offset + bases.data.limit)}
              >
                Next sources
              </button>
            </nav>
          )
        )}
        {cases.map((item, index) => (
          <fieldset key={item.key} className="evaluation-case">
            <legend>Case {index + 1}</legend>
            <label className="form-field">
              <span>Test query</span>
              <textarea
                required
                rows={2}
                maxLength={4000}
                value={item.query}
                onChange={(event) =>
                  patch(item.key, { query: event.target.value })
                }
              />
            </label>
            <details>
              <summary>Knowledge bases ({item.bases.length} selected)</summary>
              {(
                bases.data?.items.filter((base) => base.status === "active") ??
                []
              ).map((base) => (
                <label key={base.id} className="evaluation-choice">
                  <input
                    type="checkbox"
                    checked={item.bases.includes(base.id)}
                    disabled={
                      !item.bases.includes(base.id) && item.bases.length >= 20
                    }
                    onChange={(event) =>
                      patch(item.key, {
                        bases: event.target.checked
                          ? [...item.bases, base.id]
                          : item.bases.filter((id) => id !== base.id),
                      })
                    }
                  />{" "}
                  {base.name}
                </label>
              ))}
              {item.bases
                .filter(
                  (id) =>
                    !bases.data?.items.some(
                      (base) => base.id === id && base.status === "active",
                    ),
                )
                .map((id) => (
                  <label key={id} className="evaluation-choice">
                    <input
                      type="checkbox"
                      checked
                      onChange={() =>
                        patch(item.key, {
                          bases: item.bases.filter((base) => base !== id),
                        })
                      }
                    />{" "}
                    {id} (not on this active source page)
                  </label>
                ))}
            </details>
            <label className="form-field">
              <span>Expected document IDs</span>
              <textarea
                required
                rows={2}
                value={item.expected}
                onChange={(event) =>
                  patch(item.key, { expected: event.target.value })
                }
              />
            </label>
            {cases.length > 1 && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  setCases((current) =>
                    current.filter((entry) => entry.key !== item.key),
                  )
                }
              >
                Remove case {index + 1}
              </button>
            )}
          </fieldset>
        ))}
        {validation && <p role="alert">{validation}</p>}
        {error != null && <ErrorState error={error} />}
        <div className="evaluation-actions">
          <button
            className="button button-secondary"
            type="button"
            disabled={pending || cases.length >= 50}
            onClick={() => {
              setCases((current) => [
                ...current,
                { key: nextKey, query: "", bases: [], expected: "" },
              ]);
              setNextKey(nextKey + 1);
            }}
          >
            Add case
          </button>
          <button
            className="button button-secondary"
            type="button"
            onClick={onClose}
            disabled={pending}
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            type="submit"
            disabled={pending}
          >
            {pending ? "Saving…" : "Save evaluation set"}
          </button>
        </div>
      </form>
    </section>
  );
}

function RunConsole({
  workspaceId,
  evaluation,
  canWrite,
  onEdit,
  onRemove,
  removePending,
  removeError,
}: {
  workspaceId: string;
  evaluation: RAGEvaluationSet;
  canWrite: boolean;
  onEdit?: () => void;
  onRemove?: () => void;
  removePending: boolean;
  removeError: unknown;
}) {
  const cache = useQueryClient();
  const [strategy, setStrategy] = useState<Strategy>("keyword");
  const [limit, setLimit] = useState("10");
  const [inspect, setInspect] = useState<string | null>(null);
  const key = ["rag-evaluation-runs", workspaceId, evaluation.id];
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.ragEvaluationRuns(workspaceId, evaluation.id, signal),
  });
  const run = useMutation({
    mutationFn: () =>
      api.runRagEvaluation(workspaceId, evaluation.id, {
        strategy,
        top_k: Number(limit),
      }),
    onSuccess: (item) => setInspect(item.id),
    onSettled: () => {
      void cache.invalidateQueries({ queryKey: key });
    },
  });
  const active = history.isSuccess
    ? (history.data.items.find((item) => item.id === inspect) ??
      history.data.items[0])
    : undefined;
  return (
    <section
      className="dataset-panel"
      aria-labelledby="evaluation-detail-title"
    >
      <header className="dataset-toolbar">
        <div>
          <h2 id="evaluation-detail-title">{evaluation.name}</h2>
          <p>
            {evaluation.description ||
              `Revision ${evaluation.revision} · ${evaluation.cases.length} test cases`}
          </p>
        </div>
        <div className="evaluation-actions">
          {onEdit && (
            <button
              className="button button-secondary"
              disabled={removePending || run.isPending}
              type="button"
              onClick={onEdit}
            >
              Edit set
            </button>
          )}
          {onRemove && (
            <button
              className="button button-secondary"
              disabled={removePending || run.isPending}
              type="button"
              onClick={onRemove}
            >
              Delete set
            </button>
          )}
        </div>
      </header>
      <div className="evaluation-fields">
        {removeError != null && <ErrorState error={removeError} />}
        <details>
          <summary>Test cases ({evaluation.cases.length})</summary>
          <ol>
            {evaluation.cases.map((item, index) => (
              <li key={index}>
                {item.query}{" "}
                <small>
                  · {item.expected_document_ids.length} expected documents
                </small>
              </li>
            ))}
          </ol>
        </details>
        {canWrite && (
          <form
            className="evaluation-config"
            onSubmit={(event) => {
              event.preventDefault();
              if (/^[1-9]\d?$/.test(limit) && Number(limit) <= 50) run.mutate();
            }}
          >
            <label className="form-field">
              <span>Retrieval strategy</span>
              <select
                value={strategy}
                onChange={(event) =>
                  setStrategy(event.target.value as Strategy)
                }
              >
                <option value="keyword">Keyword only</option>
                <option value="semantic">Semantic</option>
                <option value="hybrid">Hybrid</option>
              </select>
            </label>
            <label className="form-field">
              <span>Top K</span>
              <input
                type="number"
                required
                value={limit}
                min={1}
                max={50}
                onChange={(event) => setLimit(event.target.value)}
              />
            </label>
            <button
              className="button button-primary"
              disabled={run.isPending || removePending}
              type="submit"
            >
              {run.isPending ? "Running…" : "Run evaluation"}
            </button>
            <p>
              {strategy === "keyword"
                ? "No model is called."
                : "Queries use the selected knowledge bases’ embedding provider. Core still applies embedding authorization rules."}
            </p>
          </form>
        )}
        {run.isError && <ErrorState error={run.error} />}
        <div className="evaluation-actions">
          <h3>Run history</h3>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => void history.refetch()}
            disabled={history.isFetching}
          >
            Refresh runs
          </button>
        </div>
        {history.isPending ? (
          <LoadingState label="Loading evaluation runs" />
        ) : history.isError ? (
          <ErrorState error={history.error} />
        ) : !active ? (
          <EmptyState
            title="No evaluation runs"
            description="Results are saved when an editor runs this set."
          />
        ) : (
          <>
            <label className="form-field">
              <span>Saved run</span>
              <select
                value={active.id}
                onChange={(event) => setInspect(event.target.value)}
              >
                {(history.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {stamp.format(new Date(item.created_at))} UTC ·{" "}
                    {item.strategy} · k={item.top_k} · {item.status}
                  </option>
                ))}
              </select>
            </label>
            <RunResults key={active.id} run={active} />
          </>
        )}
      </div>
    </section>
  );
}

const percent = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${(value * 100).toFixed(1)}%`
    : "Not measured";
function RunResults({ run }: { run: RAGEvaluationRun }) {
  return (
    <>
      <p className="evaluation-state" role="status">
        Run status: {run.status} · {run.strategy} · k={run.top_k}
      </p>
      {run.status === "completed" ? (
        <dl className="evaluation-metrics">
          <div>
            <dt>Precision@k</dt>
            <dd>{percent(run.metrics.precision_at_k)}</dd>
          </div>
          <div>
            <dt>Recall@k</dt>
            <dd>{percent(run.metrics.recall_at_k)}</dd>
          </div>
          <div>
            <dt>Mean reciprocal rank</dt>
            <dd>
              {typeof run.metrics.mean_reciprocal_rank === "number"
                ? run.metrics.mean_reciprocal_rank.toFixed(3)
                : "Not measured"}
            </dd>
          </div>
        </dl>
      ) : (
        <p>
          {run.status === "failed"
            ? "Retrieval failed before final metrics could be calculated."
            : "Final metrics are not available yet."}
        </p>
      )}
      {run.results.length > 0 && (
        <details>
          <summary>Case results ({run.results.length})</summary>
          <ol>
            {run.results.map((item, index) => (
              <li key={index}>
                <p>
                  {typeof item.query === "string"
                    ? item.query
                    : `Case ${index + 1}`}
                </p>
                <small>
                  {Array.isArray(item.retrieved_document_ids)
                    ? item.retrieved_document_ids.length
                    : 0}{" "}
                  retrieved ·{" "}
                  {Array.isArray(item.expected_document_ids)
                    ? item.expected_document_ids.length
                    : 0}{" "}
                  expected
                </small>
                {Array.isArray(item.retrieved_document_ids) &&
                  item.retrieved_document_ids.length > 0 && (
                    <ul>
                      {item.retrieved_document_ids
                        .filter((id): id is string => typeof id === "string")
                        .map((id) => (
                          <li key={id}>
                            <code>{id}</code>
                          </li>
                        ))}
                    </ul>
                  )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
