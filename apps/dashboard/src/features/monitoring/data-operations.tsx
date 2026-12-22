import { Section } from "@/components/ui/page";
import { type MonitoringSummary } from "@/lib/api/client";
import { formatBytes, formatDate } from "@/lib/format";

const records = (count: number | undefined) =>
  count === undefined ? "Not measured" : count.toLocaleString();

function Measures({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="monitoring-ledger">
      {rows.map(([label, value]) => (
        <div key={label} className="monitoring-metric-line">
          <dt>{label}</dt>
          <dd>
            <strong>{value}</strong>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RunStates({ items }: { items: Record<string, number> }) {
  const rows = Object.entries(items).sort(([a], [b]) => a.localeCompare(b));
  return rows.length ? (
    <Measures
      rows={rows.map(([status, count]) => [
        status.replaceAll("_", " "),
        records(count),
      ])}
    />
  ) : (
    <p className="monitoring-section-note">No runs recorded in this window.</p>
  );
}

export function DataOperationsView({
  summary,
}: {
  summary: MonitoringSummary;
}) {
  const { ingestion, processing, catalog, storage } = summary;
  return (
    <>
      <p className="monitoring-footnote">
        {summary.window_start
          ? `Run window: ${formatDate(summary.window_start)} to ${formatDate(summary.observed_at)}.`
          : `Database snapshot: ${formatDate(summary.observed_at)}.`}{" "}
        Run counts use submission time. Catalog and storage are current
        snapshots.
      </p>
      <div className="monitoring-overview-grid">
        <Section
          title="Ingestion"
          description="Output evidence includes successful runs and batches saved before a run stopped."
        >
          <Measures
            rows={[
              ["Ingestion runs", records(ingestion.run_count)],
              [
                "Runs reporting ingestion output",
                records(ingestion.runs_with_output_evidence),
              ],
              [
                "Records extracted",
                records(
                  ingestion.runs_with_output_evidence
                    ? ingestion.records_extracted
                    : undefined,
                ),
              ],
              [
                "Batches written",
                records(
                  ingestion.runs_with_output_evidence
                    ? ingestion.batches_written
                    : undefined,
                ),
              ],
            ]}
          />
          <RunStates items={ingestion.by_status} />
        </Section>
        <Section
          title="Processing"
          description="Input is recorded at submission. Valid and quarantined totals come only from completed processing runs."
        >
          <Measures
            rows={[
              ["Processing runs", records(processing.run_count)],
              [
                "Completed processing outputs",
                records(processing.completed_output_runs),
              ],
              [
                "Submitted records",
                records(
                  processing.run_count ? processing.input_records : undefined,
                ),
              ],
              [
                "Valid records",
                records(
                  processing.completed_output_runs
                    ? processing.completed_valid_records
                    : undefined,
                ),
              ],
              [
                "Quarantined records",
                records(
                  processing.completed_output_runs
                    ? processing.completed_quarantined_records
                    : undefined,
                ),
              ],
            ]}
          />
          <RunStates items={processing.by_status} />
        </Section>
        <Section
          title="Current storage and catalog"
          description="Recorded database objects and sizes, not a storage-provider usage probe."
        >
          <Measures
            rows={[
              ["Catalogued objects", records(storage.catalogued_objects)],
              ["Recorded bytes", formatBytes(storage.catalogued_bytes)],
              ["Datasets", records(catalog.datasets)],
              ["Classified fields", records(catalog.classified_fields)],
            ]}
          />
        </Section>
        <Section
          title="Schema changes"
          description="Schema events recorded in the selected window."
        >
          <Measures
            rows={[
              ["Recorded schema changes", records(catalog.schema_changes)],
            ]}
          />
        </Section>
      </div>
    </>
  );
}
