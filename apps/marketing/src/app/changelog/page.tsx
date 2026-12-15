import Link from "next/link";
import styles from "./changelog.module.css";
import { pageMetadata } from "@/lib/site";

export const metadata = pageMetadata(
  "Changelog",
  "See what the current documented version of Core includes and explore the guides for each capability.",
  "/changelog",
);

const releaseHighlights = [
  {
    area: "Data sources",
    title: "Connect and inspect your sources",
    description:
      "Configure registered connectors, test access, and preview available schemas before building a workflow.",
    href: "/docs/data-sources/connectors",
    linkLabel: "Explore source connectors",
  },
  {
    area: "Pipelines",
    title: "Build workflows you can follow",
    description:
      "Draft and validate pipelines, publish versions, then inspect runs and their task-level outcomes.",
    href: "/docs/pipelines",
    linkLabel: "Read the pipeline guide",
  },
  {
    area: "Data catalog",
    title: "Understand registered datasets",
    description:
      "Find datasets and review versions, profiles, field classifications, glossary terms, and recorded lineage.",
    href: "/docs/catalog",
    linkLabel: "Explore the data catalog",
  },
  {
    area: "Knowledge bases",
    title: "Retrieve evidence from your documents",
    description:
      "Manage knowledge bases, index documents, and inspect retrieved source material. Provider and worker availability depends on deployment.",
    href: "/docs/rag",
    linkLabel: "Read about retrieval",
  },
];

export default function ChangelogPage() {
  return (
    <main className={styles.page} id="main-content">
      <header className={styles.hero}>
        <div className={`site-container ${styles.heroInner}`}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>Product updates</p>
            <h1>What’s new in Core</h1>
            <p className={styles.lede}>
              A clear record of what the platform includes, with links to the
              guides behind each capability.
            </p>
          </div>
          <aside className={styles.versionSummary}>
            <p>Current documented version</p>
            <strong>0.1.0</strong>
            <span>Product documentation and release notes</span>
          </aside>
        </div>
      </header>

      <div className={`site-container ${styles.content}`}>
        <nav aria-label="Release index" className={styles.releaseIndex}>
          <p>Release index</p>
          <a href="#release-0-1-0" aria-current="location">
            <span>0.1.0</span>
            <span>Current version</span>
          </a>
        </nav>

        <article
          aria-labelledby="release-0-1-0"
          className={styles.release}
          id="release-0-1-0"
        >
          <header className={styles.releaseHeader}>
            <div>
              <p className={styles.eyebrow}>Current documented version</p>
              <h2 id="release-0-1-0">0.1.0</h2>
            </div>
            <p className={styles.releaseStatus}>Latest documentation</p>
          </header>

          <div className={styles.releaseIntro}>
            <h3>A connected path from source to useful answers.</h3>
            <p>
              Core brings data connections, pipeline workflows, catalog
              context, and document retrieval into a workspace-based platform.
              These are the capabilities described by the current product
              documentation.
            </p>
          </div>

          <ul className={styles.highlights}>
            {releaseHighlights.map((highlight) => (
              <li className={styles.highlight} key={highlight.area}>
                <p className={styles.highlightArea}>{highlight.area}</p>
                <div>
                  <h4>{highlight.title}</h4>
                  <p>{highlight.description}</p>
                  <Link href={highlight.href}>{highlight.linkLabel}</Link>
                </div>
              </li>
            ))}
          </ul>

          <aside aria-labelledby="availability-heading" className={styles.note}>
            <h3 id="availability-heading">Availability depends on your setup</h3>
            <p>
              Workspace permissions control which tools are available to each
              person. Connectors, background workers, storage, vector search,
              and model providers also depend on services configured for your
              Core deployment. The linked guides explain those boundaries.
            </p>
          </aside>
        </article>
      </div>

      <section aria-labelledby="docs-heading" className={styles.nextStep}>
        <div className="site-container">
          <div>
            <p className={styles.eyebrow}>Go deeper</p>
            <h2 id="docs-heading">Looking for setup steps or exact behavior?</h2>
            <p>
              Browse the Core documentation for workflows, access requirements,
              and deployment-specific details.
            </p>
          </div>
          <Link className="button button-dark" href="/docs">
            Read the documentation
          </Link>
        </div>
      </section>
    </main>
  );
}
