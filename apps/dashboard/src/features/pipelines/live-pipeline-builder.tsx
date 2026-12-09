"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ReactFlow,
  addEdge,
  Background,
  Controls,
  MiniMap,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useState } from "react";
import { api } from "@/lib/api/client";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";

type TaskData = {
  label: string;
  taskType: string;
  sourceId?: string;
  eventType?: string;
  conditionFromTask?: string;
  conditionOutput?: string;
  conditionOperator?: string;
  conditionRight?: string;
};
type TaskNode = Node<TaskData>;
const initialNodes: TaskNode[] = [
  {
    id: "start",
    type: "input",
    position: { x: 20, y: 110 },
    data: { label: "Start", taskType: "control.start" },
  },
  {
    id: "end",
    type: "output",
    position: { x: 380, y: 110 },
    data: { label: "End", taskType: "control.end" },
  },
];
const initialEdges: Edge[] = [
  { id: "start-end", source: "start", target: "end" },
];
const availableTasks = [
  { label: "Condition", type: "control.condition" },
  { label: "Join", type: "control.join" },
  { label: "Fail", type: "control.fail" },
  { label: "Extract source", type: "source.extract" },
  { label: "Test connection", type: "source.test_connection" },
  { label: "Discover schema", type: "source.discover_schema" },
  { label: "Verify manifest", type: "storage.verify_manifest" },
  { label: "Verify checksum", type: "storage.verify_checksum" },
  { label: "Inspect object", type: "storage.inspect_object" },
  { label: "Emit event", type: "event.emit" },
] as const;

export function LivePipelineBuilder({
  workspaceId,
  canReadSources,
  pending,
  onSave,
  onClose,
}: {
  workspaceId: string;
  canReadSources: boolean;
  pending: boolean;
  onSave: (definition: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const sourcesQuery = useQuery({
    queryKey: queryKeys.dataSources(workspaceId, 1),
    queryFn: ({ signal }) => api.dataSources(workspaceId, 1, signal),
    enabled: canReadSources,
  });
  const [nodes, setNodes, onNodesChange] =
    useNodesState<TaskNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [history, setHistory] = useState<
    Array<{ nodes: TaskNode[]; edges: Edge[] }>
  >([]);
  const selected = nodes.find((node) => node.selected);
  const snapshot = () =>
    setHistory((current) => [...current.slice(-19), { nodes, edges }]);
  const addNode = (task: (typeof availableTasks)[number]) => {
    snapshot();
    setNodes((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        position: {
          x: 120 + (current.length % 3) * 110,
          y: 60 + Math.floor(current.length / 3) * 95,
        },
        data: {
          label: task.label,
          taskType: task.type,
          ...(task.type === "control.condition"
            ? {
                conditionOperator: "greater_than",
                conditionRight: "0",
              }
            : {}),
        },
      },
    ]);
  };
  const onConnect = (connection: Connection) => {
    snapshot();
    const source = nodes.find((node) => node.id === connection.source);
    if (source?.data.taskType === "control.condition") {
      const branch = edges.some(
        (edge) =>
          edge.source === connection.source && edge.data?.branch === "true",
      )
        ? "false"
        : "true";
      setEdges((current) =>
        addEdge({ ...connection, label: branch, data: { branch } }, current),
      );
      return;
    }
    setEdges((current) => addEdge(connection, current));
  };
  const save = () => {
    const unconfigured = nodes.find(
      (node) => node.data.taskType.startsWith("source.") && !node.data.sourceId,
    );
    if (unconfigured) {
      notify.warning("Choose a data source for each source task.");
      return;
    }
    if (
      nodes.some(
        (node) =>
          node.data.taskType === "event.emit" &&
          !/^[a-z][a-z0-9._-]{0,99}$/.test(node.data.eventType ?? ""),
      )
    ) {
      notify.warning("Enter a lowercase event type for each event task.");
      return;
    }
    const invalidCondition = nodes.find((node) => {
      if (node.data.taskType !== "control.condition") return false;
      const config = node.data;
      const hasReference = config.conditionFromTask && config.conditionOutput;
      const hasBranchEdges = edges.some((edge) => edge.source === node.id);
      return !hasReference || !hasBranchEdges;
    });
    if (invalidCondition) {
      notify.warning(
        "Configure each condition output and connect at least one branch.",
      );
      return;
    }
    const conditionRight = new Map<string, unknown>();
    for (const node of nodes) {
      if (
        node.data.taskType !== "control.condition" ||
        ["is_present", "is_absent"].includes(
          node.data.conditionOperator ?? "equals",
        )
      ) {
        continue;
      }
      try {
        const value = JSON.parse(node.data.conditionRight ?? "0") as unknown;
        if (
          value !== null &&
          (!["string", "number", "boolean"].includes(typeof value) ||
            (typeof value === "number" && !Number.isFinite(value)))
        ) {
          notify.warning("Condition values must be JSON scalars.");
          return;
        }
        conditionRight.set(node.id, value);
      } catch {
        notify.warning("Enter a valid JSON scalar for each condition value.");
        return;
      }
    }
    if (edges.length === 0) {
      notify.warning("Connect the pipeline nodes before saving.");
      return;
    }
    onSave({
      schema_version: 1,
      nodes: nodes.map((node) => ({
        id: node.id,
        type: node.data.taskType,
        config:
          node.data.taskType === "control.condition"
            ? {
                operator: node.data.conditionOperator ?? "equals",
                left: {
                  from_task: node.data.conditionFromTask,
                  output: node.data.conditionOutput,
                },
                ...(conditionRight.has(node.id)
                  ? { right: conditionRight.get(node.id) }
                  : {}),
              }
            : node.data.sourceId
              ? { source_id: node.data.sourceId }
              : node.data.eventType
                ? { event_type: node.data.eventType }
                : {},
      })),
      edges: edges.map((edge) => ({
        source: edge.source,
        target: edge.target,
        ...(typeof edge.data?.branch === "string"
          ? { branch: edge.data.branch }
          : {}),
      })),
    });
  };
  return (
    <section className="live-builder" aria-label="Visual pipeline builder">
      <div className="live-builder-heading">
        <div>
          <h2>Visual pipeline builder</h2>
          <p>
            Create a new version with supported tasks. The API validates the
            graph before publishing.
          </p>
        </div>
        <div className="page-actions">
          <button
            className="button button-secondary"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
          <button
            className="button button-primary"
            disabled={pending}
            onClick={save}
            type="button"
          >
            {pending ? "Saving…" : "Save version"}
          </button>
        </div>
      </div>
      <div className="live-builder-tools">
        {availableTasks.map((task) => (
          <button
            className="button button-secondary button-small"
            disabled={
              task.type.startsWith("source.") &&
              (!canReadSources ||
                sourcesQuery.isPending ||
                sourcesQuery.isError)
            }
            key={task.type}
            onClick={() => addNode(task)}
            type="button"
          >
            {task.label} +
          </button>
        ))}
        <button
          className="button button-secondary button-small"
          disabled={history.length === 0}
          onClick={() => {
            const previous = history.at(-1);
            if (!previous) return;
            setNodes(previous.nodes);
            setEdges(previous.edges);
            setHistory((current) => current.slice(0, -1));
          }}
          type="button"
        >
          Undo
        </button>
        <button
          className="button button-secondary button-small"
          disabled={
            !selected || selected.id === "start" || selected.id === "end"
          }
          onClick={() => {
            if (!selected) return;
            snapshot();
            setNodes((current) =>
              current.filter((node) => node.id !== selected.id),
            );
            setEdges((current) =>
              current.filter(
                (edge) =>
                  edge.source !== selected.id && edge.target !== selected.id,
              ),
            );
          }}
          type="button"
        >
          Remove selected
        </button>
      </div>
      <div className="live-builder-layout">
        <div
          className="live-builder-flow"
          aria-label="Interactive pipeline canvas"
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            fitView
          >
            <Background />
            <Controls />
            <MiniMap pannable zoomable />
          </ReactFlow>
        </div>
        <aside className="live-builder-inspector">
          <h3>Task details</h3>
          {!selected ? (
            <p>Select a node to inspect its task.</p>
          ) : (
            <>
              <strong>{selected.data.label}</strong>
              <code>{selected.data.taskType}</code>
              {selected.data.taskType.startsWith("source.") && (
                <label>
                  Data source
                  <select
                    aria-label="Task data source"
                    value={selected.data.sourceId ?? ""}
                    onChange={(event) =>
                      setNodes((current) =>
                        current.map((node) =>
                          node.id === selected.id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  sourceId: event.target.value,
                                },
                              }
                            : node,
                        ),
                      )
                    }
                  >
                    <option value="">Choose source</option>
                    {sourcesQuery.data?.data.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {selected.data.taskType === "event.emit" && (
                <label>
                  Event type
                  <input
                    aria-label="Task event type"
                    maxLength={100}
                    placeholder="pipeline.completed"
                    value={selected.data.eventType ?? ""}
                    onChange={(event) =>
                      setNodes((current) =>
                        current.map((node) =>
                          node.id === selected.id
                            ? {
                                ...node,
                                data: {
                                  ...node.data,
                                  eventType: event.target.value,
                                },
                              }
                            : node,
                        ),
                      )
                    }
                  />
                </label>
              )}
              {selected.data.taskType === "control.condition" && (
                <>
                  <label>
                    Upstream task
                    <select
                      aria-label="Condition upstream task"
                      value={selected.data.conditionFromTask ?? ""}
                      onChange={(event) =>
                        setNodes((current) =>
                          current.map((node) =>
                            node.id === selected.id
                              ? {
                                  ...node,
                                  data: {
                                    ...node.data,
                                    conditionFromTask: event.target.value,
                                  },
                                }
                              : node,
                          ),
                        )
                      }
                    >
                      <option value="">Choose task</option>
                      {nodes
                        .filter(
                          (node) =>
                            node.id !== selected.id &&
                            edges.some(
                              (edge) =>
                                edge.source === node.id &&
                                edge.target === selected.id,
                            ),
                        )
                        .map((node) => (
                          <option key={node.id} value={node.id}>
                            {node.data.label} ({node.id})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Output name
                    <input
                      aria-label="Condition output name"
                      onChange={(event) =>
                        setNodes((current) =>
                          current.map((node) =>
                            node.id === selected.id
                              ? {
                                  ...node,
                                  data: {
                                    ...node.data,
                                    conditionOutput: event.target.value,
                                  },
                                }
                              : node,
                          ),
                        )
                      }
                      value={selected.data.conditionOutput ?? ""}
                    />
                  </label>
                  <label>
                    Comparison
                    <select
                      aria-label="Condition comparison"
                      onChange={(event) =>
                        setNodes((current) =>
                          current.map((node) =>
                            node.id === selected.id
                              ? {
                                  ...node,
                                  data: {
                                    ...node.data,
                                    conditionOperator: event.target.value,
                                  },
                                }
                              : node,
                          ),
                        )
                      }
                      value={selected.data.conditionOperator ?? "equals"}
                    >
                      <option value="equals">Equals</option>
                      <option value="not_equals">Does not equal</option>
                      <option value="greater_than">Greater than</option>
                      <option value="greater_than_or_equal">
                        Greater than or equal
                      </option>
                      <option value="less_than">Less than</option>
                      <option value="less_than_or_equal">
                        Less than or equal
                      </option>
                      <option value="contains">Contains</option>
                      <option value="is_present">Is present</option>
                      <option value="is_absent">Is absent</option>
                    </select>
                  </label>
                  {!["is_present", "is_absent"].includes(
                    selected.data.conditionOperator ?? "equals",
                  ) && (
                    <label>
                      Compare to (JSON value)
                      <input
                        aria-label="Condition comparison value"
                        onChange={(event) =>
                          setNodes((current) =>
                            current.map((node) =>
                              node.id === selected.id
                                ? {
                                    ...node,
                                    data: {
                                      ...node.data,
                                      conditionRight: event.target.value,
                                    },
                                  }
                                : node,
                            ),
                          )
                        }
                        value={selected.data.conditionRight ?? "0"}
                      />
                    </label>
                  )}
                  <p>New outgoing edges alternate true then false.</p>
                </>
              )}
            </>
          )}
          {sourcesQuery.isError && canReadSources && (
            <p role="alert">
              Data sources could not be loaded. Retry from the data sources
              page.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
