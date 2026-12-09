"use client";

import { useState } from "react";
import {
  ReactFlow,
  addEdge,
  Background,
  Controls,
  MiniMap,
  useEdgesState,
  useNodesState,
  type Connection,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { notify } from "@/lib/notifications";
import { useDemo } from "./store";

const initialNodes: Node[] = [
  {
    id: "source",
    position: { x: 20, y: 110 },
    data: { label: "Source" },
    type: "input",
  },
  {
    id: "storage",
    position: { x: 380, y: 110 },
    data: { label: "Storage" },
    type: "output",
  },
];
const initialEdges = [
  { id: "source-storage", source: "source", target: "storage" },
];
const nodeTypes = [
  "Source",
  "Transform",
  "Validation",
  "Storage",
  "Embedding",
  "Vector index",
  "AI processing",
  "Notification",
];

export function PipelineBuilder() {
  const { upsert } = useDemo();
  const [name, setName] = useState("Untitled pipeline");
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [history, setHistory] = useState<
    Array<{ nodes: Node[]; edges: typeof edges }>
  >([]);
  const saveHistory = () =>
    setHistory((current) => [...current.slice(-19), { nodes, edges }]);
  const addNode = (label: string) => {
    saveHistory();
    const id = crypto.randomUUID();
    setNodes((current) => [
      ...current,
      {
        id,
        position: {
          x: 90 + (current.length % 3) * 150,
          y: 60 + Math.floor(current.length / 3) * 85,
        },
        data: { label },
      },
    ]);
  };
  const onConnect = (connection: Connection) => {
    saveHistory();
    setEdges((current) => addEdge(connection, current));
  };
  const removeSelected = () => {
    saveHistory();
    const selected = new Set(
      nodes.filter((node) => node.selected).map((node) => node.id),
    );
    setNodes((current) => current.filter((node) => !selected.has(node.id)));
    setEdges((current) =>
      current.filter(
        (edge) => !selected.has(edge.source) && !selected.has(edge.target),
      ),
    );
  };
  const save = () => {
    if (!name.trim()) {
      notify.warning("Name the pipeline before saving.");
      return;
    }
    if (
      !nodes.some((node) => node.data.label === "Source") ||
      !nodes.some((node) => node.data.label === "Storage")
    ) {
      notify.warning("Add a source and storage node before saving.");
      return;
    }
    if (!edges.length) {
      notify.warning("Connect pipeline nodes before saving.");
      return;
    }
    upsert({
      section: "pipelines",
      name,
      description: nodes.map((node) => String(node.data.label)).join(" → "),
      details: JSON.stringify({ nodes, edges }),
    });
    notify.success("Demonstration pipeline saved.");
  };
  return (
    <section className="demo-panel demo-builder">
      <div className="demo-section-head">
        <div>
          <h2>Visual pipeline builder</h2>
          <p>Drag nodes and connect handles. This flow stays in the browser.</p>
        </div>
        <button className="demo-primary-button" onClick={save}>
          Save graph
        </button>
      </div>
      <label className="demo-builder-name">
        Pipeline name
        <input
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          value={name}
        />
      </label>
      <div className="demo-node-toolbar">
        {nodeTypes.map((label) => (
          <button key={label} onClick={() => addNode(label)}>
            {label} +
          </button>
        ))}
        <button
          disabled={!history.length}
          onClick={() => {
            const previous = history.at(-1);
            if (!previous) return;
            setNodes(previous.nodes);
            setEdges(previous.edges);
            setHistory((current) => current.slice(0, -1));
          }}
        >
          Undo
        </button>
        <button
          disabled={!nodes.some((node) => node.selected)}
          onClick={removeSelected}
        >
          Remove selected
        </button>
      </div>
      <div aria-label="Interactive pipeline canvas" className="demo-flow">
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
    </section>
  );
}
