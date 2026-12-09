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
        label: "Onboarding",
        path: "onboarding",
        icon: LockKeyhole,
        state: "planned",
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
        state: "planned",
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
        state: "planned",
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
        state: "planned",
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
        state: "planned",
      },
      {
        label: "Documents",
        path: "documents",
        icon: FileText,
        state: "planned",
      },
      { label: "Embeddings", path: "embeddings", icon: Cpu, state: "planned" },
      {
        label: "Vector indexes",
        path: "vector-indexes",
        icon: Archive,
        state: "planned",
      },
      {
        label: "AI playground",
        path: "ai-playground",
        icon: Command,
        state: "planned",
      },
      {
        label: "Conversations",
        path: "conversations",
        icon: MessageSquare,
        state: "planned",
      },
      {
        label: "AI evaluations",
        path: "ai-evaluations",
        icon: FlaskConical,
        state: "planned",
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
        state: "planned",
      },
      { label: "Services", path: "services", icon: Server, state: "planned" },
      { label: "Alerts", path: "alerts", icon: Bell, state: "planned" },
      { label: "Logs", path: "logs", icon: ScrollText, state: "planned" },
      {
        label: "Notifications",
        path: "notifications",
        icon: Bell,
        state: "planned",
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
      { label: "Members", path: "members", icon: Users, state: "planned" },
      { label: "Roles", path: "roles", icon: Shield, state: "planned" },
      { label: "API keys", path: "api-keys", icon: KeyRound, state: "planned" },
      {
        label: "Credentials",
        path: "credentials",
        icon: LockKeyhole,
        state: "planned",
      },
      {
        label: "Service accounts",
        path: "service-accounts",
        icon: UserRound,
        state: "planned",
      },
      {
        label: "Usage and billing",
        path: "usage",
        icon: CreditCard,
        state: "planned",
      },
    ],
  },
];

export function visibleNavigation(
  permissions: ReadonlySet<string>,
  includePlanned = true,
): DashboardNavigationGroup[] {
  return dashboardNavigation
    .map((group) => ({
      ...group,
      entries: group.entries.filter(
        (entry) =>
          (entry.state === "planned" ? includePlanned : true) &&
          (!entry.permission || permissions.has(entry.permission)),
      ),
    }))
    .filter((group) => group.entries.length > 0);
}
