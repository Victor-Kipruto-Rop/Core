import {
  Activity,
  BadgeCheck,
  BookOpenText,
  Boxes,
  CircleHelp,
  Cloud,
  Code2,
  Database,
  FileClock,
  FileLock2,
  Fingerprint,
  KeyRound,
  Network,
  SearchCheck,
  Shield,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";

export type SecurityStatus =
  | "Implemented in source"
  | "Configuration-dependent"
  | "Partial or unverified"
  | "Not published";

export type SecurityControl = {
  title: string;
  description: string;
  status: SecurityStatus;
  icon?: LucideIcon;
};

export const securityContent = {
  seo: {
    title: "Security and Trust",
    description:
      "Review Core's documented security controls, operator responsibilities, current limitations and responsible disclosure guidance.",
  },
  hero: {
    eyebrow: "Security and trust",
    title: "Security at every layer of your data infrastructure.",
    description:
      "Core applies access checks, credential safeguards and data-workflow controls in the application. What is enabled in a specific environment also depends on its identity provider, infrastructure and operator configuration.",
  },
  reviewNotice:
    "This page describes controls visible in the current source and published documentation. Phase 15 security acceptance and production deployment are incomplete; this is not a security certification or guarantee.",
  principles: [
    {
      title: "Security by design",
      description:
        "Consider access boundaries, secret handling and failure behavior throughout platform development.",
      icon: Shield,
    },
    {
      title: "Least privilege",
      description:
        "Use workspace permissions and narrowly scoped integration credentials where supported.",
      icon: KeyRound,
    },
    {
      title: "Defense in depth",
      description:
        "Apply identity, workspace authorization and resource-level checks rather than relying on one gate.",
      icon: Boxes,
    },
    {
      title: "Data ownership",
      description:
        "Keep connected-resource permissions and data handling decisions visible to the customer and operator.",
      icon: Database,
    },
    {
      title: "Operational visibility",
      description:
        "Expose selected audit events and configured service monitoring without claiming continuous threat detection.",
      icon: Activity,
    },
    {
      title: "Transparency",
      description:
        "Separate implemented controls from operator-dependent settings and unverified production behavior.",
      icon: BookOpenText,
    },
  ],
  architecture: {
    description:
      "A conceptual view of security checks across a data workflow. It is not a production network diagram, and not every deployment has the same services or controls enabled.",
    steps: [
      { title: "External sources", detail: "Customer-authorized systems", icon: Database },
      { title: "Secure connections", detail: "Connector and storage policies", icon: Network },
      { title: "Identity and access", detail: "Identity, workspace and permission checks", icon: Fingerprint },
      { title: "Core control plane", detail: "Configuration and authorized API operations", icon: ShieldCheck },
      { title: "Workflow execution", detail: "Configured workers and validated operations", icon: Boxes },
      { title: "Data services", detail: "Workspace-scoped storage and retrieval", icon: FileLock2 },
      { title: "Destinations", detail: "Customer-authorized targets", icon: Cloud },
    ],
    layers: [
      "Access control",
      "Credential handling",
      "Audit events",
      "Configured monitoring",
    ],
  },
  controls: {
    dataProtection: [
      {
        title: "Integration credentials",
        description:
          "Credential values can be encrypted through a configured credential provider. Encryption operations fail when required key configuration is missing.",
        status: "Configuration-dependent",
        icon: KeyRound,
      },
      {
        title: "Datasets, databases and backups",
        description:
          "At-rest encryption, retention and key management depend on the database, storage and backup services selected by the deployment operator.",
        status: "Configuration-dependent",
        icon: Database,
      },
      {
        title: "Connections in transit",
        description:
          "TLS termination and upstream connection encryption must be configured and verified for each deployment and external service.",
        status: "Configuration-dependent",
        icon: Network,
      },
      {
        title: "Key ownership and rotation",
        description:
          "Operators configure encryption keys and access to their key-management services. Customer-managed key support is not promised as a hosted service.",
        status: "Partial or unverified",
        icon: FileLock2,
      },
    ],
    identity: [
      {
        title: "Identity provider",
        description:
          "Dashboard sign-in uses a configured OIDC identity provider. The provider and deployment determine enabled sign-in methods and identity policies.",
        status: "Configuration-dependent",
        icon: Fingerprint,
      },
      {
        title: "Server-side API authorization",
        description:
          "Protected API routes validate the caller's identity or API key, workspace context and route-specific permission.",
        status: "Implemented in source",
        icon: ShieldCheck,
      },
      {
        title: "Dashboard session",
        description:
          "The dashboard backend mediates OIDC tokens and issues an HttpOnly session cookie; browser JavaScript does not receive those tokens.",
        status: "Implemented in source",
        icon: KeyRound,
      },
      {
        title: "MFA and account recovery",
        description:
          "MFA requirements, recovery policy and session lifetime are controlled by the configured identity provider. Core does not claim one global MFA policy.",
        status: "Configuration-dependent",
        icon: BadgeCheck,
      },
    ],
    workspace: [
      {
        title: "Workspace authorization",
        description:
          "A workspace ID in a URL is not an access grant. Protected routes resolve membership or service-principal context and check the required permission.",
        status: "Implemented in source",
        icon: Boxes,
      },
      {
        title: "Document retrieval",
        description:
          "Knowledge-base access and document grants are checked for retrieval; a search result does not grant access to its source.",
        status: "Implemented in source",
        icon: SearchCheck,
      },
      {
        title: "Physical isolation",
        description:
          "These application checks do not imply dedicated servers, databases or physical infrastructure for each workspace.",
        status: "Partial or unverified",
        icon: Network,
      },
    ],
    integrations: [
      {
        title: "Credential references",
        description:
          "Connector definitions refer to protected credentials rather than exposing secret values in normal configuration responses.",
        status: "Implemented in source",
        icon: KeyRound,
      },
      {
        title: "Outbound destinations",
        description:
          "Connector requests apply host and URL validation and disable redirects and proxies to constrain unintended outbound access.",
        status: "Implemented in source",
        icon: Network,
      },
      {
        title: "Customer-side permissions",
        description:
          "Customers remain responsible for granting least-privilege access in the source or destination system and rotating exposed credentials.",
        status: "Configuration-dependent",
        icon: ShieldCheck,
      },
    ],
    execution: [
      {
        title: "Authorized runs",
        description:
          "Pipeline and processing operations are submitted through authenticated, permission-checked APIs and validated workflow definitions.",
        status: "Implemented in source",
        icon: Activity,
      },
      {
        title: "Arbitrary custom code",
        description:
          "A tested security sandbox for arbitrary customer Python or shell code is not established. Do not treat general workflow execution as such a sandbox.",
        status: "Partial or unverified",
        icon: Code2,
      },
      {
        title: "Worker isolation and resource limits",
        description:
          "Isolation between customer workloads, host protections and resource limits require deployment-specific verification.",
        status: "Partial or unverified",
        icon: Boxes,
      },
    ],
    api: [
      {
        title: "API authentication",
        description:
          "The production API boundary requires a bearer authorization header or API key for protected API v1 routes; valid authentication does not bypass route permissions.",
        status: "Implemented in source",
        icon: KeyRound,
      },
      {
        title: "Request origins and mutations",
        description:
          "Cross-origin mutation methods are not allowed by the documented CORS policy. An operator-controlled production mutation gate may also reject writes.",
        status: "Configuration-dependent",
        icon: Shield,
      },
      {
        title: "API keys and service accounts",
        description:
          "Key and service-account capabilities depend on the API operations and workspace permissions enabled for the deployment. Never put keys in browser code or URLs.",
        status: "Partial or unverified",
        icon: Code2,
      },
    ],
    ai: [
      {
        title: "Permission-filtered retrieval",
        description:
          "Knowledge-base search applies caller and document access checks. Retrieved content is evidence, not an authorization grant.",
        status: "Implemented in source",
        icon: SearchCheck,
      },
      {
        title: "External model processing",
        description:
          "Some external embedding or generation paths require explicit authorization. Provider configuration and data-processing terms remain deployment-specific.",
        status: "Configuration-dependent",
        icon: Cloud,
      },
      {
        title: "Provider training and retention",
        description:
          "Core does not claim that data is never used for provider training or retained by every external provider. Confirm the selected provider's terms.",
        status: "Partial or unverified",
        icon: FileClock,
      },
    ],
    monitoring: [
      {
        title: "Operational metrics",
        description:
          "The repository includes Prometheus-backed service monitoring. The public status feed currently measures only configured Core API data.",
        status: "Implemented in source",
        icon: Activity,
      },
      {
        title: "Audit events",
        description:
          "The API records events for selected administrative and data operations. Coverage is operation-specific; immutable logging is not claimed.",
        status: "Implemented in source",
        icon: FileClock,
      },
      {
        title: "24/7 threat detection",
        description:
          "No security operations center, continuous threat-detection service or guaranteed alert-response window is claimed.",
        status: "Not published",
        icon: CircleHelp,
      },
    ],
    privacy: [
      {
        title: "Privacy policy",
        description:
          "The public route is a publication-status notice; an approved privacy policy is not currently published.",
        status: "Not published",
        icon: FileLock2,
      },
      {
        title: "Data processing and subprocessors",
        description:
          "A public DPA and subprocessor register are not available. Do not infer residency, retention or international-transfer terms.",
        status: "Not published",
        icon: BookOpenText,
      },
      {
        title: "Data access and deletion",
        description:
          "Application operations exist for supported resources, but a complete customer-facing data-rights process and retention schedule are not published.",
        status: "Partial or unverified",
        icon: Database,
      },
    ],
    recovery: [
      {
        title: "Backups and restore",
        description:
          "Recovery behavior depends on the operator's database, storage and vector-service backup configuration. Full production restore acceptance is not complete.",
        status: "Partial or unverified",
        icon: FileClock,
      },
      {
        title: "Recovery objectives",
        description:
          "No approved Recovery Point Objective or Recovery Time Objective is published.",
        status: "Not published",
        icon: CircleHelp,
      },
    ],
    development: [
      {
        title: "Automated testing",
        description:
          "The repository contains API, dashboard and integration tests. Phase 15's full security and accessibility acceptance remains incomplete.",
        status: "Partial or unverified",
        icon: SearchCheck,
      },
      {
        title: "Dependency review",
        description:
          "Recorded JavaScript and Python production dependency audits passed at the documented snapshot; this is not an image or runtime scan.",
        status: "Implemented in source",
        icon: Boxes,
      },
      {
        title: "Image and runtime assessment",
        description:
          "Container scanning, deployed runtime configuration and all infrastructure boundaries have not been verified.",
        status: "Partial or unverified",
        icon: Cloud,
      },
    ],
  },
  architectureCrossCutting: [
    "Access control",
    "Credential handling",
    "Audit events",
    "Configured monitoring",
  ],
  sharedResponsibilities: [
    {
      area: "Identity and account security",
      core: "Provide application authentication and authorization boundaries present in the configured release.",
      operator: "Configure the identity provider, administrator access, account policies and session settings.",
      customer: "Use authorized accounts, protect devices and promptly revoke access that is no longer needed.",
    },
    {
      area: "Connected systems",
      core: "Validate supported connector requests and apply application credential controls.",
      operator: "Provide network reachability, encryption settings and protected secret services.",
      customer: "Grant least-privilege access in source and destination systems and rotate credentials.",
    },
    {
      area: "Data and retention",
      core: "Enforce implemented resource permissions and supported data operations.",
      operator: "Set database, storage, backup, retention and recovery configuration.",
      customer: "Classify data, choose what to connect and follow the selected deployment's procedures.",
    },
    {
      area: "Incident and recovery",
      core: "Publish current service-status information where configured.",
      operator: "Monitor the deployment and execute approved response and restoration procedures.",
      customer: "Report suspected exposure through a verified channel and retain independent copies when needed.",
    },
  ],
  complianceNotice:
    "No SOC 2, ISO 27001, PCI DSS, HIPAA or GDPR certification, independent penetration test, or regulatory registration is claimed. Privacy and terms pages remain publication-status notices pending approval.",
  resources: [
    {
      title: "Security and access boundaries",
      description:
        "Detailed API authentication, workspace authorization, credential and deployment guidance.",
      href: "/docs/security",
      label: "Read security documentation",
      icon: BookOpenText,
    },
    {
      title: "API routes and reference",
      description:
        "Review route families, authentication boundaries and deployment-specific contracts.",
      href: "/docs/api",
      label: "Open API reference",
      icon: Code2,
    },
    {
      title: "System status",
      description:
        "View the limited operational feed and its explicitly documented coverage.",
      href: "/status",
      label: "View system status",
      icon: Activity,
    },
    {
      title: "Privacy publication status",
      description:
        "See the current publication status; this is not an approved privacy policy.",
      href: "/privacy",
      label: "View privacy status",
      icon: FileLock2,
    },
    {
      title: "Terms publication status",
      description:
        "See the current publication status; this is not an agreement to use Core.",
      href: "/terms",
      label: "View terms status",
      icon: BookOpenText,
    },
    {
      title: "Responsible disclosure guidance",
      description:
        "Read safe research guidance and learn whether a secure reporting route is available.",
      href: "/security/disclosure",
      label: "Read disclosure guidance",
      icon: ShieldCheck,
    },
  ],
  faqs: [
    {
      question: "How does Core protect customer data?",
      answer:
        "The application enforces authentication, workspace context and route-level permissions for protected operations. Storage, network, key and runtime protections also depend on deployment configuration.",
    },
    {
      question: "Is customer data encrypted?",
      answer:
        "Credential-value encryption is supported when a valid encryption provider and key are configured. This does not establish universal encryption at rest for datasets, databases, object storage, backups or external systems.",
    },
    {
      question: "How are integration credentials protected?",
      answer:
        "Connector workflows use protected credential references and configured encryption services. Operators manage key configuration; customers should use least-privilege credentials and rotate exposed values.",
    },
    {
      question: "How are workspaces isolated?",
      answer:
        "Protected API operations check workspace membership or service-principal access and route-specific permissions. This describes logical application authorization, not dedicated physical infrastructure.",
    },
    {
      question: "Does Core require multi-factor authentication?",
      answer:
        "Core does not publish a universal MFA requirement. The configured identity provider and its policies determine the authentication factors required in a deployment.",
    },
    {
      question: "Who can access my datasets?",
      answer:
        "Access is checked by the API using workspace permissions; knowledge-base documents can have additional grants. The exact available roles and actions depend on the deployment.",
    },
    {
      question: "Can I connect my own cloud infrastructure?",
      answer:
        "Bring-your-own-cloud and managed cloud deployment are planned, not currently offered as supported services.",
    },
    {
      question: "What security responsibilities do I have?",
      answer:
        "Use authorized accounts, select least-privilege source credentials, protect devices and secrets, and follow the operator's storage, backup and incident procedures.",
    },
    {
      question: "Are custom pipeline executions isolated?",
      answer:
        "Do not treat Core workflows as a sandbox for arbitrary customer Python or shell code. Isolation and resource limits for customer workloads are not fully verified.",
    },
    {
      question: "How does Core protect API keys?",
      answer:
        "The API supports authenticated API-key paths and still applies workspace and route permissions. Do not put keys in browser code, URLs, logs or support messages; key-management availability varies.",
    },
    {
      question: "Does Core use customer data for AI training?",
      answer:
        "Core does not make a blanket claim about training or retention by external model providers. Review the selected provider's terms and deployment settings before authorizing external processing.",
    },
    {
      question: "How are security incidents handled?",
      answer:
        "A customer-facing incident-response policy and dedicated security-report workflow are not currently published. The status page reports limited service health, not confirmed security incidents.",
    },
    {
      question: "Can I request security documentation?",
      answer:
        "Public documentation is available at /docs/security. A private security-documentation request process is not published.",
    },
    {
      question: "How do I report a vulnerability?",
      answer:
        "A verified secure vulnerability-reporting channel is not configured. Do not send vulnerability details or customer data through the general contact form; use it only to request a secure reporting route.",
    },
    {
      question: "Does Core offer a bug bounty or legal safe harbor?",
      answer:
        "No bug bounty or safe-harbor program is announced or authorized by this page.",
    },
    {
      question: "What security certifications does Core hold?",
      answer:
        "No security certification or independent audit is claimed.",
    },
    {
      question: "How can I request deletion of data?",
      answer:
        "The public privacy route is a publication-status notice, and a complete customer-facing data-rights process is not published. Contact the deployment operator for environment-specific procedures.",
    },
    {
      question: "Where can I check platform availability?",
      answer:
        "Use the public System Status page. It currently has partial coverage and does not represent every Core service or security event.",
    },
  ],
  disclosure: {
    title: "Responsible disclosure",
    intro:
      "Core welcomes careful reports about suspected vulnerabilities. This page provides safety guidance only; it is not an approved legal safe-harbor agreement or a bug-bounty offer.",
    channelNotice:
      "A dedicated, verified security reporting channel and restricted report-handling workflow are not configured. Do not submit vulnerability details, proof-of-concept code, credentials or customer information through the general contact form.",
    contactInstruction:
      "If you need to report a concern, use the public contact page only to request a verified secure reporting method. Do not include technical details of the suspected issue there.",
    prohibitions: [
      "Do not attempt denial of service or degrade availability.",
      "Do not access accounts, workspaces, datasets or infrastructure you do not own or have explicit permission to test.",
      "Do not extract, modify or delete data, or access another customer's information.",
      "Do not use social engineering, malware, credential theft, persistence or physical attacks.",
      "Do not modify production resources or run tests that could affect other users.",
      "Stop immediately if you encounter data that is not yours; do not copy it, and do not continue testing.",
    ],
    noProgram:
      "No bounty, response deadline, coordinated-disclosure commitment or legal safe harbor is offered. A security.txt file is not published because there is no verified security contact and confirmed production canonical domain.",
  },
  reportPage: {
    title: "Security reporting is not yet enabled",
    description:
      "The current public site has no verified secure submission endpoint, restricted security queue, report tracking or authorized triage configuration. This page does not accept or store vulnerability submissions.",
  },
  advisories: {
    title: "Security advisories",
    empty:
      "No approved public security advisories have been published. This empty state is not evidence that the platform has undergone an independent security audit.",
  },
  statusLegend: {
    "Implemented in source":
      "The behavior is present in reviewed application source; this does not certify the deployed environment.",
    "Configuration-dependent":
      "An operator must configure and verify the relevant service or policy.",
    "Partial or unverified":
      "The control, coverage or production behavior is incomplete or has not been fully verified.",
    "Not published":
      "No approved public policy, service or claim is available.",
  },
} as const;
