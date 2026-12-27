import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  Boxes,
  Cloud,
  Database,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import { aboutContent } from "@/config/about-content";
import {
  dashboardHref,
  pageMetadata,
  SITE_URL,
  SOURCE_CODE_URL,
  BRAND,
} from "@/lib/site";
import "./about.css";

const baseMetadata = pageMetadata(
  aboutContent.seo.title,
  aboutContent.seo.description,
  "/about",
);
const seoTitle = "About Core | Building Reliable Data Infrastructure";

export const metadata: Metadata = {
  ...baseMetadata,
  title: { absolute: seoTitle },
  openGraph: {
    ...baseMetadata.openGraph,
    title: seoTitle,
    images: [BRAND.assets.og_image_light],
  },
  twitter: {
    card: "summary_large_image",
    title: seoTitle,
    description: aboutContent.seo.description,
    images: [BRAND.assets.og_image_light],
  },
};

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: BRAND.name,
  description: aboutContent.seo.description,
  ...(SITE_URL
    ? {
        url: SITE_URL,
        logo: new URL(BRAND.assets.icon, SITE_URL).toString(),
      }
    : {}),
  ...(SOURCE_CODE_URL ? { sameAs: [SOURCE_CODE_URL] } : {}),
};

const infrastructureNodes = [
  { label: "Sources", icon: Database, position: "source" },
  { label: "Pipelines", icon: Workflow, position: "pipeline" },
  { label: "Core", icon: Boxes, position: "platform" },
  { label: "Infrastructure", icon: Cloud, position: "cloud" },
  { label: "Storage & knowledge", icon: Database, position: "storage" },
] as const;

export default function AboutPage() {
  return (
    <main className="about-page" id="main-content">
      <script
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(organizationSchema).replace(/</g, "\\u003c"),
        }}
        type="application/ld+json"
      />

      <section aria-labelledby="about-title" className="about-hero">
        <div className="site-container">
          <div className="about-hero-copy">
            <p className="eyebrow">{aboutContent.hero.eyebrow}</p>
            <h1 id="about-title">{aboutContent.hero.title}</h1>
            <p className="about-hero-lede">{aboutContent.hero.description}</p>
            <div className="hero-actions">
              <Link className="button button-dark" href="/#product">
                Explore Core
              </Link>
              <Link className="text-link" href="/contact?category=general">
                Contact us
              </Link>
            </div>
          </div>

          <figure
            aria-label="Conceptual illustration of sources flowing through Core to data infrastructure"
            className="about-infrastructure-visual"
            role="img"
          >
            <svg aria-hidden="true" viewBox="0 0 600 330">
              <path d="M56 70 C160 70 154 165 300 165" />
              <path d="M56 260 C160 260 154 165 300 165" />
              <path d="M300 165 C432 165 416 70 544 70" />
              <path d="M300 165 C432 165 416 260 544 260" />
              <circle cx="300" cy="165" r="5" />
            </svg>
            {infrastructureNodes.map(({ label, icon: Icon, position }) => (
              <div className={`infrastructure-node ${position}`} key={position}>
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </div>
            ))}
            <figcaption className="about-visual-caption">
              A conceptual view of connected data workflows
            </figcaption>
          </figure>
        </div>
      </section>

      <section
        aria-labelledby="who-we-are-title"
        className="about-section"
        id="who-we-are"
      >
        <div className="site-container about-split">
          <div>
            <p className="eyebrow">{aboutContent.overview.eyebrow}</p>
            <h2 id="who-we-are-title">{aboutContent.overview.title}</h2>
            {aboutContent.overview.paragraphs.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <div className="pillar-grid">
            {aboutContent.overview.pillars.map(
              ({ title, description, icon: Icon }) => (
                <article key={title}>
                  <Icon aria-hidden="true" />
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ),
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="purpose-title"
        className="about-section about-section-muted"
        id="our-purpose"
      >
        <div className="site-container">
          <p className="eyebrow">{aboutContent.purpose.eyebrow}</p>
          <h2 id="purpose-title">{aboutContent.purpose.title}</h2>
          <div className="problem-grid">
            {aboutContent.purpose.challenges.map(({ title, description }) => (
              <article key={title}>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
          <p className="purpose-conclusion">
            {aboutContent.purpose.conclusion}
          </p>
        </div>
      </section>

      <section
        aria-labelledby="mission-vision-title"
        className="about-section"
        id="mission-vision"
      >
        <div className="site-container">
          <p className="eyebrow">Mission and vision</p>
          <h2 className="sr-only" id="mission-vision-title">
            What Core is working toward
          </h2>
          <div className="mission-grid">
            {aboutContent.missionVision.map(({ eyebrow, statement }) => (
              <article key={eyebrow}>
                <p className="eyebrow">{eyebrow}</p>
                <h3>{statement}</h3>
              </article>
            ))}
          </div>
          <ul aria-label="Guiding principles" className="mission-principles">
            {aboutContent.missionPrinciples.map((principle) => (
              <li key={principle}>{principle}</li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-labelledby="capabilities-title"
        className="about-section about-section-muted"
        id="what-we-build"
      >
        <div className="site-container">
          <p className="eyebrow">What we are building</p>
          <h2 id="capabilities-title">One platform. The data lifecycle.</h2>
          <ol aria-label="Data workflow" className="capability-rail">
            {aboutContent.platformFlow.map((step, index) => (
              <li className="rail-item" key={step}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>{step}</strong>
                {index < aboutContent.platformFlow.length - 1 && (
                  <ArrowRight aria-hidden="true" className="rail-arrow" />
                )}
              </li>
            ))}
          </ol>
          <div className="capability-grid">
            {aboutContent.capabilities.map(
              ({ title, description, availability, icon: Icon }) => (
                <article key={title}>
                  <div className="capability-heading">
                    <Icon aria-hidden="true" />
                    <h3>{title}</h3>
                  </div>
                  <p>{description}</p>
                  <span
                    className={`about-availability is-${availability.toLowerCase().replaceAll(" ", "-")}`}
                  >
                    {availability}
                  </span>
                </article>
              ),
            )}
          </div>
          <p className="about-status-note">
            Status describes implementation in the repository. Which features
            are enabled can vary by deployment, configuration and access.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="engineering-title"
        className="about-section"
        id="engineering-philosophy"
      >
        <div className="site-container">
          <p className="eyebrow">Engineering philosophy</p>
          <h2 id="engineering-title">
            Engineer for reliability, not just capability.
          </h2>
          <p className="about-section-intro">
            These principles guide product decisions; they are goals, not a
            claim that every production outcome has been independently verified.
          </p>
          <div className="principle-grid">
            {aboutContent.engineeringPrinciples.map(
              ({ title, description }) => (
                <article key={title}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ),
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="values-title"
        className="about-section about-section-muted"
        id="our-values"
      >
        <div className="site-container">
          <p className="eyebrow">Our values</p>
          <h2 id="values-title">The principles behind Core.</h2>
          <div className="values-grid">
            {aboutContent.values.map(({ title, description }) => (
              <article key={title}>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="audience-title"
        className="about-section"
        id="who-we-serve"
      >
        <div className="site-container">
          <p className="eyebrow">Who we serve</p>
          <h2 id="audience-title">Built for people who build with data.</h2>
          <div className="audience-grid">
            {aboutContent.audiences.map(
              ({ title, description, capabilities, icon: Icon }) => (
                <article key={title}>
                  <Icon aria-hidden="true" />
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <span>{capabilities}</span>
                  <Link href="/#solutions">Explore solutions</Link>
                </article>
              ),
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="technology-title"
        className="about-section about-section-muted"
        id="technology"
      >
        <div className="site-container">
          <p className="eyebrow">Technology and architecture</p>
          <h2 id="technology-title">
            Built on modern data engineering foundations.
          </h2>
          <p className="about-section-intro">
            A high-level map of responsibilities in the codebase. It does not
            expose deployment topology or promise that every layer is enabled
            for every installation.
          </p>
          <div
            aria-label="Conceptual platform architecture"
            className="architecture-diagram"
          >
            {aboutContent.architecture.layers.map(
              ({ title, description, technologies }, index) => (
                <article className="architecture-layer" key={title}>
                  <span className="architecture-layer-index">
                    Layer {index + 1}
                  </span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <ul aria-label={`${title} technologies`}>
                    {technologies.map((technology) => (
                      <li key={technology}>{technology}</li>
                    ))}
                  </ul>
                  {index < aboutContent.architecture.layers.length - 1 && (
                    <ArrowDown
                      aria-hidden="true"
                      className="architecture-arrow"
                      size={18}
                    />
                  )}
                </article>
              ),
            )}
          </div>
          <p className="technology-note">
            {aboutContent.architecture.technologyNote}
          </p>
          <Link className="text-link" href="/product">
            Read about the platform
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="ecosystem-title"
        className="about-section"
        id="open-ecosystem"
      >
        <div className="site-container about-split">
          <div>
            <p className="eyebrow">Open ecosystem</p>
            <h2 id="ecosystem-title">
              Designed to work with your existing ecosystem.
            </h2>
            <p>
              Core is designed to integrate with existing infrastructure rather
              than require teams to replace their entire technology stack.
              Connector support and external service access depend on
              implementation and deployment configuration.
            </p>
            <div className="resource-links">
              <Link href="/integrations">Integration directory</Link>
              <Link href="/docs">Developer documentation</Link>
              <Link href="/docs/api">API reference</Link>
              <Link href="/docs/data-sources/connectors">
                Connector documentation
              </Link>
            </div>
          </div>
          <div>
            <h3 className="about-list-heading">Interfaces and extensions</h3>
            <ul className="format-grid">
              {aboutContent.ecosystem.interfaces.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <h3 className="about-list-heading">Documented data formats</h3>
            <ul className="format-grid">
              {aboutContent.ecosystem.formats.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="technology-note">
              Core&apos;s source repository is linked only when its official URL
              is configured; no open-source license claim is made here.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="infrastructure-title"
        className="about-section about-section-muted"
        id="infrastructure"
      >
        <div className="site-container">
          <p className="eyebrow">Infrastructure independence</p>
          <h2 id="infrastructure-title">
            Your data. Your infrastructure. Your choice.
          </h2>
          <div className="deployment-grid">
            {aboutContent.deploymentModels.map(
              ({ title, description, availability }) => (
                <article key={title}>
                  <div className="status-row">
                    <h3>{title}</h3>
                    <span>{availability}</span>
                  </div>
                  <p>{description}</p>
                </article>
              ),
            )}
          </div>
          <p className="technology-note">
            These deployment models are planned and are not currently offered as
            supported services. Deployment guides are not published yet.
          </p>
          <Link className="text-link" href="/contact?category=sales">
            Discuss deployment requirements
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="trust-title"
        className="about-section"
        id="trust"
      >
        <div className="site-container">
          <p className="eyebrow">Security and trust</p>
          <h2 id="trust-title">Trust is part of the infrastructure.</h2>
          <div className="trust-grid">
            {aboutContent.trustControls.map(({ title, description }) => (
              <article className="trust-item" key={title}>
                <ShieldCheck aria-hidden="true" />
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </article>
            ))}
          </div>
          <p className="technology-note">
            No SOC 2, ISO, GDPR certification, independent security audit or
            service-level guarantee is claimed. Review deployment-specific
            controls before using Core with sensitive data.
          </p>
          <div className="resource-links">
            <Link href="/security">Security controls</Link>
            <Link href="/privacy">Privacy publication status</Link>
            <Link href="/terms">Terms publication status</Link>
            <Link href="/status">System status</Link>
            <Link href="/contact?category=security">Security contact</Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="journey-title"
        className="about-section about-section-muted"
        id="our-journey"
      >
        <div className="site-container">
          <p className="eyebrow">Product journey</p>
          <h2 id="journey-title">Building Core, one milestone at a time.</h2>
          <p className="about-section-intro">
            This is a view of product development, not a dated company history.
            No founding date, launch date or delivery deadline is implied.
          </p>
          <ol className="journey-list">
            {aboutContent.milestones.map(({ title, description, status }) => (
              <li key={title}>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
                <span>{status}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {aboutContent.teamProfiles.length > 0 && (
        <section
          aria-labelledby="team-title"
          className="about-section"
          id="team"
        >
          <div className="site-container">
            <p className="eyebrow">Leadership and team</p>
            <h2 id="team-title">The people behind Core.</h2>
            <div className="team-grid">
              {aboutContent.teamProfiles.map((profile) => (
                <article className="team-profile" key={profile.name}>
                  <div className="team-profile-image">
                    <Image
                      alt={profile.imageAlt}
                      fill
                      sizes="(max-width: 680px) 100vw, 320px"
                      src={profile.image}
                    />
                  </div>
                  <h3>{profile.name}</h3>
                  <p>{profile.role}</p>
                  <p>{profile.biography}</p>
                  <div className="resource-links">
                    {profile.linkedinUrl && (
                      <a
                        href={profile.linkedinUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        LinkedIn
                      </a>
                    )}
                    {profile.githubUrl && (
                      <a
                        href={profile.githubUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        GitHub
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section
        aria-labelledby="future-title"
        className="about-section"
        id="future"
      >
        <div className="site-container">
          <p className="eyebrow">Future direction</p>
          <h2 id="future-title">
            Building toward a more connected data ecosystem.
          </h2>
          <p className="about-section-intro">
            These are areas of product direction, not guaranteed features or
            delivery commitments.
          </p>
          <div className="future-grid">
            {aboutContent.futureDirection.map((item) => (
              <article key={item}>
                <h3>{item}</h3>
                <p>Product direction; no release deadline is published.</p>
              </article>
            ))}
          </div>
          <Link className="text-link" href="/changelog">
            View public changelog
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="collaboration-title"
        className="about-section about-section-muted"
        id="collaboration"
      >
        <div className="site-container">
          <p className="eyebrow">Contact and collaboration</p>
          <h2 id="collaboration-title">
            Let&apos;s build better data infrastructure together.
          </h2>
          <div className="collaboration-grid">
            {aboutContent.collaboration.map(
              ({ title, description, label, href }) => (
                <article key={title}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <Link className="text-link" href={href}>
                    {label}
                  </Link>
                </article>
              ),
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="about-cta-title" className="about-final-cta">
        <div className="site-container">
          <div>
            <h2 id="about-cta-title">
              Build the next generation of data infrastructure.
            </h2>
            <p>
              Connect your data, automate your workflows and manage your data
              lifecycle with Core.
            </p>
          </div>
          <div className="hero-actions">
            <a
              className="button button-light"
              href={dashboardHref("/api/auth/register")}
            >
              Get started with Core
            </a>
            <Link className="text-link text-link-light" href="/docs">
              Explore documentation
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
