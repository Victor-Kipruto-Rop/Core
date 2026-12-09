"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import "./demo.css";
import {
  Activity,
  Archive,
  Bell,
  Boxes,
  CalendarDays,
  CircleHelp,
  Cloud,
  Cpu,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  FileClock,
  FileText,
  Files,
  FlaskConical,
  GitBranch,
  Home,
  KeyRound,
  Layers3,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  ScanSearch,
  ScrollText,
  Server,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  UserRound,
  Users,
  Workflow,
  type LucideIcon,
  ChevronDown,
  Menu,
  Moon,
  Plus,
  Search,
  Sun,
  X,
} from "lucide-react";
import { BrandLogo } from "@/components/branding/brand-logo";
import { BRAND } from "@/lib/branding/brand-config";
import { notify } from "@/lib/notifications";
import {
  allSections,
  demoCounts,
  demoGroups,
  isDemoSection,
  sectionTitle,
  workspaceItems,
  type DemoItem,
  type DemoSection,
} from "./model";
import { useDemo } from "./store";
import { useDemoUi } from "./ui-store";
import { DataSourceWizard } from "./data-source-wizard";

const PipelineBuilder = dynamic(
  () => import("./pipeline-builder").then((module) => module.PipelineBuilder),
  { ssr: false, loading: () => <p role="status">Loading pipeline canvas…</p> },
);
const OverviewCharts = dynamic(
  () => import("./overview-charts").then((module) => module.OverviewCharts),
  { ssr: false, loading: () => <p role="status">Loading activity charts…</p> },
);
const MonitoringChart = dynamic(
  () => import("./monitoring-chart").then((module) => module.MonitoringChart),
  { ssr: false, loading: () => <p role="status">Loading chart…</p> },
);
const sectionIcons: Partial<Record<DemoSection, LucideIcon>> = {
  overview: Home,
  onboarding: LockKeyhole,
  "data-sources": Database,
  connectors: Boxes,
  pipelines: Workflow,
  "pipeline-runs": Activity,
  schedules: CalendarDays,
  datasets: Files,
  "data-catalog": ScanSearch,
  "data-quality": ListChecks,
  lineage: GitBranch,
  storage: Cloud,
  "knowledge-bases": Layers3,
  documents: FileText,
  embeddings: Cpu,
  "vector-indexes": Archive,
  "ai-playground": Sparkles,
  conversations: MessageSquare,
  "ai-evaluations": FlaskConical,
  monitoring: Activity,
  services: Server,
  alerts: Bell,
  logs: ScrollText,
  notifications: Bell,
  "audit-logs": FileClock,
  settings: SettingsIcon,
  members: Users,
  roles: Shield,
  "api-keys": KeyRound,
  credentials: LockKeyhole,
  "service-accounts": UserRound,
  usage: CreditCard,
};
const href = (section: DemoSection) => `/demo/${section}`;
const detailSections = new Set<DemoSection>([
  "data-sources",
  "pipelines",
  "datasets",
  "knowledge-bases",
  "vector-indexes",
  "alerts",
  "members",
  "roles",
  "schedules",
  "connectors",
  "documents",
  "embeddings",
  "ai-evaluations",
  "api-keys",
  "credentials",
  "service-accounts",
]);

export function DemoApp({ section }: { section: string }) {
  const resolved = isDemoSection(section) ? section : "overview";
  return <DemoLayout section={resolved} />;
}

function DemoLayout({ section }: { section: DemoSection }) {
  const { state, setWorkspace, createWorkspace, markNoticesRead } = useDemo();
  const { resolvedTheme, setTheme } = useTheme();
  const scenario = useDemoUi((store) => store.scenario);
  const setScenario = useDemoUi((store) => store.setScenario);
  const [themeMounted, setThemeMounted] = useState(false);
  useEffect(() => {
    setThemeMounted(true);
    void useDemoUi.persist.rehydrate();
  }, []);
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [showWorkspaceForm, setShowWorkspaceForm] = useState(false);
  const unread = state.notices.filter(
    (item) => item.workspaceId === state.activeWorkspaceId && !item.read,
  ).length;
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q)
      return allSections.map((key) => ({
        title: sectionTitle(key),
        section: key,
        subtitle: "Page",
      }));
    const pages = allSections
      .filter((key) => sectionTitle(key).toLowerCase().includes(q))
      .map((key) => ({
        title: sectionTitle(key),
        section: key,
        subtitle: "Page",
      }));
    const items = state.items
      .filter(
        (item) =>
          item.workspaceId === state.activeWorkspaceId &&
          item.name.toLowerCase().includes(q),
      )
      .map((item) => ({
        title: item.name,
        section: item.section,
        subtitle: sectionTitle(item.section),
      }));
    return [...pages, ...items].slice(0, 18);
  }, [search, state]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <div className="demo-app">
      <aside
        className={`demo-sidebar ${mobileOpen ? "demo-sidebar-open" : ""}`}
      >
        <div className="demo-brand">
          <BrandLogo aria-hidden="true" size={30} />
          <div>
            <strong>{BRAND.name}</strong>
            <small>Interactive demonstration</small>
          </div>
          <button
            className="demo-mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        <div className="demo-workspace">
          <label htmlFor="demo-workspace-select">Workspace</label>
          <select
            id="demo-workspace-select"
            value={state.activeWorkspaceId}
            onChange={(event) => {
              setWorkspace(event.target.value);
              notify.info("Demonstration workspace switched.");
            }}
          >
            {state.workspaces.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          {showWorkspaceForm ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!workspaceName.trim()) return;
                createWorkspace(workspaceName.trim());
                setWorkspaceName("");
                setShowWorkspaceForm(false);
                notify.success("Demonstration workspace created.");
              }}
            >
              <input
                aria-label="New workspace name"
                autoFocus
                maxLength={60}
                onChange={(event) => setWorkspaceName(event.target.value)}
                placeholder="Enter workspace name"
                required
                value={workspaceName}
              />
              <button type="submit">Create</button>
            </form>
          ) : (
            <button
              className="demo-link-button"
              onClick={() => setShowWorkspaceForm(true)}
              type="button"
            >
              <Plus size={14} /> New workspace
            </button>
          )}
        </div>
        <nav aria-label="Demonstration navigation" className="demo-nav">
          {demoGroups.map((group) => (
            <div className="demo-nav-group" key={group.name}>
              <h2>{group.name}</h2>
              {group.sections.map((key) => (
                <a
                  aria-current={section === key ? "page" : undefined}
                  className={section === key ? "demo-nav-active" : ""}
                  href={href(key)}
                  key={key}
                  onClick={() => setMobileOpen(false)}
                >
                  {(() => {
                    const Icon = sectionIcons[key] ?? CircleHelp;
                    return <Icon aria-hidden="true" size={15} />;
                  })()}
                  {sectionTitle(key)}
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="demo-sidebar-foot">
          <Link href="/">Return to live platform</Link>
          <span>Local demonstration data</span>
        </div>
      </aside>
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          className="demo-mobile-scrim"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <div className="demo-main">
        <header className="demo-header">
          <div className="demo-header-start">
            <button
              aria-label="Open navigation"
              className="demo-icon-button demo-menu-toggle"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} />
            </button>
            <span>Workspace</span>
            <ChevronDown aria-hidden="true" size={13} />
            <span className="demo-header-divider">/</span>
            <strong>{sectionTitle(section)}</strong>
            <div className="demo-banner" role="note">
              <strong>Demo simulation</strong>
              <span className="sr-only">
                All data and actions are simulated in this browser. No external
                services are changed.
              </span>
            </div>
          </div>
          <div className="demo-header-actions">
            <label className="demo-scenario">
              <span>Scenario</span>
              <select
                aria-label="Simulation scenario"
                value={scenario}
                onChange={(event) =>
                  setScenario(
                    event.target.value as "normal" | "failure" | "slow",
                  )
                }
              >
                <option value="normal">Normal</option>
                <option value="failure">Failure</option>
                <option value="slow">Slow</option>
              </select>
            </label>
            <button
              className="demo-search-trigger"
              onClick={() => setSearchOpen(true)}
              type="button"
            >
              <Search size={16} />
              <span>Search pages and resources</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              aria-label={`${unread} unread notifications`}
              className="demo-icon-button"
              onClick={() => {
                markNoticesRead();
                router.push(href("notifications"));
              }}
              type="button"
            >
              <Bell size={18} />
              {unread > 0 && <span className="demo-unread">{unread}</span>}
            </button>
            <button
              aria-label="Toggle theme"
              className="demo-icon-button"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              type="button"
            >
              {themeMounted && resolvedTheme === "dark" ? (
                <Sun size={18} />
              ) : (
                <Moon size={18} />
              )}
            </button>
            <button
              className="demo-account-button"
              onClick={() => router.push(href("settings"))}
              type="button"
            >
              <span>DU</span> Demo user
            </button>
          </div>
        </header>
        <main className="demo-content" id="main-content">
          <DemoContent section={section} />
        </main>
      </div>
      <Dialog.Root onOpenChange={setSearchOpen} open={searchOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="demo-dialog-overlay" />
          <Dialog.Content className="demo-search-dialog">
            <Dialog.Title>Search the demonstration</Dialog.Title>
            <div className="demo-search-field">
              <Search size={17} />
              <input
                autoFocus
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search pages and resources"
                value={search}
              />
            </div>
            <div className="demo-search-results">
              {results.length ? (
                results.map((result, index) => (
                  <button
                    key={`${result.section}-${result.title}-${index}`}
                    onClick={() => {
                      router.push(href(result.section));
                      setSearchOpen(false);
                      setSearch("");
                    }}
                    type="button"
                  >
                    <span>{result.title}</span>
                    <small>{result.subtitle}</small>
                  </button>
                ))
              ) : (
                <p>No matching pages or resources.</p>
              )}
            </div>
            <Dialog.Close
              className="demo-dialog-close"
              aria-label="Close search"
            >
              <X size={18} />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function DemoContent({ section }: { section: DemoSection }) {
  if (section === "overview") return <Overview />;
  if (section === "onboarding") return <Onboarding />;
  if (section === "ai-playground") return <Playground />;
  if (section === "monitoring") return <Monitoring />;
  if (section === "notifications") return <Notifications />;
  if (section === "audit-logs") return <AuditLog />;
  if (section === "settings") return <Settings />;
  if (section === "usage") return <Usage />;
  if (section === "lineage") return <Lineage />;
  return <ResourcePage section={section} />;
}

function PageIntro({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="demo-page-intro">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="demo-page-actions">{actions}</div>}
    </div>
  );
}

function Overview() {
  const { state } = useDemo();
  const [days, setDays] = useState(7);
  const counts = demoCounts(state);
  const runs = workspaceItems(state, "pipeline-runs");
  const messages = state.messages.filter(
    (item) =>
      item.workspaceId === state.activeWorkspaceId && item.role === "user",
  );
  const metrics: Array<[string, number, DemoSection]> = [
    ["Data sources", counts.sources, "data-sources"],
    [
      "Active pipelines",
      workspaceItems(state, "pipelines").filter(
        (item) => item.status === "active",
      ).length,
      "pipelines",
    ],
    ["Pipeline runs", runs.length, "pipeline-runs"],
    ["Datasets", counts.datasets, "datasets"],
    ["Knowledge bases", counts.knowledge, "knowledge-bases"],
    ["Documents", workspaceItems(state, "documents").length, "documents"],
    ["Open alerts", counts.alerts, "alerts"],
    ["AI questions", messages.length, "ai-playground"],
  ];
  const audits = state.audit
    .filter((entry) => entry.workspaceId === state.activeWorkspaceId)
    .slice(0, 5);
  return (
    <>
      <PageIntro
        title="Workspace Overview"
        description="Workspace resources and activity from local demonstration data."
        actions={
          <>
            <div
              className="demo-range"
              role="group"
              aria-label="Activity range"
            >
              <button aria-pressed={days === 7} onClick={() => setDays(7)}>
                7d
              </button>
              <button aria-pressed={days === 30} onClick={() => setDays(30)}>
                30d
              </button>
            </div>
            <a className="demo-primary-button" href={href("data-sources")}>
              New data source
            </a>
            <a className="demo-secondary-button" href={href("pipelines")}>
              Open pipeline builder
            </a>
          </>
        }
      />
      <div className="demo-metric-grid demo-overview-metrics">
        {metrics.map(([label, value, key]) => (
          <a className="demo-metric" href={href(key)} key={key}>
            <span>{label}</span>
            <strong>{value.toLocaleString()}</strong>
            <small>Demonstration count</small>
          </a>
        ))}
      </div>
      <OverviewCharts state={state} days={days} />
      <div className="demo-overview-grid">
        <section className="demo-panel demo-list-panel">
          <div className="demo-panel-head">
            <h2>Recent pipeline runs</h2>
            <a href={href("pipeline-runs")}>View all</a>
          </div>
          {runs
            .slice(-5)
            .reverse()
            .map((run) => (
              <div className="demo-overview-row" key={run.id}>
                <div>
                  <strong>{run.name}</strong>
                  <small>{run.description}</small>
                </div>
                <span className={`demo-status demo-status-${run.status}`}>
                  {run.status}
                </span>
              </div>
            ))}
          {!runs.length && (
            <p className="demo-muted">No pipeline runs in this workspace.</p>
          )}
        </section>
        <section className="demo-panel demo-list-panel">
          <div className="demo-panel-head">
            <h2>Workspace audit trail</h2>
            <a href={href("audit-logs")}>Full audit log</a>
          </div>
          {audits.map((entry) => (
            <div className="demo-overview-row" key={entry.id}>
              <div>
                <strong>
                  {entry.action} {entry.resource}
                </strong>
                <small>Local demonstration action</small>
              </div>
              <time dateTime={entry.createdAt}>
                {new Date(entry.createdAt).toLocaleDateString()}
              </time>
            </div>
          ))}
          {!audits.length && (
            <p className="demo-muted">
              Create or update a resource to see activity.
            </p>
          )}
        </section>
      </div>
    </>
  );
}

function ResourcePage({ section }: { section: DemoSection }) {
  const { state, upsert, remove, setStatus } = useDemo();
  const view = useDemoUi((store) => store.view);
  const scenario = useDemoUi((store) => store.scenario);
  const setView = useDemoUi((store) => store.setView);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<DemoItem | "new" | null>(null);
  const [confirm, setConfirm] = useState<DemoItem | null>(null);
  const [selected, setSelected] = useState<DemoItem | null>(null);
  const rows = workspaceItems(state, section)
    .filter(
      (item) =>
        item.name.toLowerCase().includes(query.toLowerCase()) &&
        (filter === "all" || item.status === filter),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  const pages = Math.max(1, Math.ceil(rows.length / 8));
  const visible = rows.slice(
    (Math.min(page, pages) - 1) * 8,
    Math.min(page, pages) * 8,
  );
  const title = sectionTitle(section);
  const allowsCreate =
    detailSections.has(section) || ["storage", "logs"].includes(section);
  return (
    <>
      <PageIntro
        title={title}
        description={`${rows.length} local demonstration ${rows.length === 1 ? "record" : "records"} in this workspace.`}
        actions={
          allowsCreate && (
            <button
              className="demo-primary-button"
              onClick={() => setEditing("new")}
            >
              <Plus size={16} /> New {title.toLowerCase().replace(/s$/, "")}
            </button>
          )
        }
      />
      <div className="demo-panel">
        <div className="demo-toolbar">
          <label className="demo-filter-search">
            <Search size={16} />
            <span className="sr-only">Search {title}</span>
            <input
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder={`Search ${title.toLowerCase()}`}
              value={query}
            />
          </label>
          <label className="demo-select-label">
            Status
            <select
              onChange={(event) => {
                setFilter(event.target.value);
                setPage(1);
              }}
              value={filter}
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="paused">Paused</option>
              <option value="failed">Failed</option>
              <option value="completed">Completed</option>
              <option value="running">Running</option>
            </select>
          </label>
          <label className="demo-select-label">
            Sort
            <select
              onChange={(event) => setSort(event.target.value)}
              value={sort}
            >
              <option value="newest">Recently updated</option>
              <option value="name">Name</option>
            </select>
          </label>
        </div>
        <div className="demo-view-toggle" role="group" aria-label="View mode">
          <button
            aria-pressed={view === "table"}
            onClick={() => setView("table")}
          >
            Table
          </button>
          <button
            aria-pressed={view === "grid"}
            onClick={() => setView("grid")}
          >
            Grid
          </button>
        </div>
        {visible.length ? (
          view === "grid" ? (
            <div className="demo-resource-grid">
              {visible.map((item) => (
                <article className="demo-resource-card" key={item.id}>
                  <span className={`demo-status demo-status-${item.status}`}>
                    {item.status}
                  </span>
                  <h2>{item.name}</h2>
                  <p>{item.description}</p>
                  <div>
                    <button onClick={() => setSelected(item)}>Details</button>
                    <button onClick={() => setEditing(item)}>Edit</button>
                    <button onClick={() => setConfirm(item)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="demo-table-wrap">
              <table className="demo-table">
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Description</th>
                    <th scope="col">Status</th>
                    <th scope="col">Updated</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button
                          className="demo-text-button"
                          onClick={() => setSelected(item)}
                        >
                          {item.name}
                        </button>
                      </td>
                      <td>{item.description}</td>
                      <td>
                        <span
                          className={`demo-status demo-status-${item.status}`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td>{new Date(item.updatedAt).toLocaleDateString()}</td>
                      <td>
                        <div className="demo-row-actions">
                          <button onClick={() => setEditing(item)}>Edit</button>
                          <button
                            onClick={() => {
                              setStatus(
                                item.id,
                                item.status === "paused" ? "active" : "paused",
                              );
                              notify.info(
                                `Demonstration ${item.status === "paused" ? "resumed" : "paused"}.`,
                              );
                            }}
                          >
                            {item.status === "paused" ? "Resume" : "Pause"}
                          </button>
                          {section === "pipelines" && (
                            <>
                              <button
                                onClick={() =>
                                  runPipeline(
                                    item,
                                    upsert,
                                    scenario === "failure"
                                      ? "failure"
                                      : "success",
                                    scenario === "slow" ? 2500 : 900,
                                  )
                                }
                              >
                                Run demo
                              </button>
                              <button
                                onClick={() =>
                                  runPipeline(item, upsert, "failure")
                                }
                              >
                                Fail demo
                              </button>
                            </>
                          )}
                          <button
                            className="demo-danger-text"
                            onClick={() => setConfirm(item)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="demo-empty">
            <strong>No matching {title.toLowerCase()}</strong>
            <p>Change the filters or create a demonstration record.</p>
          </div>
        )}
        <div className="demo-pagination">
          <span>
            Page {Math.min(page, pages)} of {pages}
          </span>
          <div>
            <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        </div>
      </div>
      {section === "pipelines" && <PipelineBuilder />}
      {section === "data-sources" && (
        <DataSourceWizard
          open={editing === "new"}
          onClose={() => setEditing(null)}
          onSave={(input) => {
            upsert(input);
            setEditing(null);
            notify.success("Demonstration data source created.");
          }}
        />
      )}
      {section === "datasets" && <DatasetImport />}
      {section === "storage" && <DatasetImport storage />}
      {section === "data-quality" && <QualityRules />}
      <ResourceForm
        item={section === "data-sources" && editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSave={(input) => {
          upsert(input);
          setEditing(null);
          notify.success(
            `${sectionTitle(section)} demonstration record ${editing === "new" ? "created" : "updated"}.`,
          );
        }}
        section={section}
      />
      <Dialog.Root
        onOpenChange={(open) => !open && setConfirm(null)}
        open={Boolean(confirm)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="demo-dialog-overlay" />
          <Dialog.Content className="demo-dialog">
            <Dialog.Title>Delete {confirm?.name}?</Dialog.Title>
            <Dialog.Description>
              This removes the local demonstration record. This action cannot be
              undone.
            </Dialog.Description>
            <div className="demo-dialog-actions">
              <button onClick={() => setConfirm(null)}>Cancel</button>
              <button
                className="demo-danger-button"
                onClick={() => {
                  if (confirm) {
                    remove(confirm.id);
                    notify.success("Demonstration record deleted.");
                  }
                  setConfirm(null);
                }}
              >
                Delete
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root
        onOpenChange={(open) => !open && setSelected(null)}
        open={Boolean(selected)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="demo-dialog-overlay" />
          <Dialog.Content className="demo-dialog">
            <Dialog.Title>{selected?.name}</Dialog.Title>
            <Dialog.Description>{selected?.description}</Dialog.Description>
            <dl className="demo-details">
              <dt>Status</dt>
              <dd>{selected?.status}</dd>
              <dt>Created</dt>
              <dd>
                {selected && new Date(selected.createdAt).toLocaleString()}
              </dd>
              <dt>Details</dt>
              <dd>{selected?.details || "Demonstration metadata"}</dd>
            </dl>
            <button onClick={() => setSelected(null)}>Close</button>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function ResourceForm({
  item,
  onClose,
  onSave,
  section,
}: {
  item: DemoItem | "new" | null;
  onClose: () => void;
  onSave: (
    input: Pick<DemoItem, "section" | "name" | "description"> & {
      id?: string;
      details?: string;
    },
  ) => void;
  section: DemoSection;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [details, setDetails] = useState("");
  const key = item === "new" ? "new" : item?.id;
  const sensitiveSection = [
    "credentials",
    "api-keys",
    "service-accounts",
  ].includes(section);
  useEffect(() => {
    setName(item && item !== "new" ? item.name : "");
    setDescription(item && item !== "new" ? item.description : "");
    setDetails(item && item !== "new" ? (item.details ?? "") : "");
  }, [item]);
  return (
    <Dialog.Root
      onOpenChange={(open) => !open && onClose()}
      open={Boolean(item)}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="demo-dialog-overlay" />
        <Dialog.Content className="demo-dialog" key={key}>
          <Dialog.Title>
            {item === "new" ? "New" : "Edit"}{" "}
            {sectionTitle(section).toLowerCase().replace(/s$/, "")}
          </Dialog.Title>
          <Dialog.Description>
            Saved locally in this browser as demonstration data.
          </Dialog.Description>
          <form
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              if (!name.trim()) return;
              onSave({
                id: item && item !== "new" ? item.id : undefined,
                section,
                name,
                description: sensitiveSection
                  ? "Demonstration metadata only; no secret stored"
                  : description,
                details: sensitiveSection ? undefined : details,
              });
            }}
          >
            <label>
              Name
              <input
                autoFocus
                value={name}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </label>
            {!sensitiveSection && (
              <label>
                Description
                <textarea
                  value={description}
                  maxLength={500}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                />
              </label>
            )}
            {!sensitiveSection && (
              <label>
                Details
                <textarea
                  value={details}
                  maxLength={2000}
                  onChange={(event) => setDetails(event.target.value)}
                  rows={3}
                />
              </label>
            )}
            <div className="demo-dialog-actions">
              <button onClick={onClose} type="button">
                Cancel
              </button>
              <button className="demo-primary-button" type="submit">
                Save demonstration record
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function runPipeline(
  item: DemoItem,
  upsert: ReturnType<typeof useDemo>["upsert"],
  outcome: "success" | "failure",
  delay = 900,
) {
  const id = notify.loading(`Running ${item.name} in demonstration mode…`, {
    dedupeKey: `run:${item.id}`,
  });
  window.setTimeout(() => {
    const stamp = new Date().toLocaleTimeString();
    upsert({
      section: "pipeline-runs",
      name: `${item.name} · ${stamp}`,
      description:
        outcome === "success"
          ? "Completed simulated execution"
          : "Failed simulated execution",
      details: `Pipeline: ${item.name}; scenario: ${outcome}`,
      status: outcome === "success" ? "completed" : "failed",
    });
    if (outcome === "success") {
      upsert({
        section: "datasets",
        name: `${item.name} output`,
        description: "Generated by simulated pipeline run",
      });
      upsert({
        section: "data-catalog",
        name: `${item.name} output`,
        description: "Catalog entry for simulated pipeline output",
      });
      upsert({
        section: "logs",
        name: `${item.name} completed`,
        description: "INFO · simulated pipeline",
      });
      notify.update(id, "Simulated pipeline run completed.", "success", {
        duration: 3500,
      });
    } else {
      upsert({
        section: "alerts",
        name: `${item.name} failed`,
        description: "Warning · simulated pipeline failure",
        status: "pending",
      });
      upsert({
        section: "logs",
        name: `${item.name} failed`,
        description: "ERROR · simulated pipeline",
      });
      notify.update(id, "Simulated pipeline run failed.", "error", {
        duration: 7000,
      });
    }
  }, delay);
}

function DatasetImport({ storage = false }: { storage?: boolean }) {
  const { upsert } = useDemo();
  const [preview, setPreview] = useState<string[][]>([]);
  const [fileName, setFileName] = useState("");
  async function load(file?: File) {
    if (!file) return;
    if (!/\.(csv|json)$/i.test(file.name)) {
      notify.warning("Preview supports CSV and JSON files only.");
      return;
    }
    if (file.size > 2_000_000) {
      notify.warning("Choose a file smaller than 2 MB for a local preview.");
      return;
    }
    try {
      const content = await file.text();
      const rows: string[][] = file.name.toLowerCase().endsWith(".json")
        ? Array.isArray(JSON.parse(content))
          ? (JSON.parse(content) as unknown[])
              .slice(0, 8)
              .map((entry) => [JSON.stringify(entry)])
          : [[content.slice(0, 500)]]
        : content
            .split(/\r?\n/)
            .filter(Boolean)
            .slice(0, 9)
            .map((line) => line.split(",").map((cell) => cell.trim()));
      setPreview(rows);
      setFileName(file.name);
      notify.info("Local file preview ready.");
    } catch {
      notify.error("Could not read this local file.");
    }
  }
  return (
    <section className="demo-panel">
      <div className="demo-section-head">
        <div>
          <h2>{storage ? "Local file explorer" : "Local dataset preview"}</h2>
          <p>Files are read in this browser; no upload service is contacted.</p>
        </div>
      </div>
      <label className="demo-file-input">
        Choose CSV or JSON
        <input
          accept=".csv,.json,text/csv,application/json"
          onChange={(event) => void load(event.target.files?.[0])}
          type="file"
        />
      </label>
      {preview.length > 0 && (
        <>
          <div className="demo-table-wrap">
            <table className="demo-table">
              <tbody>
                {preview.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="demo-primary-button"
            onClick={() => {
              upsert({
                section: storage ? "storage" : "datasets",
                name: fileName,
                description: `${preview.length} preview rows from local file`,
                details: "Local demonstration file metadata only",
              });
              notify.success("Local demonstration metadata saved.");
            }}
          >
            Save preview metadata
          </button>
        </>
      )}
    </section>
  );
}

function QualityRules() {
  const { state } = useDemo();
  const datasets = workspaceItems(state, "datasets");
  return (
    <section className="demo-panel">
      <h2>Quality overview</h2>
      <p>
        {datasets.length} demonstration datasets available for quality checks.
        Open a rule above to edit its metadata.
      </p>
      <div className="demo-quality-meter">
        <span style={{ width: datasets.length ? "86%" : "0%" }} />
      </div>
      <small>Illustrative score based on seeded demonstration data</small>
    </section>
  );
}
function Lineage() {
  const { state } = useDemo();
  const sources = workspaceItems(state, "data-sources");
  const pipelines = workspaceItems(state, "pipelines");
  const datasets = workspaceItems(state, "datasets");
  return (
    <>
      <PageIntro
        title="Data Lineage"
        description="Local relationships derived from demonstration resources."
      />
      <div className="demo-lineage">
        <div>
          <h2>Sources</h2>
          {sources.map((item) => (
            <span key={item.id}>{item.name}</span>
          ))}
        </div>
        <span aria-hidden="true">→</span>
        <div>
          <h2>Pipelines</h2>
          {pipelines.map((item) => (
            <span key={item.id}>{item.name}</span>
          ))}
        </div>
        <span aria-hidden="true">→</span>
        <div>
          <h2>Datasets</h2>
          {datasets.map((item) => (
            <span key={item.id}>{item.name}</span>
          ))}
        </div>
      </div>
    </>
  );
}
function Playground() {
  const { state, addMessage } = useDemo();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const messages = state.messages.filter(
    (item) => item.workspaceId === state.activeWorkspaceId,
  );
  const knowledge = workspaceItems(state, "knowledge-bases");
  const ask = (event: FormEvent) => {
    event.preventDefault();
    if (!question.trim() || busy) return;
    const prompt = question.trim();
    addMessage("user", prompt);
    setQuestion("");
    setBusy(true);
    window.setTimeout(() => {
      const source = knowledge[0];
      addMessage(
        "assistant",
        source
          ? `Demonstration answer: ${source.name} is available as a local knowledge source. Its description is: ${source.description}. This response was generated from seeded browser data, not an AI model.`
          : "No demonstration knowledge base is available in this workspace. Create one to explore this workflow.",
      );
      setBusy(false);
    }, 650);
  };
  return (
    <>
      <PageIntro
        title="AI Playground"
        description="Explore a local retrieval demonstration. No model or external index is queried."
      />
      <div className="demo-chat">
        <div className="demo-chat-messages">
          {messages.length ? (
            messages.map((message) => (
              <div
                className={`demo-message demo-message-${message.role}`}
                key={message.id}
              >
                <strong>
                  {message.role === "user" ? "You" : "Demo assistant"}
                </strong>
                <p>{message.content}</p>
              </div>
            ))
          ) : (
            <div className="demo-empty">
              <strong>Ask about your demonstration workspace</strong>
              <p>Responses use local seed data and are clearly labeled.</p>
            </div>
          )}
          {busy && <p role="status">Preparing demonstration response…</p>}
        </div>
        <form className="demo-chat-form" onSubmit={ask}>
          <label className="sr-only" htmlFor="demo-question">
            Question
          </label>
          <input
            id="demo-question"
            maxLength={500}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about this workspace"
            value={question}
          />
          <button
            className="demo-primary-button"
            disabled={busy || !question.trim()}
            type="submit"
          >
            Send
          </button>
        </form>
      </div>
    </>
  );
}
function Monitoring() {
  const { state } = useDemo();
  const counts = demoCounts(state);
  const metrics = [
    ["API availability", "99.9%"],
    ["Queue depth", String(counts.pipelines * 3)],
    ["Sources", String(counts.sources)],
    ["Open alerts", String(counts.alerts)],
  ];
  return (
    <>
      <PageIntro
        title="Monitoring"
        description="Illustrative operational metrics from local demonstration data."
      />
      <div className="demo-metric-grid">
        {metrics.map(([label, value]) => (
          <div className="demo-metric" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>Demonstration metric</small>
          </div>
        ))}
      </div>
      <div className="demo-panel">
        <h2>Activity trend</h2>
        <MonitoringChart />
        <p className="demo-muted">
          Illustrative values only. No live infrastructure telemetry is
          collected.
        </p>
      </div>
    </>
  );
}
function Notifications() {
  const { state, markNoticesRead, setNoticeRead, removeNotice } = useDemo();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const entries = state.notices.filter(
    (item) =>
      item.workspaceId === state.activeWorkspaceId &&
      (filter === "all" || !item.read) &&
      item.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageIntro
        title="Notification Center"
        description="Persistent local feedback from demonstration actions."
        actions={
          <button
            onClick={() => {
              markNoticesRead();
              notify.info("Demonstration notifications marked as read.");
            }}
          >
            Mark all as read
          </button>
        }
      />
      <div className="demo-panel">
        <div className="demo-toolbar">
          <label className="demo-filter-search">
            <Search size={16} />
            <span className="sr-only">Search notifications</span>
            <input
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search notifications"
              value={query}
            />
          </label>
          <label className="demo-select-label">
            View
            <select
              onChange={(event) => setFilter(event.target.value)}
              value={filter}
            >
              <option value="all">All</option>
              <option value="unread">Unread</option>
            </select>
          </label>
        </div>
        {entries.map((entry) => (
          <div className="demo-notice" key={entry.id}>
            <span className={entry.read ? "" : "demo-notice-unread"} />
            <div>
              <strong>{entry.title}</strong>
              <small>
                {sectionTitle(entry.section)} ·{" "}
                {new Date(entry.createdAt).toLocaleString()}
              </small>
            </div>
            <a href={href(entry.section)}>Open</a>
            <button onClick={() => setNoticeRead(entry.id, !entry.read)}>
              {entry.read ? "Mark unread" : "Mark read"}
            </button>
            <button onClick={() => removeNotice(entry.id)}>Delete</button>
          </div>
        ))}
        {!entries.length && <p>No matching notifications.</p>}
      </div>
    </>
  );
}

function AuditLog() {
  const { state } = useDemo();
  const entries = state.audit.filter(
    (item) => item.workspaceId === state.activeWorkspaceId,
  );
  return (
    <>
      <PageIntro
        title="Audit Logs"
        description="Read-only history of local demonstration actions."
      />
      <div className="demo-panel">
        {entries.length ? (
          <div className="demo-table-wrap">
            <table className="demo-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Resource</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((item) => (
                  <tr key={item.id}>
                    <td>{item.action}</td>
                    <td>{item.resource}</td>
                    <td>{new Date(item.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="demo-empty">No demonstration actions yet.</div>
        )}
      </div>
    </>
  );
}
function Settings() {
  const { reset } = useDemo();
  const [confirm, setConfirm] = useState(false);
  const { theme, setTheme } = useTheme();
  return (
    <>
      <PageIntro
        title="Settings"
        description="Browser-only demonstration preferences."
      />
      <section className="demo-panel">
        <h2>Appearance</h2>
        <label className="demo-select-label">
          Theme
          <select
            onChange={(event) => setTheme(event.target.value)}
            value={theme ?? "dark"}
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="system">System</option>
          </select>
        </label>
      </section>
      <section className="demo-panel">
        <h2>Demonstration data</h2>
        <p>
          Reset removes local demonstration records and restores the example
          workspace. Live platform data is untouched.
        </p>
        <button className="demo-danger-button" onClick={() => setConfirm(true)}>
          Reset demonstration data
        </button>
      </section>
      <Dialog.Root onOpenChange={setConfirm} open={confirm}>
        <Dialog.Portal>
          <Dialog.Overlay className="demo-dialog-overlay" />
          <Dialog.Content className="demo-dialog">
            <Dialog.Title>Reset demonstration data?</Dialog.Title>
            <Dialog.Description>
              Local changes in this browser will be removed.
            </Dialog.Description>
            <div className="demo-dialog-actions">
              <button onClick={() => setConfirm(false)}>Cancel</button>
              <button
                className="demo-danger-button"
                onClick={() => {
                  reset();
                  setConfirm(false);
                  notify.success("Demonstration data reset.");
                }}
              >
                Reset data
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
function Usage() {
  const { state } = useDemo();
  const counts = demoCounts(state);
  return (
    <>
      <PageIntro
        title="Usage and Billing"
        description="Illustrative usage only. No payments or real billing data."
      />
      <div className="demo-metric-grid">
        <div className="demo-metric">
          <span>Demonstration plan</span>
          <strong>Sandbox</strong>
          <small>No charge</small>
        </div>
        <div className="demo-metric">
          <span>Resources</span>
          <strong>{counts.sources + counts.pipelines + counts.datasets}</strong>
          <small>Local records</small>
        </div>
        <div className="demo-metric">
          <span>AI requests</span>
          <strong>
            {
              state.messages.filter(
                (item) =>
                  item.workspaceId === state.activeWorkspaceId &&
                  item.role === "user",
              ).length
            }
          </strong>
          <small>Local demonstration</small>
        </div>
      </div>
    </>
  );
}

function Onboarding() {
  const { createWorkspace } = useDemo();
  const router = useRouter();
  const [flow, setFlow] = useState<
    "sign-in" | "register" | "recover" | "verify" | "invite" | "workspace"
  >("sign-in");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [workspaceName, setWorkspaceName] = useState("");
  const labels = {
    "sign-in": "Sign in",
    register: "Register",
    recover: "Recover password",
    verify: "Verify email",
    invite: "Accept invitation",
    workspace: "Create workspace",
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    window.setTimeout(() => {
      if (flow === "workspace" && workspaceName.trim())
        createWorkspace(workspaceName.trim());
      notify.info(
        `${labels[flow]} completed in demonstration mode. No identity provider was contacted.`,
      );
      setBusy(false);
      if (flow === "workspace" || flow === "sign-in")
        router.push(href("overview"));
    }, 600);
  };
  return (
    <>
      <PageIntro
        title="Onboarding"
        description="Explore identity screens without using real credentials or changing your live session."
      />
      <div className="demo-onboarding">
        <div
          className="demo-onboarding-tabs"
          role="tablist"
          aria-label="Demonstration identity flows"
        >
          {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
            <button
              aria-selected={flow === key}
              key={key}
              onClick={() => setFlow(key)}
              role="tab"
              type="button"
            >
              {labels[key]}
            </button>
          ))}
        </div>
        <section className="demo-panel">
          <div className="demo-onboarding-brand">
            <BrandLogo size={32} />
            <span>{BRAND.name} demonstration</span>
          </div>
          <h2>{labels[flow]}</h2>
          <p>
            Use example values only. Nothing entered here is saved or sent to a
            server.
          </p>
          <form className="demo-onboarding-form" onSubmit={submit}>
            {flow === "workspace" ? (
              <label>
                Workspace name
                <input
                  maxLength={60}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                  required
                  value={workspaceName}
                />
              </label>
            ) : (
              <label>
                Email address
                <input
                  autoComplete="off"
                  id="demo-password"
                  placeholder="name@company.com"
                  required
                  type="email"
                />
              </label>
            )}
            {["sign-in", "register"].includes(flow) && (
              <label>
                Password
                <div className="demo-password-field">
                  <input
                    autoComplete="off"
                    minLength={8}
                    placeholder="Enter your password"
                    required
                    type={visible ? "text" : "password"}
                  />
                  <button
                    aria-controls="demo-password"
                    aria-label={visible ? "Hide password" : "Show password"}
                    id="demo-password-toggle"
                    onClick={() => setVisible(!visible)}
                    type="button"
                  >
                    {visible ? (
                      <EyeOff aria-hidden="true" size={18} />
                    ) : (
                      <Eye aria-hidden="true" size={18} />
                    )}
                  </button>
                </div>
              </label>
            )}
            {flow === "invite" && (
              <label>
                Invitation code
                <input
                  maxLength={40}
                  placeholder="Enter invitation code"
                  required
                />
              </label>
            )}
            <button
              className="demo-primary-button"
              disabled={busy}
              type="submit"
            >
              {busy ? "Processing demonstration…" : labels[flow]}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}
