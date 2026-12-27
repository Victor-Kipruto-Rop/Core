"use client";

import { useState } from "react";

const subsystems = [
  {
    id: "sources",
    title: "Data sources",
    layer: "Connect",
    summary:
      "Start with supported databases, APIs, files, storage and inbound events.",
    connections: ["connectors", "ingestion"],
  },
  {
    id: "connectors",
    title: "Connector runtime",
    layer: "Connect",
    summary:
      "Configure connections, discover schemas and move records through supported connector workflows.",
    connections: ["sources", "ingestion"],
  },
  {
    id: "ingestion",
    title: "Ingestion workflows",
    layer: "Connect",
    summary:
      "Bring source records into pipeline runs with the selected connector and sync settings.",
    connections: ["connectors", "pipelines", "storage"],
  },
  {
    id: "pipelines",
    title: "Pipeline execution",
    layer: "Run",
    summary:
      "Compose processing steps, run pipelines and inspect their execution history.",
    connections: ["ingestion", "orchestration", "processing", "quality"],
  },
  {
    id: "orchestration",
    title: "Workflow orchestration",
    layer: "Run",
    summary:
      "Schedule work, start event-driven runs and follow dependencies between pipeline tasks.",
    connections: ["pipelines", "monitoring"],
  },
  {
    id: "processing",
    title: "Data processing",
    layer: "Transform",
    summary:
      "Transform records into versioned outputs and inspect the resulting datasets.",
    connections: ["pipelines", "quality", "storage"],
  },
  {
    id: "quality",
    title: "Data quality",
    layer: "Trust",
    summary:
      "Profile data, apply schema checks and route records that need review.",
    connections: ["processing", "storage", "catalog"],
  },
  {
    id: "storage",
    title: "Datasets and storage",
    layer: "Store",
    summary:
      "Manage versioned datasets and work with configured S3-compatible storage.",
    connections: ["ingestion", "processing", "quality", "catalog"],
  },
  {
    id: "catalog",
    title: "Catalog and discovery",
    layer: "Understand",
    summary:
      "Search datasets and review their profiles, metadata and glossary context.",
    connections: ["storage", "quality", "knowledge"],
  },
  {
    id: "knowledge",
    title: "Knowledge workflows",
    layer: "Retrieve",
    summary:
      "Index documents and retrieve source-backed results through knowledge bases.",
    connections: ["catalog", "storage"],
  },
  {
    id: "monitoring",
    title: "Monitoring",
    layer: "Observe",
    summary:
      "Review platform and pipeline signals, including logs, metrics and traces.",
    connections: ["orchestration", "pipelines", "notifications"],
  },
  {
    id: "notifications",
    title: "Notifications",
    layer: "Respond",
    summary:
      "Keep operational alerts and delivery status close to the work they describe.",
    connections: ["monitoring"],
  },
] as const;

type SubsystemId = (typeof subsystems)[number]["id"];

export function ProductArchitectureExplorer() {
  const [selectedId, setSelectedId] =
    useState<SubsystemId>("pipelines");
  const selected =
    subsystems.find((subsystem) => subsystem.id === selectedId) ??
    subsystems[3];
  const connectedSubsystems = selected.connections.flatMap((id) => {
    const subsystem = subsystems.find((candidate) => candidate.id === id);
    return subsystem ? [subsystem] : [];
  });

  return (
    <div className="product-architecture-explorer">
      <div
        aria-label="Platform subsystems"
        className="product-subsystem-list"
        role="group"
      >
        {subsystems.map((subsystem) => (
          <button
            aria-controls="product-subsystem-details"
            aria-pressed={selected.id === subsystem.id}
            className="product-subsystem-button"
            key={subsystem.id}
            onClick={() => setSelectedId(subsystem.id)}
            type="button"
          >
            <span className="product-subsystem-layer">{subsystem.layer}</span>
            <span>{subsystem.title}</span>
          </button>
        ))}
      </div>

      <section
        aria-atomic="true"
        aria-live="polite"
        className="product-subsystem-details"
        id="product-subsystem-details"
      >
        <p className="product-subsystem-layer">{selected.layer} layer</p>
        <h3>{selected.title}</h3>
        <p>{selected.summary}</p>
        <div className="product-subsystem-connections">
          <span>Connected to</span>
          <ul>
            {connectedSubsystems.map((subsystem) => (
              <li key={subsystem.id}>
                <button
                  onClick={() => setSelectedId(subsystem.id)}
                  type="button"
                >
                  {subsystem.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
