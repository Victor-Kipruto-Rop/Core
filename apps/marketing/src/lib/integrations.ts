export type Integration = {
  name: string;
  category: string;
  description: string;
  status: "Supported";
};

export const MARKETING_INTEGRATIONS: Integration[] = [
  {
    name: "PostgreSQL",
    category: "Database",
    description: "Connect and ingest relational data.",
    status: "Supported",
  },
  {
    name: "MySQL",
    category: "Database",
    description: "Connect and ingest relational data.",
    status: "Supported",
  },
  {
    name: "MongoDB",
    category: "Database",
    description: "Connect and ingest document collections.",
    status: "Supported",
  },
  {
    name: "REST API",
    category: "API",
    description: "Read paginated data from HTTP APIs.",
    status: "Supported",
  },
  {
    name: "GraphQL",
    category: "API",
    description: "Read data from GraphQL endpoints.",
    status: "Supported",
  },
  {
    name: "CSV",
    category: "Files",
    description: "Ingest delimited tabular files.",
    status: "Supported",
  },
  {
    name: "JSON",
    category: "Files",
    description: "Ingest structured JSON documents.",
    status: "Supported",
  },
  {
    name: "Excel",
    category: "Files",
    description: "Read workbook data from supported files.",
    status: "Supported",
  },
  {
    name: "Parquet",
    category: "Files",
    description: "Ingest columnar data files.",
    status: "Supported",
  },
  {
    name: "PDF",
    category: "Files",
    description: "Extract content from supported PDF documents.",
    status: "Supported",
  },
  {
    name: "S3-compatible storage",
    category: "Storage",
    description: "Read objects through S3-compatible APIs.",
    status: "Supported",
  },
  {
    name: "RSS",
    category: "API",
    description: "Ingest items from RSS feeds.",
    status: "Supported",
  },
  {
    name: "Inbound webhooks",
    category: "Events",
    description: "Trigger ingestion from signed webhook events.",
    status: "Supported",
  },
  {
    name: "Google Drive",
    category: "Storage",
    description: "Import files from a connected Google Drive account.",
    status: "Supported",
  },
];
