import { describe, expect, it } from "vitest";
import {
  activeNavigationPath,
  dashboardNavigation,
  visibleNavigation,
} from "./capabilities";

function paths(groups: ReturnType<typeof visibleNavigation>) {
  return groups.flatMap((group) => group.entries.map((entry) => entry.path));
}

describe("dashboard navigation capabilities", () => {
  it("only exposes available routes when the workspace permission is present", () => {
    const allowed = paths(
      visibleNavigation(new Set(["workspace.read", "datasets.read"]), false),
    );

    expect(allowed).toContain("overview");
    expect(allowed).toContain("datasets");
    expect(allowed).toContain("data-catalog");
    expect(allowed).toContain("data-catalog/glossary");
    expect(allowed).toContain("processing");
    expect(allowed).not.toContain("pipelines");
    expect(allowed).not.toContain("audit-logs");
    expect(allowed).not.toContain("storage");
  });

  it("never advertises a module the current role cannot access", () => {
    const allowed = paths(visibleNavigation(new Set(["workspace.read"])));
    expect(allowed).not.toContain("ai-playground");
    expect(allowed).not.toContain("api-keys");
    expect(allowed).not.toContain("data-catalog");
    expect(allowed).not.toContain("service-accounts");
    expect(allowed).toContain("roles");
    expect(
      dashboardNavigation
        .flatMap((group) => group.entries)
        .every((item) => item.state === "available"),
    ).toBe(true);
  });

  it("prioritizes the deepest matching link and keeps old RAG URLs highlighted", () => {
    const groups = visibleNavigation(
      new Set(["workspace.read", "datasets.read", "monitoring.read"]),
      false,
      true,
    );
    expect(paths(groups)).not.toContain("onboarding");
    expect(activeNavigationPath("monitoring/services", groups)).toBe(
      "monitoring/services",
    );
    expect(activeNavigationPath("data-catalog/glossary", groups)).toBe(
      "data-catalog/glossary",
    );
    expect(activeNavigationPath("datasets/123", groups)).toBe("datasets");
    expect(activeNavigationPath("rag", groups)).toBe("ai-playground");
  });

  it("shows Cloud storage only to members with its read permission", () => {
    const allowed = paths(
      visibleNavigation(
        new Set(["workspace.read", "storage.connections.read"]),
        false,
      ),
    );
    expect(allowed).toContain("storage");
  });
});
