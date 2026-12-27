"use client";

import { useQuery } from "@tanstack/react-query";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  AccessDenied,
} from "@/components/ui/feedback";
import { Page, PageHeader, Section } from "@/components/ui/page";
import { StatusBadge } from "@/components/ui/status-badge";
import { api } from "@/lib/api/client";
import { useWorkspaceScope } from "./hooks";
import "./embedding-usage-page.css";

const count = new Intl.NumberFormat();
const dollars = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  currencyDisplay: "code",
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});
const utcDate = new Intl.DateTimeFormat(undefined, {
  timeZone: "UTC",
  dateStyle: "medium",
  timeStyle: "short",
});
function date(value: string) {
  return utcDate.format(new Date(value));
}
function money(micros: number) {
  return dollars.format(micros / 1e6);
}
const status: Record<string, string> = {
  completed: "Completed",
  reserved: "Reserved",
  unknown: "Outcome unknown",
};

function WorkspaceUsage({ workspaceId }: { workspaceId: string }) {
  const query = useQuery({
    queryKey: ["workspace", workspaceId, "embedding-usage"],
    queryFn: ({ signal }) => api.workspaceEmbeddingUsage(workspaceId, signal),
  });
  return (
    <Page>
      <PageHeader
        title="Embedding usage"
        description="Review the estimates Core tracks for this workspace. These records are not invoices or provider-reported charges."
      />
      {query.isPending ? (
        <LoadingState label="Loading workspace embedding usage" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <Section title="Month to date">
            <p className="usage-note">
              {date(query.data.period_start)} to {date(query.data.as_of)} UTC
            </p>
            <dl className="usage-metrics">
              <div>
                <dt>Estimated input tokens</dt>
                <dd>
                  {query.data.totals.estimated_tokens === null
                    ? "Not recorded"
                    : count.format(query.data.totals.estimated_tokens)}
                </dd>
                <p className="usage-note">
                  Monthly quota: {count.format(query.data.quota.tokens_limit)}{" "}
                  tokens
                </p>
              </div>
              <div>
                <dt>Estimated cost</dt>
                <dd>
                  {query.data.totals.estimated_cost_micros === null
                    ? "Not recorded"
                    : money(query.data.totals.estimated_cost_micros)}
                </dd>
                <p className="usage-note">
                  Monthly budget: {money(query.data.quota.budget_micros)}
                </p>
              </div>
              <div>
                <dt>Quota ledger records</dt>
                <dd>{count.format(query.data.totals.records)}</dd>
                <p className="usage-note">
                  {count.format(query.data.totals.completed)} completed ·{" "}
                  {count.format(query.data.totals.reserved)} reserved ·{" "}
                  {count.format(query.data.totals.unknown)} outcome unknown
                </p>
              </div>
            </dl>
            <p className="usage-note">
              Reservations and unknown outcomes count toward quota. A recorded
              zero cost does not prove a provider charged nothing.
            </p>
          </Section>
          <Section title="Recent ledger records">
            {query.data.items.length ? (
              <>
                <p className="usage-note">
                  Newest {count.format(query.data.items.length)} of{" "}
                  {count.format(query.data.totals.records)} this month.
                </p>
                <ul className="usage-entries">
                  {query.data.items.map((row) => (
                    <li key={row.id}>
                      <div>
                        <h3>{row.model}</h3>
                        <p className="usage-note">
                          {row.provider} · {date(row.recorded_at)} UTC
                        </p>
                      </div>
                      <div>
                        <StatusBadge
                          status={status[row.status] ?? "Unrecognized"}
                        />
                      </div>
                      <div>
                        <span>
                          {count.format(row.estimated_tokens)} estimated tokens
                        </span>
                        <span>
                          {money(row.estimated_cost_micros)} estimated
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState
                title="No usage recorded this month"
                description="There are no embedding estimates recorded for this UTC month."
              />
            )}
          </Section>
        </>
      )}
    </Page>
  );
}

export function EmbeddingUsagePage({
  workspaceSlug,
}: {
  workspaceSlug: string;
}) {
  const { workspace, workspaceQuery, accessQuery, permissions } =
    useWorkspaceScope(workspaceSlug);
  if (workspaceQuery.isPending || (workspace && accessQuery.isPending))
    return (
      <Page>
        <LoadingState label="Loading workspace access" />
      </Page>
    );
  if (workspaceQuery.isError || accessQuery.isError)
    return (
      <Page>
        <ErrorState
          error={workspaceQuery.error ?? accessQuery.error}
          onRetry={() =>
            void (
              workspaceQuery.isError ? workspaceQuery : accessQuery
            ).refetch()
          }
        />
      </Page>
    );
  if (!workspace || !accessQuery.isSuccess || !permissions.has("datasets.read"))
    return (
      <Page>
        <AccessDenied />
      </Page>
    );
  return <WorkspaceUsage key={workspace.id} workspaceId={workspace.id} />;
}
