import {
  Activity,
  Archive,
  Bell,
  Boxes,
  CalendarDays,
  Cloud,
  Command,
  Cpu,
  CreditCard,
  Database,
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
  Settings,
  Shield,
  UserRound,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type DashboardCapability = {
  label: string;
  path: string;
  icon: LucideIcon;
  permission?: string;
  state: "available" | "planned";
};

export type DashboardNavigationGroup = {
  group: string;
  entries: DashboardCapability[];
};

export const dashboardNavigation: DashboardNavigationGroup[] = [
  {
    group: "Workspace",
    entries: [
      {
        label: "Overview",
        path: "overview",
        icon: Home,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Projects",
        path: "projects",
        icon: Layers3,
        permission: "projects.read",
        state: "available",
      },
      {
        label: "Onboarding",
        path: "onboarding",
        icon: LockKeyhole,
        permission: "workspace.read",
        state: "available",
      },
    ],
  },
  {
    group: "Data engineering",
    entries: [
      {
        label: "Data sources",
        path: "data-sources",
        icon: Database,
        permission: "data_sources.read",
        state: "available",
      },
      {
        label: "Connectors",
        path: "connectors",
        icon: Boxes,
        permission: "connectors.read",
        state: "available",
      },
      {
        label: "Pipelines",
        path: "pipelines",
        icon: Workflow,
        permission: "pipelines.read",
        state: "available",
      },
      {
        label: "Pipeline runs",
        path: "pipeline-runs",
        icon: Activity,
        permission: "pipelines.read",
        state: "available",
      },
      {
        label: "Schedules",
        path: "schedules",
        icon: CalendarDays,
        permission: "pipelines.read",
        state: "available",
      },
    ],
  },
  {
    group: "Data management",
    entries: [
      {
        label: "Datasets",
        path: "datasets",
        icon: Files,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Data catalog",
        path: "data-catalog",
        icon: ScanSearch,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Business glossary",
        path: "data-catalog/glossary",
        icon: FileText,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Data quality",
        path: "processing",
        icon: ListChecks,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Data lineage",
        path: "lineage",
        icon: GitBranch,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Cloud storage",
        path: "storage",
        icon: Cloud,
        permission: "storage.connections.read",
        state: "available",
      },
    ],
  },
  {
    group: "AI and knowledge",
    entries: [
      {
        label: "Knowledge bases",
        path: "knowledge-bases",
        icon: Layers3,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Documents",
        path: "documents",
        icon: FileText,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Embeddings",
        path: "embeddings",
        icon: Cpu,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Vector indexes",
        path: "vector-indexes",
        icon: Archive,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "AI playground",
        path: "ai-playground",
        icon: Command,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "Conversations",
        path: "conversations",
        icon: MessageSquare,
        permission: "datasets.read",
        state: "available",
      },
      {
        label: "AI evaluations",
        path: "ai-evaluations",
        icon: FlaskConical,
        permission: "datasets.read",
        state: "available",
      },
    ],
  },
  {
    group: "Operations",
    entries: [
      {
        label: "Monitoring",
        path: "monitoring",
        icon: Activity,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Services",
        path: "monitoring/services",
        icon: Server,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Pipeline health",
        path: "monitoring/pipelines",
        icon: Activity,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Data operations",
        path: "monitoring/data-operations",
        icon: Database,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Infrastructure",
        path: "monitoring/infrastructure",
        icon: Server,
        state: "available",
      },
      {
        label: "Alerts",
        path: "monitoring/alerts",
        icon: Bell,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Logs",
        path: "monitoring/logs",
        icon: ScrollText,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Traces",
        path: "monitoring/traces",
        icon: Activity,
        permission: "monitoring.read",
        state: "available",
      },
      {
        label: "Notifications",
        path: "notifications",
        icon: Bell,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Notification alerts",
        path: "notification-alerts",
        icon: Bell,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Alert rules",
        path: "notification-alert-rules",
        icon: ListChecks,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Escalation policies",
        path: "notification-escalation-policies",
        icon: Workflow,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Audit logs",
        path: "audit-logs",
        icon: KeyRound,
        permission: "audit_logs.read",
        state: "available",
      },
    ],
  },
  {
    group: "Administration",
    entries: [
      {
        label: "Settings",
        path: "settings",
        icon: Settings,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "Members",
        path: "members",
        icon: Users,
        permission: "members.read",
        state: "available",
      },
      {
        label: "Roles",
        path: "roles",
        icon: Shield,
        permission: "workspace.read",
        state: "available",
      },
      {
        label: "API keys",
        path: "api-keys",
        icon: KeyRound,
        permission: "api_keys.read",
        state: "available",
      },
      {
        label: "Credentials",
        path: "credentials",
        icon: LockKeyhole,
        permission: "credentials.read_metadata",
        state: "available",
      },
      {
        label: "Service accounts",
        path: "service-accounts",
        icon: UserRound,
        permission: "service_accounts.read",
        state: "available",
      },
      {
        label: "Embedding usage",
        path: "usage",
        icon: CreditCard,
        permission: "datasets.read",
        state: "available",
      },
    ],
  },
];

export function visibleNavigation(
  permissions: ReadonlySet<string>,
  includePlanned = false,
  onboardingCompleted = false,
): DashboardNavigationGroup[] {
  return dashboardNavigation
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) =>
          (entry.state !== "planned" || includePlanned) &&
          !(entry.path === "onboarding" && onboardingCompleted) &&
          (!entry.permission || permissions.has(entry.permission)),
      ),
    }))
    .filter((group) => group.entries.length > 0);
}

export function activeNavigationPath(
  workspacePath: string,
  groups: DashboardNavigationGroup[],
) {
  const path = workspacePath === "rag" ? "ai-playground" : workspacePath;
  return groups
    .flatMap((group) => group.entries)
    .filter((entry) => path === entry.path || path.startsWith(`${entry.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
}
