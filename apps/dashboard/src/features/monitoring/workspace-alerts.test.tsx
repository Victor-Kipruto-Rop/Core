import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceAlerts } from "./workspace-alerts";
import type { MonitoringAlert } from "@/lib/api/client";

const alert: MonitoringAlert = {
  fingerprint: "pipeline_run:one",
  alert_name: "PipelineRunFailed",
  summary: "Synthetic failure",
  resource_id: "one",
  resource_type: "pipeline_run",
  status: "failed",
  created_at: "2026-12-22T12:00:00Z",
  acknowledged: false,
  acknowledged_at: null,
  acknowledgement_note: null,
};
afterEach(cleanup);
it("offers an explicit acknowledgment only to the workspace manager", () => {
  const onAcknowledge = vi.fn();
  const props = {
    alerts: [alert],
    workspaceSlug: "sandbox",
    canOpenRun: false,
    pending: false,
    error: null,
    onAcknowledge,
  };
  const view = render(<WorkspaceAlerts {...props} canAcknowledge={false} />);
  expect(screen.queryByRole("button", { name: "Acknowledge" })).toBeNull();
  view.rerender(<WorkspaceAlerts {...props} canAcknowledge />);
  fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
  expect(onAcknowledge).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox", { name: "Note (optional)" }), {
    target: { value: "Verified locally" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm acknowledgment" }),
  );
  expect(onAcknowledge).toHaveBeenCalledWith(alert, "Verified locally");
});
