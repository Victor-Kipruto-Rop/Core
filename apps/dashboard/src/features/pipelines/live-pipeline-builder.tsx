"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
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
import { Copy, Redo2, Search, Undo2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  api,
  type PipelineDraft,
  type PipelineDraftSavePayload,
  type PipelineTaskType,
} from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { notify } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";

export type TaskData = {
  label: string;
  taskType: string;
  sourceId?: string;
  eventType?: string;
  conditionFromTask?: string;
  conditionOutput?: string;
  conditionOperator?: string;
  conditionRight?: string;
  configJson: string;
};
export type TaskNode = Node<TaskData>;
type BuilderSnapshot = { nodes: TaskNode[]; edges: Edge[] };

const initialNodes: TaskNode[] = [
  {
    id: "start",
    type: "input",
    position: { x: 20, y: 110 },
    data: {
      label: "Start",
      taskType: "control.start",
      configJson: "{}",
    },
  },
  {
    id: "end",
    type: "output",
    position: { x: 380, y: 110 },
    data: {
      label: "End",
      taskType: "control.end",
      configJson: "{}",
    },
  },
];
const initialEdges: Edge[] = [
  { id: "start-end", source: "start", target: "end" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseDefinition(
  definition: Record<string, unknown>,
): BuilderSnapshot {
  const rawNodes = Array.isArray(definition.nodes) ? definition.nodes : [];
  const nodes: TaskNode[] = rawNodes.flatMap((rawNode, index) => {
    if (!isRecord(rawNode) || typeof rawNode.id !== "string") return [];
    const taskType = typeof rawNode.type === "string" ? rawNode.type : "";
    const config = isRecord(rawNode.config) ? rawNode.config : {};
    const rawPosition = isRecord(rawNode.position) ? rawNode.position : {};
    const position = {
      x:
        typeof rawPosition.x === "number" && Number.isFinite(rawPosition.x)
          ? rawPosition.x
          : 80 + (index % 3) * 180,
      y:
        typeof rawPosition.y === "number" && Number.isFinite(rawPosition.y)
          ? rawPosition.y
          : 60 + Math.floor(index / 3) * 120,
    };
    const left = isRecord(config.left) ? config.left : {};
    const label =
      typeof rawNode.label === "string" ? rawNode.label : taskType || "Task";
    return [
      {
        id: rawNode.id,
        type:
          taskType === "control.start"
            ? "input"
            : taskType === "control.end"
              ? "output"
              : undefined,
        position,
        data: {
          label,
          taskType,
          sourceId:
            typeof config.source_id === "string" ? config.source_id : undefined,
          eventType:
            typeof config.event_type === "string"
              ? config.event_type
              : undefined,
          conditionFromTask:
            typeof left.from_task === "string" ? left.from_task : undefined,
          conditionOutput:
            typeof left.output === "string" ? left.output : undefined,
          conditionOperator:
            typeof config.operator === "string" ? config.operator : undefined,
          conditionRight:
            config.right === undefined
              ? undefined
              : JSON.stringify(config.right),
          configJson: JSON.stringify(config, null, 2),
        },
      },
    ];
  });
  const rawEdges = Array.isArray(definition.edges) ? definition.edges : [];
  const edges: Edge[] = rawEdges.flatMap((rawEdge, index) => {
    if (
      !isRecord(rawEdge) ||
      typeof rawEdge.source !== "string" ||
      typeof rawEdge.target !== "string"
    ) {
      return [];
    }
    const branch =
      typeof rawEdge.branch === "string" ? rawEdge.branch : undefined;
    return [
      {
        id: `${rawEdge.source}-${rawEdge.target}-${index}`,
        source: rawEdge.source,
        target: rawEdge.target,
        ...(branch ? { label: branch, data: { branch } } : {}),
      },
    ];
  });
  return nodes.length > 0
    ? { nodes, edges }
    : { nodes: initialNodes, edges: initialEdges };
}

function defaultConfig(taskType: string): Record<string, unknown> {
  switch (taskType) {
    case "control.delay":
      return { seconds: 1 };
    case "control.fail":
      return { message: "Pipeline stopped by a configured failure task." };
    case "event.emit":
      return { event_type: "pipeline.completed", payload: {} };
    case "quality.validate":
      return { rules: [] };
    case "transform.filter":
    case "transform.map":
      return { operations: [] };
    default:
      return {};
  }
}

export function buildDefinition(
  nodes: TaskNode[],
  edges: Edge[],
  taskTypes: PipelineTaskType[],
): Record<string, unknown> | null {
  const definitionNodes: Array<Record<string, unknown>> = [];
  for (const node of nodes) {
    const task = taskTypes.find((item) => item.key === node.data.taskType);
    if (!task) {
      notify.warning(`Task type ${node.data.taskType} is not available.`);
      return null;
    }
    let config: Record<string, unknown>;
    if (node.data.taskType.startsWith("source.")) {
      if (!node.data.sourceId) {
        notify.warning("Choose a data source for each source task.");
        return null;
      }
      config = { source_id: node.data.sourceId };
    } else if (node.data.taskType === "control.condition") {
      if (!node.data.conditionFromTask || !node.data.conditionOutput) {
        notify.warning(
          "Configure the upstream task and output for each condition.",
        );
        return null;
      }
      const operator = node.data.conditionOperator ?? "equals";
      const condition: Record<string, unknown> = {
        operator,
        left: {
          from_task: node.data.conditionFromTask,
          output: node.data.conditionOutput,
        },
      };
      if (!["is_present", "is_absent"].includes(operator)) {
        try {
          const value: unknown = JSON.parse(node.data.conditionRight ?? "0");
          if (
            value !== null &&
            (!["string", "number", "boolean"].includes(typeof value) ||
              (typeof value === "number" && !Number.isFinite(value)))
          ) {
            throw new Error("Condition values must be JSON scalars.");
          }
          condition.right = value;
        } catch {
          notify.warning("Enter a valid JSON scalar for each condition value.");
          return null;
        }
      }
      config = condition;
    } else {
      try {
        const parsed: unknown = JSON.parse(node.data.configJson);
        if (!isRecord(parsed))
          throw new Error("Configuration must be a JSON object.");
        config = parsed;
      } catch {
        notify.warning(
          `Enter valid JSON object configuration for ${node.data.label}.`,
        );
        return null;
      }
    }
    const missingConfig = task.required_config.find((key) => {
      const value = config[key];
      return (
        value === undefined ||
        value === null ||
        value === "" ||
        (Array.isArray(value) && value.length === 0)
      );
    });
    if (missingConfig) {
      notify.warning(`${task.label} requires ${missingConfig}.`);
      return null;
    }
    definitionNodes.push({
      id: node.id,
      type: node.data.taskType,
      config,
      position: node.position,
    });
  }
  if (nodes.length === 0) {
    notify.warning("Add at least one task before saving.");
    return null;
  }
  return {
    schema_version: 1,
    nodes: definitionNodes,
    edges: edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      ...(typeof edge.data?.branch === "string"
        ? { branch: edge.data.branch }
        : {}),
    })),
  };
}

export function buildDraftDefinition(
  nodes: TaskNode[],
  edges: Edge[],
): Record<string, unknown> | null {
  const definitionNodes: Array<Record<string, unknown>> = [];
  for (const node of nodes) {
    let config: Record<string, unknown>;
    if (node.data.taskType.startsWith("source.")) {
      config = node.data.sourceId ? { source_id: node.data.sourceId } : {};
    } else if (node.data.taskType === "control.condition") {
      const operator = node.data.conditionOperator ?? "equals";
      config = {
        operator,
        left: {
          from_task: node.data.conditionFromTask ?? "",
          output: node.data.conditionOutput ?? "",
        },
      };
      if (
        !["is_present", "is_absent"].includes(operator) &&
        node.data.conditionRight !== undefined
      ) {
        try {
          config.right = JSON.parse(node.data.conditionRight) as unknown;
        } catch {
          return null;
        }
      }
    } else {
      try {
        const parsed: unknown = JSON.parse(node.data.configJson);
        if (!isRecord(parsed)) return null;
        config = parsed;
      } catch {
        return null;
      }
    }
    definitionNodes.push({
      id: node.id,
      type: node.data.taskType,
      config,
      position: node.position,
    });
  }
  return {
    schema_version: 1,
    nodes: definitionNodes,
    edges: edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      ...(typeof edge.data?.branch === "string"
        ? { branch: edge.data.branch }
        : {}),
    })),
  };
}

export function wouldCreateCycle(
  edges: Edge[],
  sourceId: string,
  targetId: string,
): boolean {
  const pending = [targetId];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || visited.has(current)) continue;
    if (current === sourceId) return true;
    visited.add(current);
    for (const edge of edges) {
      if (edge.source === current) pending.push(edge.target);
    }
  }
  return sourceId === targetId;
}

export function LivePipelineBuilder({
  pipelineId,
  workspaceId,
  canReadSources,
  pending,
  initialDraft,
  onSave,
  onClose,
}: {
  pipelineId: string;
  workspaceId: string;
  canReadSources: boolean;
  pending: boolean;
  initialDraft: PipelineDraft;
  onSave: (definition: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const sourcesQuery = useQuery({
    queryKey: queryKeys.dataSources(workspaceId, 1),
    queryFn: ({ signal }) => api.dataSources(workspaceId, 1, signal),
    enabled: canReadSources,
  });
  const taskTypesQuery = useQuery({
    queryKey: ["pipeline-task-types", workspaceId],
    queryFn: ({ signal }) => api.pipelineTaskTypes(workspaceId, signal),
  });
  const [draftRevision, setDraftRevision] = useState(initialDraft.revision);
  const [savedSignature, setSavedSignature] = useState("");
  const [nodes, setNodes, onNodesChange] =
    useNodesState<TaskNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
  const [past, setPast] = useState<BuilderSnapshot[]>([]);
  const [future, setFuture] = useState<BuilderSnapshot[]>([]);
  const [search, setSearch] = useState("");
  const [dirty, setDirty] = useState(false);
  const [connectionSource, setConnectionSource] = useState("");
  const [connectionTarget, setConnectionTarget] = useState("");
  const [connectionMessage, setConnectionMessage] = useState("");
  const [connectionHasError, setConnectionHasError] = useState(false);
  const selected = nodes.find((node) => node.selected);
  const draftDefinition = useMemo(
    () => buildDraftDefinition(nodes, edges),
    [edges, nodes],
  );
  const draftSignature = draftDefinition ? JSON.stringify(draftDefinition) : "";
  const saveDraftMutation = useMutation({
    mutationFn: async (
      input: PipelineDraftSavePayload & { signature: string },
    ) => {
      const { signature, ...payload } = input;
      return {
        result: await api.savePipelineDraft(workspaceId, pipelineId, payload),
        signature,
      };
    },
    onSuccess: ({ result, signature }) => {
      setDraftRevision(result.data.revision);
      setSavedSignature(signature);
    },
    onError: (error) => notify.fromError(error),
  });
  const {
    isError: draftSaveFailed,
    isPending: draftSavePending,
    mutate: mutateDraft,
  } = saveDraftMutation;
  const draftRevisionConflict =
    saveDraftMutation.error instanceof ApiError &&
    saveDraftMutation.error.status === 409;
  const tasks = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    return (taskTypesQuery.data ?? []).filter((task) => {
      if (task.key === "control.start" || task.key === "control.end") {
        return false;
      }
      return (
        !normalized ||
        `${task.label} ${task.category} ${task.description} ${task.key}`
          .toLowerCase()
          .includes(normalized)
      );
    });
  }, [search, taskTypesQuery.data]);

  useEffect(() => {
    const snapshot = parseDefinition(initialDraft.definition);
    setNodes(snapshot.nodes);
    setEdges(snapshot.edges);
    setPast([]);
    setFuture([]);
    setDirty(false);
    setDraftRevision(initialDraft.revision);
    const initialGraph = buildDraftDefinition(snapshot.nodes, snapshot.edges);
    setSavedSignature(initialGraph ? JSON.stringify(initialGraph) : "");
  }, [initialDraft, setEdges, setNodes]);

  useEffect(() => {
    if (!dirty || !draftDefinition || !draftSignature) return;
    if (draftSignature === savedSignature) {
      setDirty(false);
      return;
    }
    if (draftSavePending || draftSaveFailed) return;
    const timeout = window.setTimeout(() => {
      mutateDraft({
        definition: draftDefinition,
        expected_revision: draftRevision,
        signature: draftSignature,
      });
    }, 700);
    return () => window.clearTimeout(timeout);
  }, [
    dirty,
    draftDefinition,
    draftRevision,
    draftSignature,
    draftSaveFailed,
    draftSavePending,
    mutateDraft,
    savedSignature,
  ]);

  const saveSnapshot = () => {
    setPast((current) => [...current.slice(-29), { nodes, edges }]);
    setFuture([]);
  };
  const undo = useCallback(() => {
    const previous = past.at(-1);
    if (!previous) return;
    setFuture((current) => [...current, { nodes, edges }]);
    setPast((current) => current.slice(0, -1));
    setNodes(previous.nodes);
    setEdges(previous.edges);
    setDirty(true);
  }, [edges, nodes, past, setEdges, setNodes]);
  const redo = useCallback(() => {
    const next = future.at(-1);
    if (!next) return;
    setPast((current) => [...current, { nodes, edges }]);
    setFuture((current) => current.slice(0, -1));
    setNodes(next.nodes);
    setEdges(next.edges);
    setDirty(true);
  }, [edges, future, nodes, setEdges, setNodes]);
  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "z"
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    }
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [redo, undo]);

  const updateNode = (nodeId: string, updates: Partial<TaskData>) => {
    setNodes((current) =>
      current.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, ...updates } }
          : node,
      ),
    );
    setDirty(true);
  };
  const addNode = (task: PipelineTaskType) => {
    saveSnapshot();
    const id = crypto.randomUUID();
    setNodes((current) => [
      ...current,
      {
        id,
        position: {
          x: 120 + (current.length % 3) * 180,
          y: 60 + Math.floor(current.length / 3) * 120,
        },
        data: {
          label: task.label,
          taskType: task.key,
          sourceId: undefined,
          configJson: JSON.stringify(defaultConfig(task.key), null, 2),
        },
      },
    ]);
    setDirty(true);
  };
  const connectTasks = (connection: Connection): boolean => {
    if (!connection.source || !connection.target) {
      setConnectionMessage("Choose both tasks before connecting them.");
      setConnectionHasError(true);
      return false;
    }
    if (
      edges.some(
        (edge) =>
          edge.source === connection.source &&
          edge.target === connection.target,
      )
    ) {
      setConnectionMessage("Those tasks are already connected.");
      setConnectionHasError(true);
      return false;
    }
    if (wouldCreateCycle(edges, connection.source, connection.target)) {
      const message = "Connections cannot create a circular dependency.";
      setConnectionMessage(message);
      setConnectionHasError(true);
      notify.warning(message);
      return false;
    }
    saveSnapshot();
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
    } else {
      setEdges((current) => addEdge(connection, current));
    }
    setDirty(true);
    setConnectionMessage(
      `Connected ${source?.data.label ?? "task"} to ${nodes.find((node) => node.id === connection.target)?.data.label ?? "task"}.`,
    );
    setConnectionHasError(false);
    return true;
  };
  const onConnect = (connection: Connection) => {
    connectTasks(connection);
  };
  const onAccessibleConnect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    connectTasks({
      source: connectionSource,
      target: connectionTarget,
      sourceHandle: null,
      targetHandle: null,
    });
  };
  const removeSelected = () => {
    const selectedIds = new Set(
      nodes
        .filter(
          (node) =>
            node.selected &&
            node.data.taskType !== "control.start" &&
            node.data.taskType !== "control.end",
        )
        .map((node) => node.id),
    );
    if (selectedIds.size === 0) return;
    saveSnapshot();
    setNodes((current) => current.filter((node) => !selectedIds.has(node.id)));
    setEdges((current) =>
      current.filter(
        (edge) =>
          !selectedIds.has(edge.source) && !selectedIds.has(edge.target),
      ),
    );
    setDirty(true);
  };
  const duplicateSelected = () => {
    if (!selected) return;
    saveSnapshot();
    setNodes((current) => [
      ...current.map((node) => ({ ...node, selected: false })),
      {
        ...selected,
        id: crypto.randomUUID(),
        selected: true,
        position: {
          x: selected.position.x + 48,
          y: selected.position.y + 48,
        },
        data: { ...selected.data },
      },
    ]);
    setDirty(true);
  };
  const save = () => {
    const definition = buildDefinition(nodes, edges, taskTypesQuery.data ?? []);
    if (!definition) return;
    onSave(definition);
  };

  return (
    <section className="live-builder" aria-label="Visual pipeline builder">
      <div className="live-builder-heading">
        <div>
          <h2>Visual pipeline builder</h2>
          <p>
            Add verified tasks, configure workspace resources, and save an
            immutable pipeline version. Draft changes autosave separately.
          </p>
          <p aria-live="polite" role="status">
            {draftSavePending
              ? "Saving draft…"
              : dirty
                ? "Unsaved draft changes"
                : `Draft saved at revision ${draftRevision}`}
          </p>
          {dirty && !draftDefinition && (
            <p role="alert">
              Draft autosave is paused until configuration JSON is valid.
            </p>
          )}
          {draftSaveFailed && (
            <p role="alert">
              {draftRevisionConflict
                ? "Another editor saved a newer draft revision. Your changes remain locally; close and reopen the builder to load the latest draft."
                : "Draft autosave failed. Your changes remain in the editor. "}
              {!draftRevisionConflict && (
                <button
                  className="button button-secondary button-small"
                  onClick={() => {
                    saveDraftMutation.reset();
                    setDirty(true);
                  }}
                  type="button"
                >
                  Retry
                </button>
              )}
            </p>
          )}
        </div>
        <div className="page-actions">
          <button
            className="button button-secondary"
            disabled={draftSavePending}
            onClick={() => {
              if (!dirty || window.confirm("Discard unsaved graph changes?")) {
                onClose();
              }
            }}
            type="button"
          >
            Close
          </button>
          <button
            className="button button-primary"
            disabled={
              pending ||
              dirty ||
              draftSavePending ||
              draftSaveFailed ||
              taskTypesQuery.isPending ||
              taskTypesQuery.isError
            }
            onClick={save}
            type="button"
          >
            {pending ? "Saving…" : "Save version"}
          </button>
        </div>
      </div>
      <div className="live-builder-layout">
        <aside className="live-builder-library" aria-label="Task library">
          <label className="live-builder-search">
            <Search aria-hidden="true" size={16} />
            <span className="sr-only">Search pipeline tasks</span>
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tasks"
              value={search}
            />
          </label>
          {taskTypesQuery.isPending ? (
            <p role="status">Loading verified tasks…</p>
          ) : taskTypesQuery.isError ? (
            <p role="alert">Task catalog could not be loaded.</p>
          ) : tasks.length === 0 ? (
            <p>No verified tasks match this search.</p>
          ) : (
            <ul className="live-builder-task-list">
              {tasks.map((task) => (
                <li key={task.key}>
                  <button
                    className="live-builder-task"
                    disabled={
                      task.key.startsWith("source.") &&
                      (!canReadSources ||
                        sourcesQuery.isPending ||
                        sourcesQuery.isError)
                    }
                    onClick={() => addNode(task)}
                    type="button"
                  >
                    <strong>{task.label}</strong>
                    <span>{task.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {sourcesQuery.isError && canReadSources && (
            <p role="alert">Data sources could not be loaded.</p>
          )}
        </aside>
        <div className="live-builder-canvas-layout">
          <div className="live-builder-tools">
            <button
              aria-label="Undo"
              className="button button-secondary button-small"
              disabled={past.length === 0}
              onClick={undo}
              title="Undo (Ctrl/Cmd+Z)"
              type="button"
            >
              <Undo2 aria-hidden="true" size={15} /> Undo
            </button>
            <button
              aria-label="Redo"
              className="button button-secondary button-small"
              disabled={future.length === 0}
              onClick={redo}
              title="Redo (Ctrl/Cmd+Shift+Z)"
              type="button"
            >
              <Redo2 aria-hidden="true" size={15} /> Redo
            </button>
            <button
              className="button button-secondary button-small"
              disabled={!selected}
              onClick={duplicateSelected}
              type="button"
            >
              <Copy aria-hidden="true" size={15} /> Duplicate selected
            </button>
            <button
              className="button button-secondary button-small"
              disabled={
                !nodes.some(
                  (node) =>
                    node.selected &&
                    node.data.taskType !== "control.start" &&
                    node.data.taskType !== "control.end",
                )
              }
              onClick={removeSelected}
              type="button"
            >
              Remove selected
            </button>
          </div>
          <form
            className="live-builder-accessible-connect"
            aria-label="Connect tasks without dragging"
            onSubmit={onAccessibleConnect}
          >
            <label>
              Connect from task
              <select
                onChange={(event) => setConnectionSource(event.target.value)}
                value={connectionSource}
              >
                <option value="">Choose a source task</option>
                {nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.data.label} ({node.id})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Connect to task
              <select
                onChange={(event) => setConnectionTarget(event.target.value)}
                value={connectionTarget}
              >
                <option value="">Choose a target task</option>
                {nodes.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.data.label} ({node.id})
                  </option>
                ))}
              </select>
            </label>
            <button className="button button-secondary" type="submit">
              Connect tasks
            </button>
            <p
              aria-atomic="true"
              className={
                !connectionHasError && connectionMessage ? undefined : "sr-only"
              }
              role="status"
            >
              {connectionHasError
                ? "Connection controls ready"
                : connectionMessage || "Connection controls ready"}
            </p>
            <p
              aria-atomic="true"
              className={
                connectionHasError && connectionMessage ? undefined : "sr-only"
              }
              role="alert"
            >
              {connectionHasError ? connectionMessage : ""}
            </p>
          </form>
          <div
            className="live-builder-flow"
            aria-label="Interactive pipeline canvas"
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={(changes) => {
                if (changes.some((change) => change.type === "remove")) {
                  saveSnapshot();
                }
                if (
                  changes.some(
                    (change) =>
                      change.type !== "select" && change.type !== "dimensions",
                  )
                ) {
                  setDirty(true);
                }
                onNodesChange(changes);
              }}
              onEdgesChange={(changes) => {
                if (changes.some((change) => change.type === "remove")) {
                  saveSnapshot();
                  setDirty(true);
                }
                onEdgesChange(changes);
              }}
              onNodeDragStart={saveSnapshot}
              onConnect={onConnect}
              onConnectStart={() => setDirty(true)}
              fitView
              selectionOnDrag
              multiSelectionKeyCode={["Shift", "Meta", "Control"]}
            >
              <Background />
              <Controls />
              <MiniMap nodeColor="var(--color-input)" pannable zoomable />
            </ReactFlow>
          </div>
        </div>
        <aside
          className="live-builder-inspector"
          aria-label="Task configuration"
        >
          <h3>Task configuration</h3>
          {!selected ? (
            <p>Select a task to inspect and configure it.</p>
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
                      updateNode(selected.id, { sourceId: event.target.value })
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
              {selected.data.taskType === "control.condition" ? (
                <>
                  <label>
                    Upstream task
                    <select
                      aria-label="Condition upstream task"
                      value={selected.data.conditionFromTask ?? ""}
                      onChange={(event) =>
                        updateNode(selected.id, {
                          conditionFromTask: event.target.value,
                        })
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
                        updateNode(selected.id, {
                          conditionOutput: event.target.value,
                        })
                      }
                      value={selected.data.conditionOutput ?? ""}
                    />
                  </label>
                  <label>
                    Comparison
                    <select
                      aria-label="Condition comparison"
                      onChange={(event) =>
                        updateNode(selected.id, {
                          conditionOperator: event.target.value,
                        })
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
                          updateNode(selected.id, {
                            conditionRight: event.target.value,
                          })
                        }
                        value={selected.data.conditionRight ?? "0"}
                      />
                    </label>
                  )}
                  <p>Outgoing connections alternate true and false branches.</p>
                </>
              ) : !selected.data.taskType.startsWith("source.") &&
                !["control.start", "control.end", "control.join"].includes(
                  selected.data.taskType,
                ) ? (
                <label>
                  Configuration (JSON)
                  <textarea
                    aria-label="Task configuration JSON"
                    onChange={(event) =>
                      updateNode(selected.id, {
                        configJson: event.target.value,
                      })
                    }
                    rows={12}
                    spellCheck={false}
                    value={selected.data.configJson}
                  />
                </label>
              ) : null}
              {selected.data.taskType.startsWith("source.") &&
                sourcesQuery.isPending && (
                  <p role="status">Loading data sources…</p>
                )}
              {selected.data.taskType.startsWith("source.") &&
                sourcesQuery.isError && (
                  <p role="alert">Data sources could not be loaded.</p>
                )}
            </>
          )}
          <p role="status">
            {dirty ? "Unsaved graph changes" : "Version loaded"}
          </p>
        </aside>
      </div>
    </section>
  );
}
