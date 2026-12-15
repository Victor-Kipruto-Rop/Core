import Link from "next/link";

function getDocumentationBaseUrl(): URL | undefined {
  const configuredUrl = process.env.NEXT_PUBLIC_DOCS_URL?.trim();
  if (!configuredUrl) return undefined;

  const url = new URL(configuredUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_DOCS_URL must use http or https");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.replace(/\/+$/, "").endsWith("/docs")
  ) {
    throw new Error(
      "NEXT_PUBLIC_DOCS_URL must point to the public /docs path without credentials or query parameters",
    );
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
  return url;
}

function getStatusUrl(docsBaseUrl: URL | undefined): string | undefined {
  const configuredUrl = process.env.NEXT_PUBLIC_STATUS_URL?.trim();
  if (!configuredUrl) {
    return docsBaseUrl ? new URL("/status", docsBaseUrl).toString() : undefined;
  }

  const url = new URL(configuredUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("NEXT_PUBLIC_STATUS_URL must use http or https");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.replace(/\/+$/, "").endsWith("/status")
  ) {
    throw new Error(
      "NEXT_PUBLIC_STATUS_URL must point to the public /status path without credentials or query parameters",
    );
  }
  return url.toString();
}

export default function HelpPage() {
  const docsBaseUrl = getDocumentationBaseUrl();
  const statusUrl = getStatusUrl(docsBaseUrl);
  const dashboardGuideUrl = docsBaseUrl
    ? new URL("dashboard-guide", docsBaseUrl).toString()
    : undefined;
  const gettingStartedUrl = docsBaseUrl
    ? new URL("getting-started", docsBaseUrl).toString()
    : undefined;
  const apiReferenceUrl = docsBaseUrl
    ? new URL("api", docsBaseUrl).toString()
    : undefined;
  const apiRoutesUrl = docsBaseUrl
    ? new URL("api-reference", docsBaseUrl).toString()
    : undefined;

  return (
    <main className="entry-page" id="main-content">
      <section className="entry-card">
        <p className="eyebrow">Help</p>
        <h1>Dashboard guide</h1>
        <p className="entry-description">
          Read the Core guides for workspace, data source, pipeline and data
          management workflows. What you can do depends on your account
          permissions and the services enabled for your deployment.
        </p>
        {docsBaseUrl ? (
          <div className="help-doc-links">
            <a className="button button-primary" href={docsBaseUrl.toString()}>
              Open Core documentation
            </a>
            <a className="button button-secondary" href={dashboardGuideUrl}>
              Dashboard guide
            </a>
            <a className="button button-secondary" href={gettingStartedUrl}>
              Getting started
            </a>
            <a className="button button-secondary" href={apiReferenceUrl}>
              Deployment API reference
            </a>
            <a className="button button-secondary" href={apiRoutesUrl}>
              API route guide
            </a>
          </div>
        ) : (
          <p role="status">
            Documentation link is not configured. Ask your Core operator for the
            documentation portal URL.
          </p>
        )}
        {statusUrl ? (
          <a className="button button-secondary" href={statusUrl}>
            System status
          </a>
        ) : (
          <p className="help-status-unconfigured">
            System status link is not configured. Ask your Core operator for the
            public status page URL.
          </p>
        )}
        <Link className="button button-primary" href="/">
          Return to workspace selection
        </Link>
      </section>
    </main>
  );
}
