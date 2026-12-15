"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { CSSProperties } from "react";
import { ConnectorLogo } from "@/components/connector-logo";
import {
  Activity,
  CheckCircle2,
  Cloud,
  Database,
  Layers,
  Search,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import type { Integration } from "@/lib/integrations";

export function HomeIntegrationGrid({
  integrations,
}: {
  integrations: Integration[];
}) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");
  const [showAll, setShowAll] = useState(false);
  const categories = [
    "All",
    ...new Set(integrations.map((integration) => integration.category)),
  ];
  const categoryLabels: Record<string, string> = {
    All: "All",
    Database: "Databases",
    API: "APIs",
    Files: "Files",
    Storage: "Storage",
    Events: "Events",
  };
  const normalizedQuery = query.trim().toLowerCase();
  const hasActiveFilters =
    normalizedQuery.length > 0 || activeCategory !== "All";
  const filteredIntegrations = integrations.filter((integration) => {
    const matchesCategory =
      activeCategory === "All" || integration.category === activeCategory;
    const matchesQuery =
      normalizedQuery.length === 0 ||
      `${integration.name} ${integration.category} ${integration.description}`
        .toLowerCase()
        .includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });
  const visibleIntegrations =
    showAll || hasActiveFilters
      ? filteredIntegrations
      : filteredIntegrations.slice(0, 6);

  function clearFilters() {
    setQuery("");
    setActiveCategory("All");
    setShowAll(false);
  }
  return (
    <div className="home-integration-directory">
      <div className="home-integrations-heading">
        <div className="home-section-heading">
          <h2 id="home-integrations-heading">
            Connect to your entire data ecosystem.
          </h2>
          <p>
            Search the supported connectors for databases, APIs, files, storage
            and event sources.
          </p>
        </div>
      </div>
      <div className="home-integration-tools">
        <label className="home-integration-search">
          <Search aria-hidden="true" size={17} />
          <span className="visually-hidden">Search integrations</span>
          <input
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search integrations"
            type="search"
            value={query}
          />
        </label>
        <div
          aria-label="Filter integrations by category"
          className="home-integration-filters"
          role="group"
        >
          {categories.map((category) => (
            <button
              aria-pressed={activeCategory === category}
              className={activeCategory === category ? "is-active" : undefined}
              key={category}
              onClick={() => setActiveCategory(category)}
              type="button"
            >
              {categoryLabels[category] ?? category}
            </button>
          ))}
        </div>
      </div>
      <p aria-live="polite" className="home-integration-count">
        {filteredIntegrations.length} supported{" "}
        {filteredIntegrations.length === 1 ? "integration" : "integrations"}
      </p>
      {visibleIntegrations.length > 0 ? (
        <ul
          aria-label="Supported integrations"
          className="home-integration-grid"
        >
          {visibleIntegrations.map((integration) => (
            <li className="home-integration-card" key={integration.name}>
              <details>
                <summary>
                  <span className="home-integration-card-top">
                    <ConnectorLogo name={integration.name} />
                    <span className="home-status-tag">
                      {integration.status}
                    </span>
                  </span>
                  <span className="home-integration-card-copy">
                    <span className="home-integration-name">
                      {integration.name}
                    </span>
                    <span className="home-integration-category">
                      {integration.category}
                    </span>
                  </span>
                </summary>
                <div className="home-integration-details">
                  <p>{integration.description}</p>
                  <dl>
                    <div>
                      <dt>Category</dt>
                      <dd>{integration.category}</dd>
                    </div>
                    <div>
                      <dt>Status</dt>
                      <dd>{integration.status}</dd>
                    </div>
                  </dl>
                  <Link
                    className="home-integration-docs-link"
                    href={`/docs/data-sources/connectors#${integration.name
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "")}`}
                  >
                    Read connector documentation
                  </Link>
                </div>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <div className="home-integration-empty" role="status">
          <p>No supported integrations match those filters.</p>
          <button onClick={clearFilters} type="button">
            Clear search and filters
          </button>
        </div>
      )}
      {!hasActiveFilters && filteredIntegrations.length > 6 && (
        <button
          aria-expanded={showAll}
          className="home-integration-show-more"
          onClick={() => setShowAll((expanded) => !expanded)}
          type="button"
        >
          {showAll ? "Show fewer integrations" : "Show all integrations"}
        </button>
      )}
      {hasActiveFilters && visibleIntegrations.length > 0 && (
        <button
          className="home-integration-clear"
          onClick={clearFilters}
          type="button"
        >
          Clear search and filters
        </button>
      )}
    </div>
  );
}

const workflowSteps = [
  {
    title: "Connect your data",
    description: "Configure a database, API, file or supported storage source.",
    detail: "Choose a connector and define the source configuration.",
  },
  {
    title: "Build your pipeline",
    description: "Arrange the processing and validation steps you need.",
    detail: "Shape records into a reviewable, versioned dataset.",
  },
  {
    title: "Deploy and automate",
    description: "Run work manually, on a schedule or from supported events.",
    detail: "Choose when the pipeline runs and inspect each execution.",
  },
  {
    title: "Monitor and deliver",
    description: "Follow execution state and make processed data available.",
    detail: "Review outcomes, quality checks and available exports.",
  },
];

export function HomeWorkflow() {
  const sectionRef = useRef<HTMLElement>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (
      !visible ||
      hasInteracted ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const intervalId = window.setInterval(() => {
      setActiveStep((current) => (current + 1) % workflowSteps.length);
    }, 3600);

    return () => window.clearInterval(intervalId);
  }, [hasInteracted, visible]);

  return (
    <section
      aria-labelledby="home-workflow-heading"
      className="home-section home-workflow-section"
      id="how-it-works"
      ref={sectionRef}
    >
      <div className="home-container">
        <div className="home-section-heading">
          <h2 id="home-workflow-heading">From source to destination.</h2>
        </div>
        <div
          aria-label="Pipeline workflow steps"
          className="home-workflow"
          role="group"
        >
          <div aria-hidden="true" className="home-workflow-track">
            <span
              style={
                {
                  "--workflow-progress": `${(activeStep / 3) * 100}%`,
                } as CSSProperties
              }
            />
          </div>
          {workflowSteps.map((step, index) => (
            <button
              aria-pressed={activeStep === index}
              className={`home-workflow-step${activeStep === index ? " is-active" : ""}${index < activeStep ? " is-complete" : ""}`}
              key={step.title}
              onClick={() => {
                setActiveStep(index);
                setHasInteracted(true);
              }}
              onFocus={() => setHasInteracted(true)}
              type="button"
            >
              <span className="home-workflow-node">
                {index < activeStep ? (
                  <CheckCircle2 aria-hidden="true" size={17} />
                ) : (
                  String(index + 1).padStart(2, "0")
                )}
              </span>
              <span className="home-workflow-card">
                <span className="home-workflow-card-title">
                  {index + 1}. {step.title}
                </span>
                <span className="home-workflow-description">
                  {step.description}
                </span>
                <span className="home-workflow-detail">{step.detail}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

const previewTabs = [
  { id: "overview", label: "Overview" },
  { id: "sources", label: "Data Sources" },
  { id: "pipelines", label: "Pipelines" },
  { id: "executions", label: "Executions" },
  { id: "quality", label: "Data Quality" },
  { id: "storage", label: "Storage" },
  { id: "monitoring", label: "Monitoring" },
  { id: "rag", label: "AI and RAG" },
] as const;

type PreviewTab = (typeof previewTabs)[number]["id"];

const previewStages = [
  {
    id: "source",
    label: "Source",
    title: "Database input",
    meta: "Example connector configuration",
    type: "Source stage",
    config: "Source type: database\nMode: illustrative sample",
    schema: "Example fields shown for demonstration only.",
  },
  {
    id: "transform",
    label: "Transform",
    title: "Normalize records",
    meta: "Example transformation",
    type: "Transform stage",
    config: "Map fields · validate types · shape output",
    schema: "Example output schema; not connected to a live source.",
  },
  {
    id: "quality",
    label: "Quality",
    title: "Review data checks",
    meta: "Example validation",
    type: "Validation stage",
    config: "Required fields · uniqueness · schema checks",
    schema: "Illustrative rules only; no live evaluation is running.",
  },
  {
    id: "delivery",
    label: "Delivery",
    title: "Publish a dataset",
    meta: "Example destination",
    type: "Output stage",
    config: "Output: processed dataset",
    schema: "Delivery status is not connected to a live workspace.",
  },
] as const;

const previewExamples: Partial<
  Record<PreviewTab, { heading: string; rows: [string, string][] }>
> = {
  overview: {
    heading: "Workspace overview",
    rows: [
      ["Workspace activity", "Sample view"],
      ["Pipeline status", "Demonstration"],
      ["Recent events", "Example records"],
    ],
  },
  quality: {
    heading: "Data quality checks",
    rows: [
      ["Required field check", "Sample rule"],
      ["Schema compatibility", "Not evaluated"],
      ["Duplicate record review", "Demonstration"],
    ],
  },
  storage: {
    heading: "Datasets and storage",
    rows: [
      ["orders_sample", "Demonstration dataset"],
      ["catalog_snapshot", "Example metadata"],
      ["Object storage", "Not connected"],
    ],
  },
  monitoring: {
    heading: "Pipeline monitoring",
    rows: [
      ["Execution health", "Sample state"],
      ["Operational events", "Example records"],
      ["Infrastructure metrics", "Not live"],
    ],
  },
  rag: {
    heading: "Knowledge and retrieval",
    rows: [
      ["Documents", "Sample collection"],
      ["Embedding index", "Demonstration"],
      ["Source-backed retrieval", "Not connected"],
    ],
  },
};

export function HomeProductPreview() {
  const [activeTab, setActiveTab] = useState<PreviewTab>("overview");
  const [selectedStageId, setSelectedStageId] =
    useState<(typeof previewStages)[number]["id"]>("transform");
  const selectedStage =
    previewStages.find((stage) => stage.id === selectedStageId) ??
    previewStages[1];

  function handleTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % previewTabs.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + previewTabs.length) % previewTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = previewTabs.length - 1;
    }

    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = previewTabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`home-preview-tab-${nextTab.id}`)?.focus();
  }

  return (
    <div className="home-preview-frame">
      <div className="home-preview-browser">
        <span aria-hidden="true" className="home-preview-lights">
          <i />
          <i />
          <i />
        </span>
        <span className="home-preview-address">Core / sample workspace</span>
        <span className="home-preview-sample">Demo data</span>
      </div>
      <div className="home-preview-toolbar">
        <div className="home-preview-workspace">
          <span aria-hidden="true" className="home-preview-mark">
            <Layers size={15} strokeWidth={1.7} />
          </span>
          <div>
            <strong>Sample data pipeline</strong>
            <span>Illustrative workspace</span>
          </div>
        </div>
        <div
          aria-label="Choose a sample workspace view"
          className="home-preview-tabs"
          role="tablist"
        >
          {previewTabs.map((tab, index) => (
            <button
              aria-controls={`home-preview-panel-${tab.id}`}
              aria-selected={activeTab === tab.id}
              className={activeTab === tab.id ? "is-active" : undefined}
              id={`home-preview-tab-${tab.id}`}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              role="tab"
              tabIndex={activeTab === tab.id ? 0 : -1}
              type="button"
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-labelledby="home-preview-tab-pipelines"
        className="home-preview-builder"
        hidden={activeTab !== "pipelines"}
        id="home-preview-panel-pipelines"
        role="tabpanel"
        tabIndex={0}
      >
        <div className="home-preview-canvas">
          <div className="home-preview-canvas-heading">
            <span>Pipeline stages</span>
            <span>Sample configuration</span>
          </div>
          <div className="home-preview-stages">
            {previewStages.map((stage, index) => (
              <button
                aria-pressed={selectedStageId === stage.id}
                className={
                  selectedStageId === stage.id ? "is-selected" : undefined
                }
                key={stage.id}
                onClick={() => setSelectedStageId(stage.id)}
                type="button"
              >
                <span className="home-preview-stage-step">
                  0{index + 1} · {stage.label}
                </span>
                <strong>{stage.title}</strong>
                <span className="home-preview-stage-meta">{stage.meta}</span>
              </button>
            ))}
          </div>
          <div className="home-preview-canvas-foot">
            <span>
              <Activity aria-hidden="true" size={15} />
              Illustrative pipeline view
            </span>
            <span>No live workspace connected</span>
          </div>
        </div>
        <aside
          aria-live="polite"
          className="home-preview-inspector"
          aria-label="Selected sample stage details"
        >
          <p className="home-preview-inspector-label">Stage inspector</p>
          <h3>{selectedStage.title}</h3>
          <span className="home-preview-stage-type">
            <Layers aria-hidden="true" size={14} />
            {selectedStage.type}
          </span>
          <div className="home-preview-property">
            <span>Example configuration</span>
            <code>{selectedStage.config}</code>
          </div>
          <div className="home-preview-property">
            <span>Sample data note</span>
            <p>{selectedStage.schema}</p>
          </div>
          <p className="home-preview-inspector-foot">
            Demonstration only · not live state
          </p>
        </aside>
      </div>

      <div
        aria-labelledby="home-preview-tab-sources"
        className="home-preview-panels"
        hidden={activeTab !== "sources"}
        id="home-preview-panel-sources"
        role="tabpanel"
        tabIndex={0}
      >
        <section className="home-preview-data-panel">
          <div className="home-preview-panel-heading">
            <strong>Example data sources</strong>
            <span>Sample view</span>
          </div>
          {[
            ["sample-database", "Database connector"],
            ["sample-api", "REST API connector"],
            ["sample-files", "CSV / JSON files"],
          ].map(([name, type]) => (
            <div className="home-preview-data-row" key={name}>
              <span className="home-preview-row-icon">
                <Database aria-hidden="true" size={15} />
              </span>
              <span>
                <strong>{name}</strong>
                <small>{type}</small>
              </span>
              <span className="home-preview-demo-state">Example</span>
            </div>
          ))}
        </section>
      </div>

      <div
        aria-labelledby="home-preview-tab-executions"
        className="home-preview-executions"
        hidden={activeTab !== "executions"}
        id="home-preview-panel-executions"
        role="tabpanel"
        tabIndex={0}
      >
        <div className="home-preview-metrics">
          {[
            ["Workspace", "Illustrative"],
            ["Processing", "Example flow"],
            ["Execution history", "Sample records"],
          ].map(([label, value]) => (
            <div className="home-preview-metric" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
              <small>Demonstration content</small>
            </div>
          ))}
        </div>
        <div className="home-preview-table-wrap">
          <table
            aria-label="Illustrative execution history table"
            className="home-preview-table"
          >
            <thead>
              <tr>
                <th>Run (sample)</th>
                <th>Pipeline</th>
                <th>Trigger</th>
                <th>Stage summary</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["run_example_03", "sample-data-flow", "Manual"],
                ["run_example_02", "sample-data-flow", "Schedule"],
                ["run_example_01", "sample-data-flow", "Manual"],
              ].map(([id, pipeline, trigger]) => (
                <tr key={id}>
                  <td>{id}</td>
                  <td>{pipeline}</td>
                  <td>{trigger}</td>
                  <td>Example stages</td>
                  <td>
                    <span className="home-preview-demo-state">
                      Illustrative
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {Object.entries(previewExamples).map(([tabId, example]) => (
        <div
          aria-labelledby={`home-preview-tab-${tabId}`}
          className="home-preview-panels"
          hidden={activeTab !== tabId}
          id={`home-preview-panel-${tabId}`}
          key={tabId}
          role="tabpanel"
          tabIndex={0}
        >
          <section className="home-preview-data-panel">
            <div className="home-preview-panel-heading">
              <strong>{example.heading}</strong>
              <span>Illustrative</span>
            </div>
            {example.rows.map(([label, status]) => (
              <div className="home-preview-rule-row" key={label}>
                <span>{label}</span>
                <span className="home-preview-demo-state">{status}</span>
              </div>
            ))}
          </section>
        </div>
      ))}
      <p className="home-preview-disclaimer">
        This is a sample interface. Names, rules and states are illustrative;
        nothing here reflects a live account or production metrics.
      </p>
    </div>
  );
}

export function HomeSecurityGrid() {
  const practices = [
    {
      title: "Authorization stays server-side",
      description:
        "Protected workspace operations are authorized by the API, not by navigation or client-side state.",
      Icon: ShieldCheck,
    },
    {
      title: "Browser tokens stay protected",
      description:
        "The dashboard uses HttpOnly access cookies; browser JavaScript does not read the access token.",
      Icon: CheckCircle2,
    },
    {
      title: "Connector credentials are isolated",
      description:
        "Credentials are resolved from workspace storage and inline secret values are rejected by the connector workflow.",
      Icon: Database,
    },
    {
      title: "Destination targets are constrained",
      description:
        "Connector requests apply operator-controlled restrictions to external targets.",
      Icon: Cloud,
    },
    {
      title: "Redirects and proxies are disabled",
      description:
        "Connector requests do not follow redirects or use proxies by default.",
      Icon: Activity,
    },
    {
      title: "Workspace access is checked",
      description:
        "Protected workspace operations check membership and permissions before returning data.",
      Icon: Layers,
    },
  ];

  return (
    <div className="home-security-grid">
      {practices.map(({ description, Icon, title }) => (
        <article className="home-security-card" key={title}>
          <span aria-hidden="true">
            <Icon size={19} strokeWidth={1.7} />
          </span>
          <div>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
