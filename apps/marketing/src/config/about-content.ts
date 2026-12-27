import {
  Activity,
  Boxes,
  Braces,
  Building2,
  Cloud,
  Code2,
  Database,
  FileCheck2,
  GitBranch,
  Layers3,
  LockKeyhole,
  Network,
  Search,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type AboutAvailability = "Implemented" | "In development" | "Planned";

export type AboutTeamProfile = {
  name: string;
  role: string;
  biography: string;
  image: string;
  imageAlt: string;
  linkedinUrl?: string;
  githubUrl?: string;
};

export const aboutContent = {
  seo: {
    title: "About Core",
    description:
      "Learn about Core's purpose, engineering principles and approach to unified data infrastructure.",
  },
  hero: {
    eyebrow: "About Core",
    title: "Building the infrastructure behind better data.",
    description:
      "Core is building a unified data infrastructure platform that simplifies how individuals, developers and organizations connect, process, manage and deliver data across modern technology environments.",
  },
  overview: {
    eyebrow: "Who we are",
    title: "Making data infrastructure simpler.",
    paragraphs: [
      "Core brings data integration, processing, workflow orchestration, storage, monitoring and knowledge workflows into a shared platform.",
      "The goal is to help people spend less time managing disconnected tools and more time building reliable data systems.",
    ],
    pillars: [
      {
        title: "Unified infrastructure",
        description:
          "Bring essential data engineering capabilities together in one platform.",
        icon: Boxes,
      },
      {
        title: "Flexible architecture",
        description:
          "Work with supported cloud environments, private infrastructure and existing technology ecosystems.",
        icon: Cloud,
      },
      {
        title: "Engineering-first",
        description:
          "Build workflows that are observable, maintainable and practical.",
        icon: Braces,
      },
    ],
  },
  purpose: {
    eyebrow: "Why Core exists",
    title: "Data infrastructure should not be unnecessarily complicated.",
    challenges: [
      {
        title: "Fragmented tooling",
        description:
          "Ingestion, processing, orchestration, storage and monitoring can become separate toolchains.",
      },
      {
        title: "Complex integrations",
        description:
          "Connecting databases, APIs, files and applications often requires substantial custom engineering.",
      },
      {
        title: "Operational overhead",
        description:
          "Maintaining pipelines, dependencies, executions and environments takes engineering time.",
      },
      {
        title: "Limited visibility",
        description:
          "Disconnected systems make it harder to understand data quality, failures and infrastructure performance.",
      },
      {
        title: "Infrastructure constraints",
        description:
          "Organizations need choices for cloud providers, storage systems and execution environments.",
      },
      {
        title: "Growing requirements",
        description:
          "Analytics, automation, streaming and AI workloads place new demands on data infrastructure.",
      },
    ],
    conclusion:
      "Core brings these capabilities together through a unified, modular platform. It is designed to reduce unnecessary complexity, not claim to eliminate every infrastructure challenge.",
  },
  missionVision: [
    {
      eyebrow: "Our mission",
      statement:
        "Make reliable data infrastructure accessible, manageable and extensible for individuals, developers and organizations.",
    },
    {
      eyebrow: "Our vision",
      statement:
        "Build a connected data ecosystem where organizations can manage their data lifecycle across supported infrastructure without unnecessary complexity.",
    },
  ],
  missionPrinciples: [
    "Simplify data engineering",
    "Improve infrastructure accessibility",
    "Enable reliable data operations",
    "Support interoperability",
    "Empower developers and data teams",
    "Reduce unnecessary complexity",
  ],
  platformFlow: [
    "Data sources",
    "Core platform",
    "Processing and orchestration",
    "Storage and governance",
    "Analytics, applications and AI",
  ],
  capabilities: [
    {
      title: "Data integration",
      description:
        "Connect supported databases, APIs, files, cloud storage and external applications.",
      availability: "Implemented",
      icon: Database,
    },
    {
      title: "Pipelines and workflows",
      description:
        "Configure reusable data workflows and coordinate processing runs.",
      availability: "Implemented",
      icon: Workflow,
    },
    {
      title: "Processing and quality",
      description:
        "Transform, validate and profile datasets with workflow-level visibility.",
      availability: "Implemented",
      icon: FileCheck2,
    },
    {
      title: "Storage and catalog",
      description:
        "Manage datasets, object storage connections and searchable data metadata.",
      availability: "Implemented",
      icon: Layers3,
    },
    {
      title: "Monitoring and operations",
      description:
        "Inspect service and workflow health through configured monitoring tools.",
      availability: "Implemented",
      icon: Activity,
    },
    {
      title: "Knowledge workflows",
      description:
        "Process documents and build retrieval workflows; provider and deployment availability varies.",
      availability: "In development",
      icon: Search,
    },
    {
      title: "Access and governance",
      description:
        "Apply workspace authorization, role permissions and audit events to protected operations.",
      availability: "Implemented",
      icon: LockKeyhole,
    },
  ] satisfies {
    title: string;
    description: string;
    availability: AboutAvailability;
    icon: LucideIcon;
  }[],
  engineeringPrinciples: [
    {
      title: "Reliability by design",
      description:
        "Make failures understandable and support predictable recovery, validation and operational safeguards.",
    },
    {
      title: "Modularity",
      description:
        "Keep components reusable and allow them to evolve without unnecessary platform-wide changes.",
    },
    {
      title: "Observability",
      description:
        "Make execution results, system behavior and operational failures easier to inspect.",
    },
    {
      title: "Scalability",
      description:
        "Design processing and execution systems to accommodate growing workloads and resource needs.",
    },
    {
      title: "Security by default",
      description:
        "Apply authentication, authorization, isolation and credential controls at system boundaries.",
    },
    {
      title: "Developer experience",
      description:
        "Provide clear interfaces, consistent APIs, practical documentation and extensible tooling.",
    },
    {
      title: "Data integrity",
      description:
        "Preserve data accuracy through validation, controlled transformations and delivery checks.",
    },
    {
      title: "Infrastructure flexibility",
      description:
        "Support different infrastructure choices as capabilities become available.",
    },
  ],
  values: [
    {
      title: "Simplicity",
      description: "Complex infrastructure should remain understandable.",
    },
    {
      title: "Reliability",
      description:
        "Data systems should behave predictably and recover responsibly.",
    },
    {
      title: "Transparency",
      description:
        "People should understand how workloads, resources and data are managed.",
    },
    {
      title: "Security",
      description:
        "Protecting data and infrastructure is a fundamental engineering responsibility.",
    },
    {
      title: "Ownership",
      description:
        "Users should retain appropriate control over their data and workflows.",
    },
    {
      title: "Interoperability",
      description:
        "Work with existing technologies rather than create unnecessary restrictions.",
    },
    {
      title: "Continuous improvement",
      description:
        "Improve through engineering discipline, feedback and measurable results.",
    },
    {
      title: "Accessibility",
      description:
        "Make practical infrastructure tools useful to people at different stages of growth.",
    },
  ],
  audiences: [
    {
      title: "Data engineers",
      description:
        "Build, deploy and maintain data pipelines and infrastructure.",
      icon: GitBranch,
      capabilities: "Connectors, pipelines and data processing",
    },
    {
      title: "Software developers",
      description:
        "Integrate data operations into applications and automated workflows.",
      icon: Code2,
      capabilities: "APIs, connectors and reusable workflows",
    },
    {
      title: "Data analysts",
      description:
        "Prepare consistent datasets for reporting and decision-making.",
      icon: Search,
      capabilities: "Data quality, catalog and dataset workflows",
    },
    {
      title: "Data scientists",
      description:
        "Access dependable datasets and configurable processing workflows.",
      icon: Activity,
      capabilities: "Processing, validation and storage",
    },
    {
      title: "AI engineers",
      description:
        "Build document processing, embedding and retrieval infrastructure.",
      icon: Boxes,
      capabilities: "Knowledge bases and retrieval workflows",
    },
    {
      title: "Students and researchers",
      description:
        "Explore data engineering concepts through practical data projects.",
      icon: FileCheck2,
      capabilities: "Connectors, transformations and documentation",
    },
    {
      title: "Startups",
      description:
        "Establish data workflows without taking on unnecessary operational complexity.",
      icon: Building2,
      capabilities: "Composable integration and workflow tools",
    },
    {
      title: "Enterprises",
      description:
        "Coordinate governed and observable data operations across teams.",
      icon: Network,
      capabilities: "Workspace permissions, audit and monitoring",
    },
  ],
  architecture: {
    note: "This is a conceptual view of platform responsibilities, not a deployment diagram or a claim that every component is available in every environment.",
    layers: [
      {
        title: "Control plane",
        description:
          "Workspace identity, permissions, workflow definitions and configuration.",
        technologies: ["FastAPI", "PostgreSQL"],
      },
      {
        title: "Execution plane",
        description:
          "Data ingestion, transformations, validation and workflow execution.",
        technologies: ["Dagster", "Celery", "Polars"],
      },
      {
        title: "Data plane",
        description:
          "Dataset movement, object storage and vector-backed knowledge workflows.",
        technologies: ["MinIO", "Qdrant", "Apache Arrow"],
      },
      {
        title: "Operations",
        description:
          "Service metrics, application instrumentation and operational signals.",
        technologies: ["Prometheus", "OpenTelemetry"],
      },
    ],
    technologyNote:
      "These technologies are present in the repository or local Compose configuration. Their presence does not imply a managed service, third-party endorsement or production deployment.",
  },
  ecosystem: {
    formats: ["CSV", "JSON", "JSONL", "Parquet", "Apache Arrow"],
    interfaces: [
      "REST APIs",
      "SQL connectors",
      "Python-based components",
      "Configurable connectors",
      "Cloud storage connectors",
      "Dataset exports",
    ],
  },
  deploymentModels: [
    {
      title: "Core Cloud",
      description:
        "Managed infrastructure for users who prefer a hosted execution environment.",
      availability: "Planned",
    },
    {
      title: "Bring Your Own Cloud",
      description:
        "Connect customer-owned cloud infrastructure and supported execution resources.",
      availability: "Planned",
    },
    {
      title: "Self-hosted",
      description:
        "Deploy supported Core components and execution agents within private infrastructure.",
      availability: "Planned",
    },
  ] satisfies {
    title: string;
    description: string;
    availability: AboutAvailability;
  }[],
  trustControls: [
    {
      title: "Authorization stays server-side",
      description:
        "Protected workspace operations are authorized by the API; navigation and client-side state are not treated as an access-control boundary.",
    },
    {
      title: "Browser tokens stay protected",
      description:
        "The dashboard uses a same-origin backend-for-frontend and HttpOnly access cookies.",
    },
    {
      title: "Connector credentials are isolated",
      description:
        "Connector credentials are resolved from workspace credential storage, and inline secret values are rejected by connector workflows.",
    },
    {
      title: "External destinations are constrained",
      description:
        "Connector requests apply operator-controlled target restrictions and disable redirects and proxies.",
    },
  ],
  milestones: [
    {
      title: "Platform foundations",
      description:
        "Architecture, workspace services and data infrastructure foundations.",
      status: "Implemented",
    },
    {
      title: "Core data workflows",
      description:
        "Connectors, pipeline authoring, processing, storage and catalog workflows.",
      status: "In development",
    },
    {
      title: "Knowledge infrastructure",
      description:
        "Document processing, vector storage and retrieval workflows.",
      status: "In development",
    },
    {
      title: "Infrastructure expansion",
      description:
        "Broader cloud options, distributed execution and additional governance controls.",
      status: "Planned",
    },
    {
      title: "Production operations",
      description:
        "Reliability, security, documentation and operational improvements.",
      status: "In development",
    },
  ] satisfies {
    title: string;
    description: string;
    status: AboutAvailability;
  }[],
  teamProfiles: [] as AboutTeamProfile[],
  futureDirection: [
    "Broader connectivity",
    "Distributed infrastructure",
    "Advanced data engineering",
    "Intelligent data quality",
    "Data governance",
    "Knowledge infrastructure",
    "Developer ecosystem",
    "Enterprise readiness",
  ],
  collaboration: [
    {
      title: "Product inquiries",
      description: "Learn more about Core's platform and capabilities.",
      label: "Contact us",
      href: "/contact?category=general",
    },
    {
      title: "Technology partnerships",
      description:
        "Explore integration opportunities and technical collaboration.",
      label: "Explore partnerships",
      href: "/contact?category=partnerships",
    },
    {
      title: "Enterprise solutions",
      description:
        "Discuss organizational infrastructure requirements and deployment options.",
      label: "Contact sales",
      href: "/contact?category=sales",
    },
  ],
} as const;
