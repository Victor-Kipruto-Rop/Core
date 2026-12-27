"use client";

import { ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { api, type KnowledgeBase, type RAGEvidence } from "@/lib/api/client";
import { KnowledgeWorkspacePicker } from "../knowledge/knowledge-workspace-picker";
import "./ai-playground.css";

export function AIPlayground({ workspaceSlug }: { workspaceSlug: string }) {
  return (
    <KnowledgeWorkspacePicker
      workspaceSlug={workspaceSlug}
      title="AI playground"
      description="Inspect what Core finds in your indexed documents before asking a model to generate an answer."
      scopeNote="Search is limited to documents you can access."
      render={({ id, base, selected }) => (
        <EvidenceWorkbench
          key={selected?.id ?? "none"}
          workspaceId={id}
          base={base}
          selected={selected}
        />
      )}
    />
  );
}

type Strategy = "keyword" | "semantic" | "hybrid";
const strategies: Record<Strategy, string> = {
  keyword: "Keyword only",
  semantic: "Semantic",
  hybrid: "Hybrid",
};

function EvidenceWorkbench({
  workspaceId,
  base,
  selected,
}: {
  workspaceId: string;
  base: string;
  selected: KnowledgeBase | null;
}) {
  const [query, setQuery] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("keyword");
  const [limit, setLimit] = useState("8");
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "error"; error: unknown }
    | {
        kind: "result";
        query: string;
        strategy: Strategy;
        items: RAGEvidence[];
      }
  >({ kind: "idle" });

  useEffect(() => () => controller.current?.abort(), []);

  const active = selected?.status === "active";
  const canSubmit =
    active &&
    query.trim() &&
    /^[1-9]\d?$/.test(limit) &&
    Number(limit) <= 50 &&
    state.kind !== "loading" &&
    !(
      strategy !== "keyword" &&
      selected.provider === "openai" &&
      !selected.external_embedding_authorized
    );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selected || controller.current) return;
    const current = new AbortController();
    controller.current = current;
    const submitted = query.trim();
    setState({ kind: "loading" });
    try {
      const result = await api.retrieveRagEvidence(
        workspaceId,
        {
          query: submitted,
          strategy,
          knowledge_base_ids: [selected.id],
          top_k: Number(limit),
          semantic_min_score: null,
        },
        current.signal,
      );
      if (!current.signal.aborted)
        setState({
          kind: "result",
          query: submitted,
          strategy,
          items: result.items,
        });
    } catch (error) {
      if (!current.signal.aborted) setState({ kind: "error", error });
    } finally {
      if (controller.current === current) controller.current = null;
    }
  }

  return (
    <>
      <aside className="playground-generation">
        <div>
          <h2>Generate a grounded answer</h2>
          <p>
            Answer generation is separate. Workspaces that require a connected
            model can still search here without one.
          </p>
        </div>
        <Link
          href={`${base}/ai-playground?mode=answer`}
          className="button button-secondary"
        >
          Open answer tools <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </aside>

      <div className="playground-workbench">
        <section
          className="dataset-panel"
          aria-labelledby="playground-query-title"
        >
          <header className="dataset-toolbar">
            <div>
              <h2 id="playground-query-title">Retrieval query</h2>
              <p>Search for source excerpts without generating a reply.</p>
            </div>
          </header>
          {!active ? (
            <EmptyState
              title={
                selected
                  ? "Knowledge base is not active"
                  : "Select a knowledge base"
              }
              description="Choose an active knowledge base to search its indexed content."
            />
          ) : (
            <form className="playground-form" onSubmit={submit}>
              <label className="form-field">
                <span>Search query</span>
                <textarea
                  maxLength={4000}
                  onChange={(event) => setQuery(event.target.value)}
                  required
                  rows={4}
                  value={query}
                />
              </label>
              <label className="form-field">
                <span>Search strategy</span>
                <select
                  aria-describedby="playground-strategy-help"
                  value={strategy}
                  onChange={(event) =>
                    setStrategy(event.target.value as Strategy)
                  }
                >
                  {Object.entries(strategies).map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <p id="playground-strategy-help">
                {strategy === "keyword"
                  ? "Keyword search uses indexed text, not a model."
                  : selected.provider === "openai" &&
                      !selected.external_embedding_authorized
                    ? "External query embeddings are not authorized for this knowledge base. Use Keyword only."
                    : `This strategy sends the query to the knowledge base’s embedding service (${selected.provider}). It does not generate an answer.`}
              </p>
              <label className="form-field">
                <span>Maximum results</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={limit}
                  onChange={(event) => setLimit(event.target.value)}
                />
              </label>
              <button
                className="button button-primary"
                type="submit"
                disabled={!canSubmit}
              >
                <Search size={16} aria-hidden="true" /> Search evidence
              </button>
            </form>
          )}
        </section>
        <section
          className="dataset-panel"
          aria-labelledby="playground-results-title"
          aria-busy={state.kind === "loading"}
        >
          <header className="dataset-toolbar">
            <div>
              <h2 id="playground-results-title">Retrieved evidence</h2>
              <p>Ranked excerpts from the selected knowledge base.</p>
            </div>
          </header>
          {state.kind === "idle" && (
            <EmptyState
              title="No search run yet"
              description="Results appear here after you search."
            />
          )}
          {state.kind === "loading" && (
            <LoadingState label="Searching accessible documents" />
          )}
          {state.kind === "error" && <ErrorState error={state.error} />}
          {state.kind === "result" && (
            <>
              <p className="playground-result-summary" role="status">
                {state.items.length}{" "}
                {state.items.length === 1 ? "match" : "matches"} for “
                {state.query}” · {strategies[state.strategy]}
              </p>
              {state.items.length === 0 ? (
                <EmptyState
                  title="No matching evidence"
                  description="Try a different query or choose another active knowledge base."
                />
              ) : (
                <ol className="playground-evidence">
                  {state.items.map((item, index) => (
                    <li key={item.citation_id}>
                      <h3>Result {index + 1}</h3>
                      <p>{item.text}</p>
                      <dl>
                        <div>
                          <dt>Document ID</dt>
                          <dd>{item.source.document_id ?? "Unavailable"}</dd>
                        </div>
                        {typeof item.source.version === "number" && (
                          <div>
                            <dt>Version</dt>
                            <dd>{item.source.version}</dd>
                          </div>
                        )}
                        {typeof item.source.ordinal === "number" && (
                          <div>
                            <dt>Chunk</dt>
                            <dd>{item.source.ordinal + 1}</dd>
                          </div>
                        )}
                        {typeof item.score === "number" &&
                          Number.isFinite(item.score) && (
                            <div>
                              <dt>Rank score</dt>
                              <dd>{item.score.toFixed(3)}</dd>
                            </div>
                          )}
                      </dl>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
