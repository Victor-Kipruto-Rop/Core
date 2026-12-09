import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Children, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { BrandLogo } from "@/components/branding/brand-logo";
import { ThemeSelector } from "@/components/auth/theme-selector";

export type LegalKind = "privacy" | "terms";

const PRIVACY_DRAFT_UPDATED_DATE = "December 8, 2026";
const PRIVACY_DRAFT_PATH = path.resolve(
  process.cwd(),
  "../../docs/legal/OWNER_PRIVACY_POLICY_DRAFT.md",
);

const documents: Record<
  LegalKind,
  { title: string; description: string; publicationNeeds: string[] }
> = {
  privacy: {
    title: "Privacy Policy",
    description:
      "How information is handled when people use Core will be described here after the policy is approved.",
    publicationNeeds: [
      "The identity and contact details of the organization operating Core",
      "Verified processing, storage, retention, and deletion practices",
      "An approved effective date and final legal review",
    ],
  },
  terms: {
    title: "Terms of Service",
    description:
      "The conditions governing use of Core will be described here after the terms are approved.",
    publicationNeeds: [
      "The contracting organization and governing jurisdiction",
      "Approved service, responsibility, and liability provisions",
      "An approved version, effective date, and acceptance process",
    ],
  },
};

export function LegalShell({
  active,
  children,
}: {
  active?: LegalKind;
  children: ReactNode;
}) {
  return (
    <div className="legal-shell">
      <header className="legal-header">
        <div className="legal-header-inner">
          <Link aria-label="Core home" className="legal-brand" href="/">
            <BrandLogo aria-hidden="true" size={30} />
            <span>Core</span>
          </Link>
          <nav aria-label="Legal documents" className="legal-header-nav">
            <Link
              aria-current={active === "privacy" ? "page" : undefined}
              href="/privacy"
            >
              Privacy
            </Link>
            <Link
              aria-current={active === "terms" ? "page" : undefined}
              href="/terms"
            >
              Terms
            </Link>
          </nav>
          <div className="legal-header-actions">
            <ThemeSelector />
            <Link className="legal-sign-in" href="/api/auth/login?returnTo=%2F">
              Sign in <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
        </div>
      </header>
      {children}
      <footer className="legal-footer">
        <div className="legal-footer-inner">
          <Link className="legal-footer-brand" href="/">
            <BrandLogo aria-hidden="true" size={25} /> Core
          </Link>
          <nav aria-label="Footer legal links">
            <Link href="/legal">Legal overview</Link>
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function replaceDraftFields(source: string) {
  const replacements: Array<[string, string]> = [
    [
      "© [Publication year] [Registered legal entity].",
      "Draft only; the legal operator identity and publication approval are pending.",
    ],
    [
      "[Registered legal entity], referred to throughout this Privacy Policy as",
      "a legal entity whose registered identity is pending owner confirmation, referred to throughout this Privacy Policy as",
    ],
    [
      "[Registered legal entity]",
      "Pending owner confirmation of the registered legal entity",
    ],
    [
      "[Approved effective date]",
      "Pending owner and counsel approval; this draft is not effective",
    ],
    [
      "[Approved publication date]",
      "Pending owner and counsel approval; no publication date has been set",
    ],
    [
      "[Verified subprocessor register URL]",
      "No verified public subprocessor register is available; production providers and locations are pending confirmation",
    ],
    [
      "[Verified hosting and processing locations]",
      "Production hosting and processing locations are pending verification",
    ],
    [
      "[Verified retention schedule URL or approved periods]",
      "No approved retention schedule is available; retention periods are pending owner confirmation",
    ],
    [
      "[Verified privacy request channel]",
      "No verified privacy request channel is available; owner confirmation is pending",
    ],
    [
      "[Approved minimum age]",
      "Not determined; owner and counsel approval is pending",
    ],
    [
      "[Verified registered address]",
      "Pending owner verification; no registered address is verified in the repository",
    ],
    [
      "[Verified privacy email]",
      "Pending owner verification; no public privacy email is verified",
    ],
    [
      "[Contact details, where applicable]",
      "Pending owner and counsel review; no DPO contact has been verified",
    ],
    [
      "[Verified support channel]",
      "Pending owner verification; no public support channel is verified",
    ],
    [
      "[Details, where legally required]",
      "To be determined after jurisdiction and counsel review",
    ],
    ["Version: 1.0.0", "Version: 1.0.0 (draft for review)"],
  ];

  return replacements.reduce(
    (content, [placeholder, value]) => content.split(placeholder).join(value),
    source,
  );
}

function headingText(children: ReactNode) {
  return Children.toArray(children)
    .filter(
      (child): child is string | number =>
        typeof child === "string" || typeof child === "number",
    )
    .join("");
}

function headingId(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function policyContents(markdown: string) {
  return markdown
    .split(/\r?\n/)
    .filter((line) => /^## \d+\.\s/.test(line))
    .map((line) => {
      const title = line.replace(/^## /, "");
      return { title, id: headingId(title) };
    });
}

const policyMarkdownComponents: Components = {
  h2: ({ children }) => {
    const text = headingText(children);
    return (
      <h2 className="legal-policy-heading" id={headingId(text)}>
        {children}
      </h2>
    );
  },
  h3: ({ children }) => {
    const text = headingText(children);
    return (
      <h3 className="legal-policy-subheading" id={headingId(text)}>
        {children}
      </h3>
    );
  },
  table: ({ children }) => (
    <div
      aria-label="Scrollable policy table"
      className="legal-policy-table-wrap"
      role="region"
      tabIndex={0}
    >
      <table className="legal-policy-table">{children}</table>
    </div>
  ),
  th: ({ children }) => <th scope="col">{children}</th>,
  a: ({ href, children }) => {
    const external = href?.startsWith("https://") ?? false;
    return (
      <a
        href={href}
        rel={external ? "noopener noreferrer" : undefined}
        target={external ? "_blank" : undefined}
      >
        {children}
      </a>
    );
  },
};

const prepublicationItems = [
  "Confirm the registered operator, jurisdiction, registered address, privacy and support contacts, and any required representative or Data Protection Officer.",
  "Verify production hosting, subprocessors, processing locations, international transfers, and provider contracts.",
  "Confirm actual data categories, processing purposes, controller and processor roles, lawful bases, and any AI services or model providers.",
  "Approve retention, deletion, backup expiry, privacy-request handling, and minimum-age practices.",
  "Obtain owner and qualified legal approval, then record the approved version, content hash, publication date, and effective date.",
];

export async function PrivacyPolicyPage() {
  const source = replaceDraftFields(await readFile(PRIVACY_DRAFT_PATH, "utf8"));
  const contentStart = source.indexOf("## 1. Introduction");
  if (contentStart < 0) {
    throw new Error(
      "The owner privacy-policy draft is missing its introduction.",
    );
  }
  const markdown = source.slice(contentStart);
  const contents = policyContents(markdown);

  return (
    <LegalShell active="privacy">
      <main className="legal-main" id="main-content">
        <nav aria-label="Breadcrumb" className="legal-breadcrumb">
          <Link href="/legal">Legal</Link>
          <ChevronRight aria-hidden="true" size={14} />
          <span aria-current="page">Privacy Policy</span>
        </nav>

        <div className="legal-grid">
          <aside aria-label="On this page" className="legal-sidebar">
            <p className="legal-sidebar-heading">On this page</p>
            <a href="#publication-status">Publication status</a>
            {contents.map(({ id, title }) => (
              <a href={`#${id}`} key={id}>
                {title}
              </a>
            ))}
            <a href="#before-publication">Before publication</a>
            <a href="#related-document">Related document</a>
          </aside>

          <article className="legal-article legal-policy">
            <div className="legal-intro">
              <p className="legal-eyebrow">Core / Legal</p>
              <h1>Privacy Policy</h1>
              <p className="legal-lede">
                Owner-supplied draft for review. It is not the published or
                effective Core Privacy Policy.
              </p>
              <div className="legal-status-line">
                <span className="legal-status-dot" aria-hidden="true" />
                <strong>Not published</strong>
                <span>
                  Version 1.0.0 draft · Updated {PRIVACY_DRAFT_UPDATED_DATE}
                </span>
              </div>
            </div>

            <nav aria-label="On this page" className="legal-mobile-contents">
              <details>
                <summary>Contents</summary>
                <a href="#publication-status">Publication status</a>
                {contents.map(({ id, title }) => (
                  <a href={`#${id}`} key={id}>
                    {title}
                  </a>
                ))}
                <a href="#before-publication">Before publication</a>
                <a href="#related-document">Related document</a>
              </details>
            </nav>

            <section
              aria-labelledby="publication-status-heading"
              className="legal-draft-notice"
              id="publication-status"
            >
              <p className="legal-draft-label">Publication status</p>
              <h2 id="publication-status-heading">
                Draft only. Not approved or effective.
              </h2>
              <p>
                Effective and publication dates are pending owner and counsel
                approval.
              </p>
              <p>
                Bracketed source fields are displayed as pending confirmation.
                Operational, legal, provider, contact, and retention claims must
                be verified before publication.
              </p>
            </section>

            <div className="legal-policy-markdown">
              <ReactMarkdown
                components={policyMarkdownComponents}
                remarkPlugins={[remarkGfm]}
              >
                {markdown}
              </ReactMarkdown>
            </div>

            <section className="legal-section" id="before-publication">
              <p className="legal-section-number">29</p>
              <div>
                <h2>Before publication</h2>
                <p>
                  These confirmations remain outstanding. This page does not
                  assert that the draft is an approved legal notice.
                </p>
                <ul>
                  {prepublicationItems.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="legal-section" id="related-document">
              <p className="legal-section-number">30</p>
              <div>
                <h2>Related document</h2>
                <Link className="legal-related-link" href="/terms">
                  <span>
                    <strong>Terms of Service</strong>
                    <small>View publication status</small>
                  </span>
                  <ArrowRight aria-hidden="true" size={18} />
                </Link>
              </div>
            </section>
          </article>
        </div>
      </main>
    </LegalShell>
  );
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const document = documents[kind];
  const relatedKind: LegalKind = kind === "privacy" ? "terms" : "privacy";
  const related = documents[relatedKind];

  return (
    <LegalShell active={kind}>
      <main className="legal-main" id="main-content">
        <nav aria-label="Breadcrumb" className="legal-breadcrumb">
          <Link href="/legal">Legal</Link>
          <ChevronRight aria-hidden="true" size={14} />
          <span aria-current="page">{document.title}</span>
        </nav>

        <div className="legal-grid">
          <aside aria-label="On this page" className="legal-sidebar">
            <p className="legal-sidebar-heading">On this page</p>
            <a href="#publication-status">Publication status</a>
            <a href="#before-publication">Before publication</a>
            <a href="#related-document">Related document</a>
          </aside>

          <article className="legal-article">
            <div className="legal-intro">
              <p className="legal-eyebrow">Core / Legal</p>
              <h1>{document.title}</h1>
              <p className="legal-lede">{document.description}</p>
              <div className="legal-status-line">
                <span className="legal-status-dot" aria-hidden="true" />
                <strong>Not published</strong>
                <span>Version and effective date pending approval</span>
              </div>
            </div>

            <nav aria-label="On this page" className="legal-mobile-contents">
              <details>
                <summary>Contents</summary>
                <a href="#publication-status">Publication status</a>
                <a href="#before-publication">Before publication</a>
                <a href="#related-document">Related document</a>
              </details>
            </nav>

            <section className="legal-section" id="publication-status">
              <p className="legal-section-number">01</p>
              <div>
                <h2>Publication status</h2>
                <p>
                  Core has not published an approved {document.title}. No
                  document version or effective date is available for
                  acceptance.
                </p>
                <p>
                  This page reports the current status. It is not a legal
                  agreement or a description of every data practice.
                </p>
              </div>
            </section>

            <section className="legal-section" id="before-publication">
              <p className="legal-section-number">02</p>
              <div>
                <h2>Before publication</h2>
                <p>The following information must be confirmed and approved:</p>
                <ul>
                  {document.publicationNeeds.map((need) => (
                    <li key={need}>{need}</li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="legal-section" id="related-document">
              <p className="legal-section-number">03</p>
              <div>
                <h2>Related document</h2>
                <Link className="legal-related-link" href={`/${relatedKind}`}>
                  <span>
                    <strong>{related.title}</strong>
                    <small>View publication status</small>
                  </span>
                  <ArrowRight aria-hidden="true" size={18} />
                </Link>
              </div>
            </section>
          </article>
        </div>
      </main>
    </LegalShell>
  );
}

export function LegalOverview() {
  return (
    <LegalShell>
      <main className="legal-main legal-overview" id="main-content">
        <p className="legal-eyebrow">Core / Legal</p>
        <h1>Legal information</h1>
        <p className="legal-lede">
          Core&apos;s legal documents are being prepared for owner and legal
          review. No policy or terms have been published as effective
          agreements.
        </p>
        <div className="legal-overview-list">
          {(["privacy", "terms"] as const).map((kind) => (
            <Link className="legal-related-link" href={`/${kind}`} key={kind}>
              <span>
                <strong>{documents[kind].title}</strong>
                <small>Not published · View status</small>
              </span>
              <ArrowRight aria-hidden="true" size={18} />
            </Link>
          ))}
        </div>
      </main>
    </LegalShell>
  );
}
