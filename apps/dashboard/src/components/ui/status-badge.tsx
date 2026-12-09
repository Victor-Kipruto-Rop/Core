const STATUS_TONES: Record<string, string> = {
  active: "positive",
  healthy: "positive",
  succeeded: "positive",
  success: "positive",
  completed: "positive",
  running: "informational",
  pending: "informational",
  queued: "neutral",
  draft: "neutral",
  inactive: "neutral",
  disabled: "neutral",
  archived: "neutral",
  paused: "warning",
  warning: "warning",
  partial: "warning",
  failed: "negative",
  error: "negative",
  revoked: "negative",
  unhealthy: "negative",
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const value = status?.trim() || "unknown";
  const tone = STATUS_TONES[value.toLowerCase()] ?? "neutral";
  return (
    <span className={`status-badge status-${tone}`}>
      <span aria-hidden="true" className="status-dot" />
      {value.replaceAll("_", " ")}
    </span>
  );
}
