"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Brain,
  Database,
  FileCode2,
  HardDrive,
  Network,
  Radio,
  Server,
} from "lucide-react";

const sources = [
  {
    id: "database",
    label: "Databases",
    detail: "PostgreSQL · MySQL · MongoDB",
    Icon: Database,
  },
  { id: "api", label: "APIs", detail: "REST · GraphQL", Icon: Network },
  {
    id: "files",
    label: "Files",
    detail: "CSV · JSON · Excel · PDF",
    Icon: FileCode2,
  },
  {
    id: "storage",
    label: "Object storage",
    detail: "S3-compatible",
    Icon: HardDrive,
  },
  {
    id: "events",
    label: "Events",
    detail: "RSS · Webhooks",
    Icon: Radio,
  },
];

const destinations = [
  {
    id: "datasets",
    label: "Processed datasets",
    detail: "Validated outputs",
    Icon: Server,
  },
  {
    id: "exports",
    label: "Exports and analytics",
    detail: "Where configured",
    Icon: Activity,
  },
  {
    id: "retrieval",
    label: "AI + RAG retrieval",
    detail: "Source-backed search",
    Icon: Brain,
  },
];

type FlowConnection = {
  id: string;
  path: string;
};

function createConnectionPath(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
) {
  const controlOffset = Math.max(16, (toX - fromX) * 0.45);
  const point = (value: number) => value.toFixed(1);

  return `M ${point(fromX)} ${point(fromY)} C ${point(fromX + controlOffset)} ${point(fromY)}, ${point(toX - controlOffset)} ${point(toY)}, ${point(toX)} ${point(toY)}`;
}

export function DataFlowVisualization() {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [activeNode, setActiveNode] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 980, height: 424 });
  const [connections, setConnections] = useState<FlowConnection[]>([]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<HTMLButtonElement>(null);
  const nodeRefs = useRef(new Map<string, HTMLButtonElement>());
  const isEngineHighlighted =
    hoveredNode === "engine" || activeNode === "engine";

  useEffect(() => {
    const canvasElement = canvasRef.current;
    const engineElement = engineRef.current;
    if (!canvasElement || !engineElement) return;

    const measureConnections = () => {
      const bounds = canvasElement.getBoundingClientRect();
      const engineBounds = engineElement.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return;

      setCanvasSize({ width: bounds.width, height: bounds.height });
      if (window.matchMedia("(max-width: 680px)").matches) {
        setConnections([]);
        return;
      };

      const nextConnections: FlowConnection[] = [];

      sources.forEach(({ id }, index) => {
        const node = nodeRefs.current.get(`source-${id}`);
        if (!node) return;
        const nodeBounds = node.getBoundingClientRect();
        const targetY =
          engineBounds.top +
          (engineBounds.height * (index + 1)) / (sources.length + 1);
        nextConnections.push({
          id: `source-${id}`,
          path: createConnectionPath(
            nodeBounds.right - bounds.left + 1,
            nodeBounds.top + nodeBounds.height / 2 - bounds.top,
            engineBounds.left - bounds.left,
            targetY - bounds.top,
          ),
        });
      });

      destinations.forEach(({ id }, index) => {
        const node = nodeRefs.current.get(`destination-${id}`);
        if (!node) return;
        const nodeBounds = node.getBoundingClientRect();
        const sourceY =
          engineBounds.top +
          (engineBounds.height * (index + 1)) / (destinations.length + 1);
        nextConnections.push({
          id: `destination-${id}`,
          path: createConnectionPath(
            engineBounds.right - bounds.left,
            sourceY - bounds.top,
            nodeBounds.left - bounds.left - 1,
            nodeBounds.top + nodeBounds.height / 2 - bounds.top,
          ),
        });
      });

      setConnections(nextConnections);
    }

    measureConnections();
    const observer = new ResizeObserver(measureConnections);
    observer.observe(canvasElement);
    observer.observe(engineElement);
    nodeRefs.current.forEach((node) => observer.observe(node));
    window.addEventListener("resize", measureConnections);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureConnections);
    };
  }, []);

  function nodeIsActive(id: string) {
    return hoveredNode === id || activeNode === id || isEngineHighlighted;
  }

  function selectNode(id: string) {
    setActiveNode((current) => (current === id ? null : id));
  }

  return (
    <figure
      aria-label="Data flow from supported sources through the Core processing engine to datasets, exports and retrieval."
      className="home-flow"
    >
      <div className="home-flow-header">
        <div>
          <span aria-hidden="true" className="home-flow-indicator" />
          <span>Unified data flow topology</span>
        </div>
        <div aria-hidden="true" className="home-flow-header-stages">
          <span>Ingestion</span>
          <span>Transform and orchestrate</span>
          <span>Delivery</span>
        </div>
      </div>
      <div className="home-flow-canvas" ref={canvasRef}>
        <svg
          aria-hidden="true"
          className="home-flow-svg"
          preserveAspectRatio="none"
          viewBox={`0 0 ${canvasSize.width} ${canvasSize.height}`}
        >
          {connections.map(({ id, path }, index) => (
            <g key={id}>
              <path
                className={nodeIsActive(id) ? "is-active" : undefined}
                d={path}
              />
              <circle className="home-flow-particle" r="3">
                <animateMotion
                  begin={`${index * 0.24}s`}
                  calcMode="paced"
                  dur={`${3.2 + (index % 4) * 0.3}s`}
                  path={path}
                  repeatCount="indefinite"
                />
              </circle>
            </g>
          ))}
        </svg>

        <div
          aria-label="Data sources"
          className="home-flow-column home-flow-sources"
          role="group"
        >
          <p>Sources</p>
          {sources.map(({ detail, Icon, id, label }) => {
            const nodeId = `source-${id}`;
            return (
              <button
                aria-pressed={activeNode === nodeId}
                className={
                  nodeIsActive(nodeId)
                    ? "home-flow-node is-active"
                    : "home-flow-node"
                }
                key={id}
                onBlur={() => setHoveredNode(null)}
                onClick={() => selectNode(nodeId)}
                onFocus={() => setHoveredNode(nodeId)}
                onMouseEnter={() => setHoveredNode(nodeId)}
                onMouseLeave={() => setHoveredNode(null)}
                ref={(element) => {
                  if (element) nodeRefs.current.set(nodeId, element);
                  else nodeRefs.current.delete(nodeId);
                }}
                type="button"
              >
                <span aria-hidden="true" className="home-flow-node-icon">
                  <Icon size={16} strokeWidth={1.7} />
                </span>
                <span className="home-flow-node-copy">
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
                <span aria-hidden="true" className="home-flow-terminal" />
              </button>
            );
          })}
        </div>

        <button
          aria-label="Core processing engine. Select to highlight all connections."
          aria-pressed={activeNode === "engine"}
          className={`home-flow-engine${isEngineHighlighted ? " is-active" : ""}`}
          onBlur={() => setHoveredNode(null)}
          onClick={() => selectNode("engine")}
          onFocus={() => setHoveredNode("engine")}
          onMouseEnter={() => setHoveredNode("engine")}
          onMouseLeave={() => setHoveredNode(null)}
          ref={engineRef}
          type="button"
        >
          <span aria-hidden="true" className="home-flow-engine-mark">
            <Image
              alt=""
              height={34}
              src="/branding/core-icon.svg"
              width={34}
            />
          </span>
          <strong>Core processing engine</strong>
          <small>Unified data workflows</small>
          <span className="home-flow-stage-list">
            <span>Ingest · validate</span>
            <span>Transform · deliver</span>
          </span>
        </button>

        <div
          aria-label="Data destinations"
          className="home-flow-column home-flow-destinations"
          role="group"
        >
          <p>Destinations</p>
          {destinations.map(({ detail, Icon, id, label }) => {
            const nodeId = `destination-${id}`;
            return (
              <button
                aria-pressed={activeNode === nodeId}
                className={
                  nodeIsActive(nodeId)
                    ? "home-flow-node is-active"
                    : "home-flow-node"
                }
                key={id}
                onBlur={() => setHoveredNode(null)}
                onClick={() => selectNode(nodeId)}
                onFocus={() => setHoveredNode(nodeId)}
                onMouseEnter={() => setHoveredNode(nodeId)}
                onMouseLeave={() => setHoveredNode(null)}
                ref={(element) => {
                  if (element) nodeRefs.current.set(nodeId, element);
                  else nodeRefs.current.delete(nodeId);
                }}
                type="button"
              >
                <span aria-hidden="true" className="home-flow-node-icon">
                  <Icon size={16} strokeWidth={1.7} />
                </span>
                <span className="home-flow-node-copy">
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
                <span aria-hidden="true" className="home-flow-terminal" />
              </button>
            );
          })}
        </div>
      </div>
      <figcaption className="home-flow-caption">
        From configured sources to useful, reviewable outputs.
      </figcaption>
    </figure>
  );
}
