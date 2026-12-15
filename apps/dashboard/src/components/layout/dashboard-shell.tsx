"use client";

import "./live-dashboard.css";

import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ChevronDown,
  Command,
  HelpCircle,
  Menu,
  Moon,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Monitor,
  Sun,
  X,
} from "lucide-react";
import { Command as CommandMenu } from "cmdk";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useState } from "react";
import {
  api,
  type ProjectEnvironmentName,
  type Workspace,
} from "@/lib/api/client";
import { visibleNavigation } from "@/config/capabilities";
import { formatSlug } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { authNotify } from "@/lib/notifications/auth-events";
import { BrandLogo } from "@/components/branding/brand-logo";
import { BRAND } from "@/lib/branding/brand-config";
import { queryKeys } from "@/lib/query-keys";
import { NotificationBell } from "@/features/notifications/notification-bell";
import { useActiveProjectContext } from "@/features/workspaces/active-project";
import { AccessDenied, ErrorState, LoadingState } from "../ui/feedback";
import { FoundationReadiness } from "../../features/overview/foundation-readiness";
import onboardingStyles from "@/features/onboarding/onboarding.module.css";

function routeFor(slug: string, path: string) {
  return `/w/${encodeURIComponent(slug)}/${path}`;
}

function BreadcrumbTrail({
  slug,
  pathname,
  workspace,
  permissions,
}: {
  slug: string;
  pathname: string;
  workspace?: Workspace;
  permissions: ReadonlySet<string>;
}) {
  const segments = pathname.split("/").filter(Boolean).slice(2);
  const workspaceId = workspace?.id ?? "";
  const pipelineId = segments[0] === "pipelines" ? segments[1] : undefined;
  const datasetId = segments[0] === "datasets" ? segments[1] : undefined;
  const runId = segments[0] === "pipeline-runs" ? segments[1] : undefined;
  const pipelineQuery = useQuery({
    queryKey: queryKeys.pipeline(workspaceId, pipelineId ?? ""),
    queryFn: async ({ signal }) => {
      if (!pipelineId) throw new Error("Pipeline is no longer available.");
      return (await api.pipeline(workspaceId, pipelineId, signal)).data;
    },
    enabled: Boolean(
      workspaceId && pipelineId && permissions.has("pipelines.read"),
    ),
    retry: false,
  });
  const datasetQuery = useQuery({
    queryKey: queryKeys.dataset(workspaceId, datasetId ?? ""),
    queryFn: async ({ signal }) => {
      if (!datasetId) throw new Error("Dataset is no longer available.");
      return (await api.dataset(workspaceId, datasetId, signal)).data;
    },
    enabled: Boolean(
      workspaceId && datasetId && permissions.has("datasets.read"),
    ),
    retry: false,
  });
  const runQuery = useQuery({
    queryKey: queryKeys.pipelineRun(workspaceId, runId ?? ""),
    queryFn: async ({ signal }) => {
      if (!runId) throw new Error("Pipeline run is no longer available.");
      return (await api.pipelineRun(workspaceId, runId, signal)).data;
    },
    enabled: Boolean(workspaceId && runId && permissions.has("pipelines.read")),
    retry: false,
  });
  const names: Record<string, string> = {
    overview: "Overview",
    "data-sources": "Data sources",
    connectors: "Connectors",
    pipelines: "Pipelines",
    "pipeline-runs": "Pipeline runs",
    datasets: "Datasets",
    "data-catalog": "Data catalog",
    glossary: "Business glossary",
    storage: "Cloud storage",
    processing: "Processing",
    "audit-logs": "Audit logs",
    monitoring: "Monitoring",
    services: "Services",
    "data-operations": "Data operations",
    infrastructure: "Infrastructure",
    alerts: "Alerts",
    logs: "Logs",
    traces: "Traces",
    settings: "Settings",
    versions: "Versions",
  };
  const items = [
    {
      label: workspace?.name ?? formatSlug(slug),
      href: routeFor(slug, "overview"),
    },
    ...segments.map((segment, index) => {
      const isLast = index === segments.length - 1;
      const resourceLabel =
        index === 1 && segments[0] === "pipelines"
          ? pipelineQuery.data?.name
          : index === 1 && segments[0] === "datasets"
            ? datasetQuery.data?.name
            : index === 1 && segments[0] === "pipeline-runs"
              ? runQuery.data?.pipeline_name
              : undefined;
      const label =
        resourceLabel ??
        names[segment] ??
        (index === 1 &&
        ["pipelines", "datasets", "pipeline-runs"].includes(segments[0])
          ? "Details"
          : segment.length > 30
            ? "Details"
            : formatSlug(segment));
      const href = isLast
        ? undefined
        : routeFor(slug, segments.slice(0, index + 1).join("/"));
      return { label, href };
    }),
  ];
  return (
    <nav aria-label="Workspace breadcrumb" className="top-breadcrumbs">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`}>
          {index > 0 && <span aria-hidden="true">/</span>}
          {item.href ? (
            <Link href={item.href}>{item.label}</Link>
          ) : (
            <span aria-current="page">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function ThemeButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <button
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      className="icon-button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      type="button"
    >
      {dark ? (
        <Sun aria-hidden="true" size={17} />
      ) : (
        <Moon aria-hidden="true" size={17} />
      )}
    </button>
  );
}

function CommandPalette({
  open,
  setOpen,
  slug,
  workspaceId,
  workspaces,
  permissions,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  slug: string;
  workspaceId: string;
  workspaces: Workspace[];
  permissions: ReadonlySet<string>;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const normalizedSearch = debouncedSearch.trim();
  const shouldSearch = open && normalizedSearch.length >= 2;
  const groups = visibleNavigation(permissions, false);
  const workspaceSearch = useQuery({
    queryKey: queryKeys.workspaceSearch(normalizedSearch),
    queryFn: async ({ signal }) =>
      (await api.workspaces(normalizedSearch, signal)).data,
    enabled: shouldSearch,
  });
  const dataSourcesSearch = useQuery({
    queryKey: queryKeys.commandSearch(
      workspaceId,
      "data-sources",
      normalizedSearch,
    ),
    queryFn: ({ signal }) =>
      api.dataSources(workspaceId, 1, signal, normalizedSearch),
    enabled: shouldSearch && permissions.has("data_sources.read"),
  });
  const pipelinesSearch = useQuery({
    queryKey: queryKeys.commandSearch(
      workspaceId,
      "pipelines",
      normalizedSearch,
    ),
    queryFn: ({ signal }) =>
      api.pipelines(workspaceId, { search: normalizedSearch, signal }),
    enabled: shouldSearch && permissions.has("pipelines.read"),
  });
  const datasetsSearch = useQuery({
    queryKey: queryKeys.commandSearch(
      workspaceId,
      "datasets",
      normalizedSearch,
    ),
    queryFn: ({ signal }) =>
      api.datasets(workspaceId, { search: normalizedSearch, signal }),
    enabled: shouldSearch && permissions.has("datasets.read"),
  });
  const searchedWorkspaces = shouldSearch
    ? (workspaceSearch.data ?? [])
    : workspaces;
  const { setTheme } = useTheme();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setDebouncedSearch("");
    }
  }, [open]);

  const switchWorkspace = (target: Workspace) => {
    setOpen(false);
    if (target.slug === slug) return;
    void queryClient.cancelQueries({ queryKey: ["workspace"] }).then(() => {
      queryClient.removeQueries({ queryKey: ["workspace"] });
      router.push(routeFor(target.slug, "overview"));
    });
  };

  const searchingResources =
    shouldSearch &&
    (workspaceSearch.isFetching ||
      dataSourcesSearch.isFetching ||
      pipelinesSearch.isFetching ||
      datasetsSearch.isFetching);
  const resourceSearchError =
    (permissions.has("data_sources.read") && dataSourcesSearch.isError) ||
    (permissions.has("pipelines.read") && pipelinesSearch.isError) ||
    (permissions.has("datasets.read") && datasetsSearch.isError);
  const resourceResults = [
    ...(dataSourcesSearch.data?.data ?? []).slice(0, 5).map((source) => ({
      key: `source:${source.id}`,
      label: source.name,
      detail: "Data source",
      href: `${routeFor(slug, "data-sources")}?search=${encodeURIComponent(source.name)}`,
    })),
    ...(pipelinesSearch.data?.data ?? []).slice(0, 5).map((pipeline) => ({
      key: `pipeline:${pipeline.id}`,
      label: pipeline.name,
      detail: "Pipeline",
      href: routeFor(slug, `pipelines/${encodeURIComponent(pipeline.id)}`),
    })),
    ...(datasetsSearch.data?.data ?? []).slice(0, 5).map((dataset) => ({
      key: `dataset:${dataset.id}`,
      label: dataset.name,
      detail: "Dataset",
      href: routeFor(slug, `datasets/${encodeURIComponent(dataset.id)}`),
    })),
  ];

  return (
    <Dialog.Root onOpenChange={setOpen} open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay command-overlay" />
        <Dialog.Content aria-describedby={undefined} className="command-dialog">
          <Dialog.Title className="sr-only">Command menu</Dialog.Title>
          <CommandMenu label="Search navigation, resources, and workspaces">
            <div className="command-input-wrap">
              <Search aria-hidden="true" size={18} />
              <CommandMenu.Input
                autoFocus
                onValueChange={setSearch}
                placeholder="Search pages, resources, and workspaces…"
                value={search}
              />
              <kbd>ESC</kbd>
            </div>
            <CommandMenu.List>
              <CommandMenu.Empty>
                No commands match your search.
              </CommandMenu.Empty>
              {groups.map((group) => (
                <CommandMenu.Group heading={group.group} key={group.group}>
                  {group.entries.map((item) => {
                    const Icon = item.icon;
                    return (
                      <CommandMenu.Item
                        key={item.path}
                        onSelect={() => {
                          router.push(routeFor(slug, item.path));
                          setOpen(false);
                        }}
                      >
                        <Icon aria-hidden="true" size={16} />
                        {item.label}
                      </CommandMenu.Item>
                    );
                  })}
                </CommandMenu.Group>
              ))}
              <CommandMenu.Group heading="Workspaces">
                <CommandMenu.Item
                  onSelect={() => {
                    router.push("/workspaces/new");
                    setOpen(false);
                  }}
                  value="create workspace"
                >
                  <Building2 aria-hidden="true" size={16} />
                  Create workspace
                </CommandMenu.Item>
                {searchedWorkspaces.slice(0, 10).map((workspace) => (
                  <CommandMenu.Item
                    key={workspace.id}
                    onSelect={() => switchWorkspace(workspace)}
                    value={`${workspace.name} ${workspace.slug}`}
                  >
                    <span className="workspace-choice-mark" aria-hidden="true">
                      {workspace.name.slice(0, 1).toUpperCase()}
                    </span>
                    {workspace.name}
                    {workspace.slug === slug && <small>Current</small>}
                  </CommandMenu.Item>
                ))}
                {shouldSearch && workspaceSearch.isError && (
                  <div className="command-message" role="status">
                    Workspace search is unavailable.
                  </div>
                )}
              </CommandMenu.Group>
              {shouldSearch && (
                <CommandMenu.Group heading="Resources">
                  {resourceResults.map((item) => (
                    <CommandMenu.Item
                      key={item.key}
                      onSelect={() => {
                        setOpen(false);
                        window.setTimeout(() => router.push(item.href), 50);
                      }}
                      value={`${item.label} ${item.detail}`}
                    >
                      <Search aria-hidden="true" size={15} />
                      <span>{item.label}</span>
                      <small>{item.detail}</small>
                    </CommandMenu.Item>
                  ))}
                  {searchingResources && (
                    <div
                      className="command-message"
                      role="status"
                      aria-live="polite"
                    >
                      Searching authorized resources…
                    </div>
                  )}
                  {resourceSearchError && (
                    <div className="command-message" role="alert">
                      Resource search failed. Try again or open the resource
                      list.
                    </div>
                  )}
                  {resourceResults.length === 0 &&
                    !searchingResources &&
                    !resourceSearchError && (
                      <div className="command-message" role="status">
                        No matching resources found.
                      </div>
                    )}
                </CommandMenu.Group>
              )}
              <CommandMenu.Group heading="Preferences">
                <CommandMenu.Item
                  onSelect={() => {
                    setTheme("light");
                    setOpen(false);
                  }}
                >
                  <Sun aria-hidden="true" size={16} /> Use light theme
                </CommandMenu.Item>
                <CommandMenu.Item
                  onSelect={() => {
                    setTheme("dark");
                    setOpen(false);
                  }}
                >
                  <Moon aria-hidden="true" size={16} /> Use dark theme
                </CommandMenu.Item>
                <CommandMenu.Item
                  onSelect={() => {
                    setTheme("system");
                    setOpen(false);
                  }}
                >
                  <Monitor aria-hidden="true" size={16} /> Use system theme
                </CommandMenu.Item>
              </CommandMenu.Group>
            </CommandMenu.List>
          </CommandMenu>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function WorkspaceSelect({
  slug,
  workspaces,
}: {
  slug: string;
  workspaces: Workspace[];
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  return (
    <label className="workspace-select-label">
      <span className="sr-only">Workspace</span>
      <select
        aria-label="Switch workspace"
        className="workspace-select"
        onChange={(event) => {
          const target = workspaces.find(
            (workspace) => workspace.slug === event.target.value,
          );
          if (!target || target.slug === slug) return;
          void queryClient
            .cancelQueries({ queryKey: ["workspace"] })
            .then(() => {
              queryClient.removeQueries({ queryKey: ["workspace"] });
              router.push(routeFor(target.slug, "overview"));
            });
        }}
        value={slug}
      >
        {workspaces.map((workspace) => (
          <option key={workspace.id} value={workspace.slug}>
            {workspace.name}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="workspace-select-icon"
        size={14}
      />
    </label>
  );
}

function ProjectContextSwitcher({
  workspaceId,
  workspaceSlug,
  enabled,
}: {
  workspaceId: string;
  workspaceSlug: string;
  enabled: boolean;
}) {
  const { projectId, environment, setProjectId, setEnvironment } =
    useActiveProjectContext(workspaceId);
  const projectsQuery = useQuery({
    queryKey: ["workspace", workspaceId, "projects"],
    queryFn: ({ signal }) => api.projects(workspaceId, signal),
    enabled,
    retry: false,
  });
  const projects = useMemo(
    () => projectsQuery.data ?? [],
    [projectsQuery.data],
  );
  const selectedProject = projects.find((project) => project.id === projectId);
  const environmentsQuery = useQuery({
    queryKey: ["workspace", workspaceId, "project", projectId, "environments"],
    queryFn: () => api.projectEnvironments(workspaceId, projectId),
    enabled: Boolean(enabled && selectedProject),
    retry: false,
  });

  useEffect(() => {
    if (!enabled || projectsQuery.isPending || projectsQuery.isError) return;
    const activeProject = projects.find(
      (project) => project.id === projectId && project.status === "active",
    );
    if (activeProject) return;
    const firstActiveProject = projects.find(
      (project) => project.status === "active",
    );
    setProjectId(firstActiveProject?.id ?? "");
  }, [
    enabled,
    projectId,
    projects,
    projectsQuery.isError,
    projectsQuery.isPending,
    setProjectId,
  ]);

  useEffect(() => {
    const environments = environmentsQuery.data ?? [];
    if (
      environmentsQuery.isPending ||
      environmentsQuery.isError ||
      environments.some((item) => item.name === environment)
    ) {
      return;
    }
    setEnvironment("development");
  }, [
    environment,
    environmentsQuery.data,
    environmentsQuery.isError,
    environmentsQuery.isPending,
    setEnvironment,
  ]);

  if (!enabled) return null;
  if (projectsQuery.isError) {
    return (
      <span className="project-context-error" role="alert">
        Project context unavailable
      </span>
    );
  }
  if (projectsQuery.isPending) {
    return (
      <span className="project-context-loading" role="status">
        Loading projects
      </span>
    );
  }
  if (projects.length === 0) {
    return (
      <Link
        className="project-context-empty"
        href={routeFor(workspaceSlug, "projects")}
      >
        Create a project
      </Link>
    );
  }

  const environmentNames: ProjectEnvironmentName[] = [
    "development",
    "staging",
    "production",
  ];
  return (
    <div className="project-context-controls">
      <label>
        <span className="sr-only">Active project</span>
        <select
          aria-label="Active project context"
          disabled={projectsQuery.isPending}
          onChange={(event) => setProjectId(event.target.value)}
          value={selectedProject?.id ?? ""}
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      {environmentsQuery.isError && (
        <span className="project-context-error" role="alert">
          Environment context unavailable
        </span>
      )}
      <label className="project-environment-select">
        <span className="sr-only">Active environment</span>
        <select
          aria-label="Active environment context"
          disabled={!selectedProject}
          onChange={(event) =>
            setEnvironment(event.target.value as ProjectEnvironmentName)
          }
          value={environment}
        >
          {environmentNames.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Sidebar({
  slug,
  workspaces,
  collapsed,
  setCollapsed,
  permissions,
  mobile = false,
  onNavigate,
}: {
  slug: string;
  workspaces: Workspace[];
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  permissions: Set<string>;
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <aside
      className={`sidebar ${collapsed && !mobile ? "sidebar-collapsed" : ""} ${mobile ? "sidebar-mobile" : ""}`}
    >
      <Link
        aria-label={
          collapsed && !mobile
            ? `${BRAND.name} - Workspace overview`
            : undefined
        }
        className="sidebar-brand"
        href={routeFor(slug, "overview")}
        onClick={onNavigate}
        title={
          collapsed && !mobile
            ? `${BRAND.name} - Workspace overview`
            : undefined
        }
      >
        <div className="brand-mark">
          <BrandLogo aria-hidden="true" />
        </div>
        {(!collapsed || mobile) && (
          <div className="brand-copy">
            <strong>{BRAND.name}</strong>
            <span>Workspace console</span>
          </div>
        )}
      </Link>
      {(!collapsed || mobile) && (
        <div className="sidebar-workspace">
          <span>Workspace</span>
          <WorkspaceSelect slug={slug} workspaces={workspaces} />
          <Link href="/workspaces/new">
            <Plus aria-hidden="true" size={14} /> New workspace
          </Link>
        </div>
      )}
      <nav aria-label="Primary navigation" className="sidebar-nav">
        {visibleNavigation(permissions).map((group) => {
          return (
            <section
              aria-label={group.group}
              className="nav-group"
              key={group.group}
            >
              {(!collapsed || mobile) && <h2>{group.group}</h2>}
              {group.entries.map((entry) => {
                const Icon = entry.icon;
                const active =
                  pathname === routeFor(slug, entry.path) ||
                  pathname.startsWith(`${routeFor(slug, entry.path)}/`);
                const unavailable = entry.state === "planned";
                const content = (
                  <>
                    <Icon aria-hidden="true" size={18} />
                    {(!collapsed || mobile) && <span>{entry.label}</span>}
                    {unavailable && (!collapsed || mobile) && (
                      <small>Planned</small>
                    )}
                  </>
                );
                return unavailable ? (
                  <span
                    aria-disabled="true"
                    className="nav-link nav-link-disabled"
                    key={entry.path}
                    title={`${entry.label} is planned for a later phase.`}
                  >
                    {content}
                  </span>
                ) : (
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={`nav-link ${active ? "nav-link-active" : ""}`}
                    href={routeFor(slug, entry.path)}
                    key={entry.path}
                    onClick={onNavigate}
                    title={collapsed && !mobile ? entry.label : undefined}
                  >
                    {content}
                  </Link>
                );
              })}
            </section>
          );
        })}
      </nav>
      <div className="sidebar-footer">
        {(!collapsed || mobile) && (
          <div className="sidebar-status">
            <span>Workspace-scoped view</span>
          </div>
        )}
        {!mobile && (
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="sidebar-collapse"
            onClick={() => setCollapsed(!collapsed)}
            type="button"
          >
            {collapsed ? (
              <PanelLeftOpen aria-hidden="true" size={17} />
            ) : (
              <PanelLeftClose aria-hidden="true" size={17} />
            )}
            {!collapsed && <span>Collapse sidebar</span>}
          </button>
        )}
      </div>
    </aside>
  );
}

export function DashboardShell({
  children,
  workspaceSlug,
}: {
  children: React.ReactNode;
  workspaceSlug: string;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const onboardingParameter = searchParams.get("onboarding");
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const workspaceQuery = useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async ({ signal }) =>
      (await api.workspaces(undefined, signal)).data,
  });
  const workspace = workspaceQuery.data?.find(
    (item) => item.slug === workspaceSlug,
  );
  const identityQuery = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.me(signal),
    retry: false,
  });
  const accessQuery = useQuery({
    queryKey: queryKeys.access(workspace?.id ?? workspaceSlug),
    queryFn: async ({ signal }) => {
      if (!workspace) throw new Error("Workspace not found");
      return (await api.workspaceContext(workspace.id, signal)).data;
    },
    enabled: Boolean(workspace),
  });
  const permissions = useMemo(
    () => new Set(accessQuery.data?.permissions ?? []),
    [accessQuery.data?.permissions],
  );
  const onboardingPath = `/onboarding/${encodeURIComponent(workspaceSlug)}`;
  const legacyOnboardingPath = routeFor(workspaceSlug, "onboarding");
  const sourceSetupPath = routeFor(workspaceSlug, "data-sources");
  const setupResourcePaths = [
    sourceSetupPath,
    routeFor(workspaceSlug, "storage"),
    routeFor(workspaceSlug, "pipelines"),
  ];
  const onboardingCompleted = accessQuery.data?.onboarding_completed;
  const ownerOnboardingResource =
    onboardingCompleted === false &&
    accessQuery.data?.role === "owner" &&
    setupResourcePaths.includes(pathname) &&
    onboardingParameter === "1";

  useEffect(() => {
    if (
      onboardingCompleted === false &&
      pathname !== onboardingPath &&
      pathname !== legacyOnboardingPath &&
      !ownerOnboardingResource
    ) {
      router.replace(onboardingPath);
    } else if (
      onboardingCompleted === true &&
      [onboardingPath, legacyOnboardingPath].includes(pathname)
    ) {
      router.replace(routeFor(workspaceSlug, "overview"));
    }
  }, [
    onboardingCompleted,
    onboardingParameter,
    legacyOnboardingPath,
    onboardingPath,
    ownerOnboardingResource,
    pathname,
    router,
    workspaceSlug,
  ]);

  useEffect(() => {
    try {
      setCollapsed(
        localStorage.getItem("data-platform.sidebar-collapsed") === "true",
      );
    } catch {
      notify.info("Sidebar preference could not be restored.");
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        "data-platform.sidebar-collapsed",
        String(collapsed),
      );
    } catch {
      notify.info("Sidebar preference could not be saved.");
    }
  }, [collapsed]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (workspaceQuery.isPending)
    return <LoadingState label="Opening workspace" />;
  if (workspaceQuery.isError) {
    return (
      <div className="page-content">
        <FoundationReadiness />
        <ErrorState
          error={workspaceQuery.error}
          onRetry={() => void workspaceQuery.refetch()}
        />
      </div>
    );
  }
  if (!workspace) {
    return (
      <div className="page-content">
        <div className="inline-alert error-alert" role="alert">
          This workspace is unavailable or you no longer have access.
          <Link href="/">Choose another workspace</Link>
        </div>
      </div>
    );
  }
  if (accessQuery.isPending)
    return <LoadingState label="Checking workspace access" />;
  if (accessQuery.isError) {
    if ("status" in accessQuery.error && accessQuery.error.status === 403) {
      return (
        <div className="page-content">
          <AccessDenied />
        </div>
      );
    }
    return (
      <div className="page-content">
        <FoundationReadiness />
        <ErrorState
          error={accessQuery.error}
          onRetry={() => void accessQuery.refetch()}
        />
      </div>
    );
  }
  if (!permissions.has("workspace.read")) {
    return (
      <div className="page-content">
        <AccessDenied />
      </div>
    );
  }
  if (
    (onboardingCompleted === false &&
      pathname !== onboardingPath &&
      pathname !== legacyOnboardingPath &&
      !ownerOnboardingResource) ||
    (onboardingCompleted === true && pathname === onboardingPath)
  ) {
    return <LoadingState label="Preparing workspace" />;
  }
  if (ownerOnboardingResource) {
    return (
      <div className={onboardingStyles.page}>
        <header className={onboardingStyles.header}>
          <Link
            className={onboardingStyles.resourceBack}
            href={`/onboarding/${encodeURIComponent(workspaceSlug)}`}
          >
            <BrandLogo aria-hidden="true" />
            <span>Back to setup</span>
          </Link>
          <span>{workspace.name}</span>
        </header>
        {children}
      </div>
    );
  }

  const accountName =
    identityQuery.data?.display_name || identityQuery.data?.email || "Account";
  return (
    <div className={`app-shell ${collapsed ? "app-shell-collapsed" : ""}`}>
      <Sidebar
        collapsed={collapsed}
        permissions={permissions}
        setCollapsed={setCollapsed}
        slug={workspaceSlug}
        workspaces={workspaceQuery.data ?? []}
      />
      <div className="main-column">
        <header className="app-header">
          <button
            aria-label="Open navigation"
            className="icon-button mobile-menu-button"
            onClick={() => setMobileOpen(true)}
            type="button"
          >
            <Menu aria-hidden="true" size={19} />
          </button>
          <BreadcrumbTrail
            pathname={pathname}
            slug={workspaceSlug}
            workspace={workspace}
            permissions={permissions}
          />
          <span className="live-header-badge">Live workspace</span>
          <div className="header-controls">
            <button
              aria-label="Search pages and resources K"
              aria-keyshortcuts="Control+K Meta+K"
              className="command-trigger"
              onClick={() => setPaletteOpen(true)}
              type="button"
            >
              <Search aria-hidden="true" size={16} />
              <span>Search pages and resources</span>
              <kbd aria-hidden="true">
                <Command aria-hidden="true" size={11} /> K
              </kbd>
            </button>
            <ProjectContextSwitcher
              enabled={permissions.has("projects.read")}
              workspaceId={workspace.id}
              workspaceSlug={workspaceSlug}
            />
            <ThemeButton />
            <NotificationBell
              workspaceId={workspace.id}
              workspaceSlug={workspaceSlug}
            />
            <Link
              className="icon-button help-button"
              aria-label="Frontend guide"
              href="/help"
            >
              <HelpCircle aria-hidden="true" size={17} />
            </Link>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger
                className="avatar-button"
                title="Account menu"
              >
                <span>{accountName.slice(0, 1).toUpperCase()}</span>
                <span className="avatar-name">{accountName}</span>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  className="dropdown-content"
                  sideOffset={8}
                >
                  <DropdownMenu.Label className="dropdown-label">
                    <span>{accountName}</span>
                    {identityQuery.data?.email && (
                      <small>{identityQuery.data.email}</small>
                    )}
                  </DropdownMenu.Label>
                  <DropdownMenu.Separator className="dropdown-separator" />
                  <DropdownMenu.Item
                    className="dropdown-item"
                    onSelect={() => {
                      queryClient.clear();
                      void fetch("/api/auth/logout", { method: "POST" })
                        .then((response) => {
                          if (!response.ok)
                            throw new Error("Logout request failed.");
                          window.location.assign("/");
                        })
                        .catch(() => authNotify.emit("AUTH_LOGOUT_FAILED"));
                    }}
                  >
                    Sign out
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </header>
        {children}
      </div>
      <CommandPalette
        open={paletteOpen}
        setOpen={setPaletteOpen}
        slug={workspaceSlug}
        workspaceId={workspace.id}
        workspaces={workspaceQuery.data ?? []}
        permissions={permissions}
      />
      <Dialog.Root onOpenChange={setMobileOpen} open={mobileOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay mobile-overlay" />
          <Dialog.Content
            aria-label="Mobile navigation"
            className="mobile-navigation"
          >
            <div className="mobile-nav-head">
              <Dialog.Title>Navigation</Dialog.Title>
              <Dialog.Close
                aria-label="Close navigation"
                className="icon-button"
              >
                <X aria-hidden="true" size={18} />
              </Dialog.Close>
            </div>
            <Sidebar
              collapsed={false}
              mobile
              onNavigate={() => setMobileOpen(false)}
              permissions={permissions}
              setCollapsed={setCollapsed}
              slug={workspaceSlug}
              workspaces={workspaceQuery.data ?? []}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
