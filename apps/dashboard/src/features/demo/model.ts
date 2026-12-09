export const demoGroups = [
  { name: "Workspace", sections: ["overview", "onboarding"] },
  {
    name: "Data engineering",
    sections: [
      "data-sources",
      "connectors",
      "pipelines",
      "pipeline-runs",
      "schedules",
    ],
  },
  {
    name: "Data management",
    sections: [
      "datasets",
      "data-catalog",
      "data-quality",
      "lineage",
      "storage",
    ],
  },
  {
    name: "AI and knowledge",
    sections: [
      "knowledge-bases",
      "documents",
      "embeddings",
      "vector-indexes",
      "ai-playground",
      "conversations",
      "ai-evaluations",
    ],
  },
  {
    name: "Operations",
    sections: [
      "monitoring",
      "services",
      "alerts",
      "logs",
      "notifications",
      "audit-logs",
    ],
  },
  {
    name: "Administration",
    sections: [
      "settings",
      "members",
      "roles",
      "api-keys",
      "credentials",
      "service-accounts",
      "usage",
    ],
  },
] as const;

export type DemoSection = (typeof demoGroups)[number]["sections"][number];
export const allSections = demoGroups.flatMap(
  (group) => group.sections,
) as DemoSection[];
export const sectionTitle = (section: DemoSection) => {
  const special: Partial<Record<DemoSection, string>> = {
    lineage: "Data Lineage",
    storage: "Cloud Storage",
    notifications: "Notification Center",
    usage: "Usage and Billing",
  };
  return (
    special[section] ??
    section
      .split("-")
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(" ")
      .replace("Ai ", "AI ")
      .replace("Api ", "API ")
  );
};

export type DemoItem = {
  id: string;
  workspaceId: string;
  section: DemoSection;
  name: string;
  description: string;
  status: "active" | "pending" | "paused" | "failed" | "completed" | "running";
  createdAt: string;
  updatedAt: string;
  details?: string;
};
export type DemoWorkspace = { id: string; name: string };
export type DemoNotice = {
  id: string;
  workspaceId: string;
  title: string;
  section: DemoSection;
  read: boolean;
  createdAt: string;
};
export type DemoAudit = {
  id: string;
  action: string;
  resource: string;
  workspaceId: string;
  createdAt: string;
};
export type DemoMessage = {
  id: string;
  workspaceId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};
export type DemoState = {
  version: 1;
  workspaces: DemoWorkspace[];
  activeWorkspaceId: string;
  items: DemoItem[];
  notices: DemoNotice[];
  audit: DemoAudit[];
  messages: DemoMessage[];
};

const date = "2026-12-01T09:00:00.000Z";
const examples: Array<[DemoSection, string, DemoItem["status"], string]> = [
  ["data-sources", "Orders API", "active", "REST API · incremental sync"],
  [
    "data-sources",
    "Warehouse PostgreSQL",
    "active",
    "PostgreSQL · full refresh",
  ],
  ["connectors", "REST API", "active", "API connector · version 1.0"],
  ["connectors", "PostgreSQL", "active", "Database connector · version 1.0"],
  [
    "pipelines",
    "Orders to analytics",
    "active",
    "Extract, validate, transform, store",
  ],
  [
    "pipeline-runs",
    "Orders to analytics · run 001",
    "completed",
    "Completed in demonstration mode",
  ],
  [
    "pipeline-runs",
    "Warehouse refresh · run 002",
    "failed",
    "Failed simulated execution",
  ],
  [
    "pipeline-runs",
    "Orders API sync · run 003",
    "completed",
    "Completed simulated execution",
  ],
  ["schedules", "Daily orders", "active", "Every day at 09:00 UTC"],
  ["datasets", "Orders curated", "active", "CSV · 1,240 demonstration records"],
  ["data-catalog", "Orders curated", "active", "Owned by Data Engineering"],
  [
    "data-quality",
    "Orders completeness",
    "active",
    "Required order_id · 99.8%",
  ],
  ["storage", "orders-sample.csv", "active", "Gold / orders / sample"],
  [
    "knowledge-bases",
    "Operations handbook",
    "active",
    "3 demonstration documents",
  ],
  [
    "documents",
    "Pipeline runbook.pdf",
    "active",
    "Operations handbook · 12 chunks",
  ],
  [
    "embeddings",
    "Text embedding model",
    "active",
    "384 dimensions · demonstration only",
  ],
  [
    "vector-indexes",
    "Operations index",
    "active",
    "Cosine · 42 demonstration vectors",
  ],
  ["conversations", "Pipeline troubleshooting", "active", "2 messages"],
  [
    "ai-evaluations",
    "Operations retrieval set",
    "active",
    "3 demonstration test cases",
  ],
  ["services", "API Gateway", "active", "99.9% demonstration uptime"],
  ["services", "Object Storage", "active", "18 ms demonstration latency"],
  [
    "alerts",
    "Elevated queue depth",
    "pending",
    "Warning · demonstration scenario",
  ],
  ["logs", "Pipeline completed", "active", "INFO · run 001"],
  ["members", "Alex Morgan", "active", "Data Engineer · alex@example.invalid"],
  ["roles", "Data Engineer", "active", "Read and manage data resources"],
  [
    "api-keys",
    "Development key",
    "active",
    "Demo key metadata; no secret stored",
  ],
  [
    "credentials",
    "Orders API credential",
    "active",
    "Masked demonstration value",
  ],
  [
    "service-accounts",
    "Pipeline runner",
    "active",
    "Scoped demonstration identity",
  ],
];
export const seedDemoState: DemoState = {
  version: 1,
  workspaces: [
    { id: "northstar", name: "Northstar Analytics" },
    { id: "research", name: "Research Lab" },
  ],
  activeWorkspaceId: "northstar",
  items: examples.map(([section, name, status, description], index) => ({
    id: `seed-${index}`,
    workspaceId: "northstar",
    section,
    name,
    status,
    description,
    createdAt: date,
    updatedAt: date,
  })),
  notices: [
    {
      id: "welcome",
      workspaceId: "northstar",
      title: "Demonstration workspace ready",
      section: "overview",
      read: false,
      createdAt: date,
    },
  ],
  audit: [
    {
      id: "seed-audit-1",
      action: "Created",
      resource: "Orders API",
      workspaceId: "northstar",
      createdAt: "2026-12-05T09:15:00.000Z",
    },
    {
      id: "seed-audit-2",
      action: "Saved",
      resource: "Orders to analytics",
      workspaceId: "northstar",
      createdAt: "2026-12-06T10:20:00.000Z",
    },
    {
      id: "seed-audit-3",
      action: "Completed",
      resource: "Orders to analytics · run 001",
      workspaceId: "northstar",
      createdAt: "2026-12-07T12:35:00.000Z",
    },
  ],
  messages: [],
};

export function isDemoSection(value: string): value is DemoSection {
  return allSections.includes(value as DemoSection);
}
export function workspaceItems(
  state: DemoState,
  section: DemoSection,
): DemoItem[] {
  return state.items.filter(
    (item) =>
      item.workspaceId === state.activeWorkspaceId && item.section === section,
  );
}
export function demoCounts(state: DemoState) {
  return {
    sources: workspaceItems(state, "data-sources").length,
    pipelines: workspaceItems(state, "pipelines").length,
    datasets: workspaceItems(state, "datasets").length,
    knowledge: workspaceItems(state, "knowledge-bases").length,
    alerts: workspaceItems(state, "alerts").filter(
      (item) => item.status !== "paused",
    ).length,
  };
}
