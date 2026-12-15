import { describe, expect, it } from "vitest";
import { visibleNavigation } from "./capabilities";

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
    expect(allowed).toContain("rag");
    expect(allowed).not.toContain("pipelines");
    expect(allowed).not.toContain("audit-logs");
    expect(allowed).not.toContain("storage");
  });

  it("keeps unavailable modules visibly planned without making them navigable", () => {
    const sidebar = paths(visibleNavigation(new Set(["workspace.read"])));
    const commands = paths(
      visibleNavigation(new Set(["workspace.read"]), false),
    );

    expect(sidebar).toContain("onboarding");
    expect(commands).not.toContain("storage");
    expect(commands).not.toContain("rag");
    expect(commands).not.toContain("data-catalog");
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
