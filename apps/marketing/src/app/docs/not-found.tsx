import Link from "next/link";

export default function DocsNotFound() {
  return (
    <main className="docs-page" id="main-content">
      <section className="docs-not-found">
        <p className="docs-eyebrow">Documentation</p>
        <h1>This guide is not available.</h1>
        <p>
          The page may have moved or may not be published for the current Core
          version.
        </p>
        <Link href="/docs">Browse published documentation</Link>
      </section>
    </main>
  );
}
