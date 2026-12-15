import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  FileClock,
  ShieldAlert,
} from "lucide-react";
import {
  securityContent,
  type SecurityControl,
  type SecurityStatus,
} from "@/config/security-content";
import { dashboardHref, pageMetadata } from "@/lib/site";
import "./security.css";

const baseMetadata = pageMetadata(
  securityContent.seo.title,
  securityContent.seo.description,
  "/security",
);

export const metadata: Metadata = {
  ...baseMetadata,
  title: { absolute: "Security and Trust | Core" },
  openGraph: {
    ...baseMetadata.openGraph,
    title: "Security and Trust | Core",
  },
  twitter: {
    card: "summary",
    title: "Security and Trust | Core",
    description: securityContent.seo.description,
  },
};

const statusClass: Record<SecurityStatus, string> = {
  "Implemented in source": "implemented",
  "Configuration-dependent": "configuration",
  "Partial or unverified": "unverified",
  "Not published": "unpublished",
};

function StatusBadge({ status }: { status: SecurityStatus }) {
  return (
    <span className={`security-status is-${statusClass[status]}`}>
      {status}
    </span>
  );
}

function ControlGrid({ controls }: { controls: readonly SecurityControl[] }) {
  return (
    <div className="security-control-grid">
      {controls.map(({ title, description, status, icon: Icon }) => (
        <article className="security-control" key={title}>
          <div className="security-control-heading">
            {Icon && <Icon aria-hidden="true" size={19} />}
            <h3>{title}</h3>
          </div>
          <p>{description}</p>
          <StatusBadge status={status} />
        </article>
      ))}
    </div>
  );
}

const contents = [
  ["principles", "Principles"],
  ["architecture", "Architecture"],
  ["data-protection", "Data protection"],
  ["identity", "Identity and access"],
  ["workspace", "Workspace boundaries"],
  ["integrations", "Integrations"],
  ["execution", "Execution"],
  ["api", "API security"],
  ["ai", "AI and retrieval"],
  ["monitoring", "Monitoring and audit"],
  ["privacy", "Privacy and governance"],
  ["recovery", "Recovery"],
  ["development", "Secure development"],
  ["responsibilities", "Responsibilities"],
  ["transparency", "Transparency"],
  ["resources", "Resources"],
  ["faq", "FAQ"],
] as const;

export default function SecurityPage() {
  return (
    <main className="security-page" id="main-content">
      <section aria-labelledby="security-title" className="security-hero">
        <div className="site-container security-hero-layout">
          <div className="security-hero-copy">
            <p className="eyebrow">{securityContent.hero.eyebrow}</p>
            <h1 id="security-title">{securityContent.hero.title}</h1>
            <p>{securityContent.hero.description}</p>
            <div className="hero-actions">
              <a className="button button-dark" href="#principles">
                Explore our security practices
              </a>
              <Link className="text-link" href="/security/disclosure">
                Report a security issue
              </Link>
            </div>
            <div className="security-hero-links" aria-label="Security resources">
              <Link href="/privacy">Privacy status</Link>
              <Link href="/status">System status</Link>
              <Link href="/docs/security">Security documentation</Link>
            </div>
          </div>

          <figure
            aria-label="Conceptual security layers from authorized data sources through Core to destinations"
            className="security-hero-diagram"
            role="img"
          >
            <div className="security-flow">
              {securityContent.architecture.steps.map(
                ({ title, detail, icon: Icon }, index) => (
                  <div className="security-flow-step" key={title}>
                    <span className="security-flow-index">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <Icon aria-hidden="true" size={19} />
                    <span className="security-flow-copy">
                      <strong>{title}</strong>
                      <small>{detail}</small>
                    </span>
                    {index < securityContent.architecture.steps.length - 1 && (
                      <ArrowRight
                        aria-hidden="true"
                        className="security-flow-arrow"
                        size={17}
                      />
                    )}
                  </div>
                ),
              )}
            </div>
            <figcaption>{securityContent.architecture.description}</figcaption>
          </figure>
        </div>
      </section>

      <div className="site-container">
        <aside className="security-review-notice" role="note">
          <ShieldAlert aria-hidden="true" size={20} />
          <p>{securityContent.reviewNotice}</p>
        </aside>
      </div>

      <nav aria-label="On this page" className="security-toc site-container">
        {contents.map(([id, label]) => (
          <a href={`#${id}`} key={id}>
            {label}
          </a>
        ))}
      </nav>

      <section
        aria-labelledby="principles-title"
        className="security-section"
        id="principles"
      >
        <div className="site-container">
          <p className="eyebrow">Principles</p>
          <h2 id="principles-title">Security is fundamental to Core.</h2>
          <p className="security-intro">
            These are engineering principles, not certifications or proof that
            every deployment has passed an independent assessment.
          </p>
          <div className="security-principles">
            {securityContent.principles.map(
              ({ title, description, icon: Icon }) => (
                <article key={title}>
                  <Icon aria-hidden="true" size={21} />
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ),
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="architecture-title"
        className="security-section security-section-muted"
        id="architecture"
      >
        <div className="site-container">
          <p className="eyebrow">Platform security architecture</p>
          <h2 id="architecture-title">
            Protection across the data lifecycle.
          </h2>
          <p className="security-intro">
            {securityContent.architecture.description}
          </p>
          <ol className="security-architecture-flow">
            {securityContent.architecture.steps.map(
              ({ title, detail, icon: Icon }, index) => (
                <li key={title}>
                  <span className="security-architecture-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <Icon aria-hidden="true" size={20} />
                  <strong>{title}</strong>
                  <span>{detail}</span>
                  {index < securityContent.architecture.steps.length - 1 && (
                    <ArrowDown
                      aria-hidden="true"
                      className="security-architecture-arrow"
                      size={17}
                    />
                  )}
                </li>
              ),
            )}
          </ol>
          <div className="security-layer-list">
            <strong>Cross-platform considerations</strong>
            <ul>
              {securityContent.architecture.layers.map((layer) => (
                <li key={layer}>{layer}</li>
              ))}
            </ul>
          </div>
          <p className="security-caveat">
            The control plane, execution plane and data plane vary by
            configuration. The public site does not disclose private
            deployment topology.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="data-protection-title"
        className="security-section"
        id="data-protection"
      >
        <div className="site-container">
          <p className="eyebrow">Data protection and encryption</p>
          <h2 id="data-protection-title">
            Protecting data wherever it moves.
          </h2>
          <p className="security-intro">
            Encryption depends on the configured provider and infrastructure.
            No universal at-rest or transport-encryption guarantee is made for
            every connected service.
          </p>
          <ControlGrid controls={securityContent.controls.dataProtection} />
        </div>
      </section>

      <section
        aria-labelledby="identity-title"
        className="security-section security-section-muted"
        id="identity"
      >
        <div className="site-container">
          <p className="eyebrow">Identity and access management</p>
          <h2 id="identity-title">The right access for the right people.</h2>
          <ControlGrid controls={securityContent.controls.identity} />
          <p className="security-caveat">
            Do not assume one sign-in method, role set, session lifetime or MFA
            policy across Core deployments.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="workspace-title"
        className="security-section"
        id="workspace"
      >
        <div className="site-container">
          <p className="eyebrow">Workspace and tenant isolation</p>
          <h2 id="workspace-title">Your workspace. Your data. Your boundaries.</h2>
          <ControlGrid controls={securityContent.controls.workspace} />
          <p className="security-caveat">
            Core documents logical, permission-checked isolation. Dedicated
            physical infrastructure is not promised.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="integrations-title"
        className="security-section security-section-muted"
        id="integrations"
      >
        <div className="site-container">
          <p className="eyebrow">Integration and credential security</p>
          <h2 id="integrations-title">
            Connect your systems without exposing credentials.
          </h2>
          <ControlGrid controls={securityContent.controls.integrations} />
          <Link className="security-inline-link" href="/docs/data-sources/connectors">
            Read the connector reference
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="execution-title"
        className="security-section"
        id="execution"
      >
        <div className="site-container">
          <p className="eyebrow">Pipeline and execution security</p>
          <h2 id="execution-title">
            Secure execution from ingestion to delivery.
          </h2>
          <ControlGrid controls={securityContent.controls.execution} />
          <p className="security-caveat">
            Do not submit customer secrets in pipeline output or treat arbitrary
            user code as sandboxed. Use only execution features enabled and
            documented for your environment.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="infrastructure-title"
        className="security-section security-section-muted"
        id="infrastructure-security"
      >
        <div className="site-container">
          <p className="eyebrow">Cloud and network security</p>
          <h2 id="infrastructure-title">Infrastructure controls depend on deployment.</h2>
          <div className="security-scope-panel">
            <p>
              Core Cloud, bring-your-own-cloud and supported self-hosted
              services are not currently published deployment offerings.
              Network segmentation, firewalls, DDoS protection, TLS termination,
              service exposure and infrastructure patching have not been
              verified as production guarantees.
            </p>
            <p>
              Operators are responsible for restricting inbound and outbound
              access, protecting administration surfaces, and validating the
              network paths required by their own deployment.
            </p>
          </div>
          <Link className="security-inline-link" href="/docs/security#deployment-responsibilities">
            Review deployment responsibilities
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="api-title"
        className="security-section"
        id="api"
      >
        <div className="site-container">
          <p className="eyebrow">API and developer security</p>
          <h2 id="api-title">Secure access for developers and applications.</h2>
          <ControlGrid controls={securityContent.controls.api} />
          <Link className="security-inline-link" href="/docs/api">
            Open the API reference
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="ai-title"
        className="security-section security-section-muted"
        id="ai"
      >
        <div className="site-container">
          <p className="eyebrow">AI and RAG security</p>
          <h2 id="ai-title">Protecting knowledge infrastructure.</h2>
          <ControlGrid controls={securityContent.controls.ai} />
          <p className="security-caveat">
            Treat indexed and retrieved content as untrusted input. Review
            external provider terms and authorize data transfer before using
            those paths.
          </p>
          <Link className="security-inline-link" href="/docs/rag">
            Read retrieval and knowledge-base guidance
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="monitoring-title"
        className="security-section"
        id="monitoring"
      >
        <div className="site-container">
          <p className="eyebrow">Monitoring and audit logging</p>
          <h2 id="monitoring-title">Visibility into selected platform activity.</h2>
          <ControlGrid controls={securityContent.controls.monitoring} />
          <p className="security-caveat">
            Audit coverage is operation-specific and does not establish
            tamper-proof history. The public status feed is not a security
            incident feed or an independent outage channel.
          </p>
          <div className="resource-links">
            <Link href="/docs/security#errors-correlation-ids-and-audit">
              Audit and error guidance
            </Link>
            <Link href="/status">Public system status</Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="privacy-title"
        className="security-section security-section-muted"
        id="privacy"
      >
        <div className="site-container">
          <p className="eyebrow">Data governance and privacy</p>
          <h2 id="privacy-title">Control over data throughout its lifecycle.</h2>
          <ControlGrid controls={securityContent.controls.privacy} />
          <div className="resource-links">
            <Link href="/privacy">Privacy publication status</Link>
            <Link href="/terms">Terms publication status</Link>
            <Link href="/docs/catalog">Data catalog documentation</Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="recovery-title"
        className="security-section"
        id="recovery"
      >
        <div className="site-container">
          <p className="eyebrow">Backup and disaster recovery</p>
          <h2 id="recovery-title">Recovery claims require evidence.</h2>
          <ControlGrid controls={securityContent.controls.recovery} />
          <p className="security-caveat">
            Back up customer-managed data and configuration according to your
            own operating requirements. No backup frequency, retention period,
            RPO or RTO is promised here.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="development-title"
        className="security-section security-section-muted"
        id="development"
      >
        <div className="site-container">
          <p className="eyebrow">Secure software development</p>
          <h2 id="development-title">Security work is ongoing.</h2>
          <ControlGrid controls={securityContent.controls.development} />
          <p className="security-caveat">
            Phase 15 remains in progress. Container scanning, full runtime
            review, cross-platform security acceptance and independent
            penetration testing are not complete or claimed.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="incident-title"
        className="security-section"
        id="incident-response"
      >
        <div className="site-container">
          <p className="eyebrow">Incident response</p>
          <h2 id="incident-title">Know what is—and is not—available.</h2>
          <div className="security-scope-panel">
            <p>
              A public customer security-incident response policy, dedicated
              incident intake channel and notification timeline are not
              published. Operational status information is available at{" "}
              <Link href="/status">System Status</Link>, but it does not report
              confirmed security incidents.
            </p>
            <p>
              Deployment operators should establish incident ownership,
              evidence handling, escalation and communication procedures
              before processing sensitive data.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="responsibilities-title"
        className="security-section security-section-muted"
        id="responsibilities"
      >
        <div className="site-container">
          <p className="eyebrow">Shared responsibility</p>
          <h2 id="responsibilities-title">Security is a shared responsibility.</h2>
          <p className="security-intro">
            This general guidance is not a service contract. Managed cloud and
            customer-cloud responsibility splits are not published because
            those services are not currently offered.
          </p>
          <div
            aria-label="Security responsibilities for customers, Core and deployment operators"
            className="security-table-scroll"
            role="region"
            tabIndex={0}
          >
            <table className="security-responsibility-table">
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  <th scope="col">Core application</th>
                  <th scope="col">Deployment operator</th>
                  <th scope="col">Customer</th>
                </tr>
              </thead>
              <tbody>
                {securityContent.sharedResponsibilities.map((row) => (
                  <tr key={row.area}>
                    <th scope="row">{row.area}</th>
                    <td data-label="Core application">{row.core}</td>
                    <td data-label="Deployment operator">{row.operator}</td>
                    <td data-label="Customer">{row.customer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="transparency-title"
        className="security-section"
        id="transparency"
      >
        <div className="site-container">
          <p className="eyebrow">Compliance and transparency</p>
          <h2 id="transparency-title">Transparency over unsupported promises.</h2>
          <div className="security-compliance-notice">
            <ShieldAlert aria-hidden="true" size={21} />
            <p>{securityContent.complianceNotice}</p>
          </div>
          <div className="security-reporting-callout">
            <div>
              <p className="eyebrow">Security reporting readiness</p>
              <h3>A verified secure reporting channel is not configured.</h3>
              <p>
                The site has no restricted vulnerability queue, secure tracking
                or authorized triage workflow. Do not send sensitive findings
                through general contact.
              </p>
            </div>
            <Link className="button button-dark" href="/security/disclosure">
              Read disclosure guidance
            </Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="resources-title"
        className="security-section security-section-muted"
        id="resources"
      >
        <div className="site-container">
          <p className="eyebrow">Security Trust Center</p>
          <h2 id="resources-title">Security resources and current status.</h2>
          <div className="security-resource-grid">
            {securityContent.resources.map(
              ({ title, description, href, label, icon: Icon }) => (
                <article key={title}>
                  <Icon aria-hidden="true" size={21} />
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <Link href={href}>
                    {label} <span aria-hidden="true">→</span>
                  </Link>
                </article>
              ),
            )}
            <article className="security-resource-unavailable">
              <ShieldAlert aria-hidden="true" size={21} />
              <h3>Vulnerability reporting</h3>
              <p>
                Secure submission, follow-up, attachments and report tracking
                are not enabled.
              </p>
              <Link href="/security/report">
                View reporting status <span aria-hidden="true">→</span>
              </Link>
            </article>
            <article className="security-resource-unavailable">
              <FileClock aria-hidden="true" size={21} />
              <h3>Security advisories</h3>
              <p>No approved public advisories have been published.</p>
              <Link href="/security/advisories">
                View advisory status <span aria-hidden="true">→</span>
              </Link>
            </article>
          </div>
          <p className="security-caveat">
            No public DPA, subprocessor register, security certification
            evidence or security.txt file is currently available.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="faq-title"
        className="security-section"
        id="faq"
      >
        <div className="site-container security-faq-layout">
          <div>
            <p className="eyebrow">Frequently asked questions</p>
            <h2 id="faq-title">Clear answers about current security boundaries.</h2>
            <p>
              For implementation detail, see the{" "}
              <Link href="/docs/security">security documentation</Link>.
            </p>
          </div>
          <div className="security-faq-list">
            {securityContent.faqs.map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="security-cta-title" className="security-final-cta">
        <div className="site-container">
          <div>
            <p className="eyebrow">Build with visibility</p>
            <h2 id="security-cta-title">
              Build confidently on secure data infrastructure.
            </h2>
            <p>
              Connect data, manage workflows and understand the controls and
              responsibilities of your environment.
            </p>
          </div>
          <div className="hero-actions">
            <a
              className="button button-light"
              href={dashboardHref("/api/auth/register")}
            >
              Get started with Core
            </a>
            <Link className="text-link text-link-light" href="/contact?category=security">
              Contact our team
            </Link>
            <Link className="text-link text-link-light" href="/security/disclosure">
              Security reporting guidance
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
