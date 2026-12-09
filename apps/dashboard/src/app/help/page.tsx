import Link from "next/link";

export default function HelpPage() {
  return (
    <main className="entry-page" id="main-content">
      <section className="entry-card">
        <p className="eyebrow">Help</p>
        <h1>Dashboard guide</h1>
        <p className="entry-description">
          The dashboard manages workspace metadata supported by the current API.
          Connector execution, pipeline orchestration, storage operations,
          monitoring, and RAG workflows are not available yet.
        </p>
        <Link className="button button-primary" href="/">
          Return to workspace selection
        </Link>
      </section>
    </main>
  );
}
