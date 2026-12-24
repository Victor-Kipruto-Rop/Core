export const resourceSections = {
  schedules: {
    title: "Schedules",
    permission: "pipelines.read",
    description:
      "Inspect recurring runs and open the pipeline to manage its schedule.",
  },
  lineage: {
    title: "Data lineage",
    permission: "datasets.read",
    description:
      "Follow the source and processing steps Core recorded for a dataset.",
  },
  documents: {
    title: "Documents",
    permission: "datasets.read",
    description:
      "Browse indexed documents you are allowed to see in each knowledge base.",
  },
  embeddings: {
    title: "Embeddings",
    permission: "datasets.read",
    description: "Review embedding models, dimensions, and indexing jobs.",
  },
  "vector-indexes": {
    title: "Vector indexes",
    permission: "datasets.read",
    description: "Inspect the search index visible to your workspace role.",
  },
  usage: {
    title: "Embedding usage",
    permission: "datasets.read",
    description:
      "Review estimated workspace token use and spend. These figures are not invoices.",
  },
  members: {
    title: "Members",
    permission: "members.read",
    description: "See who belongs to this workspace and which roles they hold.",
  },
  roles: {
    title: "Roles",
    permission: "workspace.read",
    description: "Inspect the roles returned by Core’s authorization service.",
  },
  "api-keys": {
    title: "API keys",
    permission: "api_keys.read",
    description:
      "Review key prefixes, permissions, and expiry. Secret values are not returned.",
  },
  credentials: {
    title: "Credentials",
    permission: "credentials.read_metadata",
    description:
      "Inspect credential names and types without exposing stored secrets.",
  },
  "service-accounts": {
    title: "Service accounts",
    permission: "service_accounts.read",
    description:
      "Review machine identities and the permissions they have in this workspace.",
  },
} as const;

export type ResourceSection = keyof typeof resourceSections;

export function isResourceSection(value: string): value is ResourceSection {
  return Object.hasOwn(resourceSections, value);
}
