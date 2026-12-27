import { expect, it } from "vitest";
import { workspaceNotificationPath } from "./workspace-notification-path";

it("keeps a real workspace resource with its query and does not follow non-workspace destinations", () => {
  expect(
    workspaceNotificationPath(
      "finance",
      "/w/finance/pipelines/run-1?tab=history",
    ),
  ).toBe("/w/finance/pipelines/run-1?tab=history");
  for (const path of [
    "/w/another/pipelines",
    "/w/finance",
    "https://core.invalid/w/finance/pipelines",
    "/w/finance/a/../../another/pipelines",
    "/w/finance/%2e%2e/another/pipelines",
    "/w/finance/%2f/elsewhere",
  ]) {
    expect(workspaceNotificationPath("finance", path)).toBeNull();
  }
});
