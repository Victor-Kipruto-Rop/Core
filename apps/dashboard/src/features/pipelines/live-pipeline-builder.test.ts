import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDraftDefinition,
  buildDefinition,
  parseDefinition,
  type TaskNode,
  wouldCreateCycle,
} from "./live-pipeline-builder";
import type { PipelineTaskType } from "@/lib/api/client";
import { notify } from "@/lib/notifications";

vi.mock("@/lib/notifications", () => ({
  notify: { warning: vi.fn() },
}));

const taskTypes: PipelineTaskType[] = [
  {
    key: "source.extract",
    label: "Extract source",
    category: "source",
    description: "Extract source data.",
    required_config: ["source_id"],
  },
  {
    key: "transform.map",
    label: "Transform records",
    category: "transform",
    description: "Transform records.",
    required_config: ["operations"],
  },
];

function node(
  id: string,
  taskType: string,
  data: Partial<TaskNode["data"]> = {},
): TaskNode {
  return {
    id,
    position: { x: 120, y: 80 },
    data: {
      label: taskType,
      taskType,
      configJson: "{}",
      ...data,
    },
  };
}

describe("pipeline graph editor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("serializes configured tasks and canvas positions into the saved definition", () => {
    const definition = buildDefinition(
      [
        node("source", "source.extract", { sourceId: "source-1" }),
        node("map", "transform.map", {
          configJson: JSON.stringify({
            operations: [{ op: "rename", from: "raw", to: "clean" }],
          }),
        }),
      ],
      [{ id: "edge-1", source: "source", target: "map" }],
      taskTypes,
    );

    expect(definition).toEqual({
      schema_version: 1,
      nodes: [
        {
          id: "source",
          type: "source.extract",
          config: { source_id: "source-1" },
          position: { x: 120, y: 80 },
        },
        {
          id: "map",
          type: "transform.map",
          config: {
            operations: [{ op: "rename", from: "raw", to: "clean" }],
          },
          position: { x: 120, y: 80 },
        },
      ],
      edges: [{ source: "source", target: "map" }],
    });
  });

  it("restores saved node positions and branch labels", () => {
    const graph = parseDefinition({
      nodes: [
        {
          id: "condition",
          type: "control.condition",
          config: {
            operator: "equals",
            left: { from_task: "source", output: "count" },
            right: 1,
          },
          position: { x: 250, y: 90 },
        },
      ],
      edges: [{ source: "condition", target: "done", branch: "true" }],
    });

    expect(graph.nodes[0]?.position).toEqual({ x: 250, y: 90 });
    expect(graph.nodes[0]?.data.conditionFromTask).toBe("source");
    expect(graph.edges[0]?.data?.branch).toBe("true");
  });

  it("serializes incomplete drafts but pauses when JSON configuration is invalid", () => {
    expect(
      buildDraftDefinition(
        [node("source", "source.extract")],
        [{ id: "edge-1", source: "start", target: "source" }],
      ),
    ).toEqual({
      schema_version: 1,
      nodes: [
        {
          id: "source",
          type: "source.extract",
          config: {},
          position: { x: 120, y: 80 },
        },
      ],
      edges: [{ source: "start", target: "source" }],
    });
    expect(
      buildDraftDefinition(
        [node("map", "transform.map", { configJson: "{" })],
        [],
      ),
    ).toBeNull();
    expect(
      buildDraftDefinition(
        [
          node("condition", "control.condition", {
            conditionOperator: "is_present",
            conditionRight: "not-json",
          }),
        ],
        [],
      )?.nodes,
    ).toEqual([
      {
        id: "condition",
        type: "control.condition",
        config: {
          operator: "is_present",
          left: { from_task: "", output: "" },
        },
        position: { x: 120, y: 80 },
      },
    ]);
  });

  it("rejects empty required processing configuration and circular edges", () => {
    const invalid = buildDefinition(
      [node("map", "transform.map", { configJson: '{"operations":[]}' })],
      [],
      taskTypes,
    );
    expect(invalid).toBeNull();
    expect(notify.warning).toHaveBeenCalledWith(
      "Transform records requires operations.",
    );

    const edges = [
      { id: "ab", source: "a", target: "b" },
      { id: "bc", source: "b", target: "c" },
    ];
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "a", "c")).toBe(false);
  });
});
