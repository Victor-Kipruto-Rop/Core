import { NextResponse } from "next/server";

const maintenancePage = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Planned maintenance | Core</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/maintenance.css" />
  </head>
  <body>
    <div class="maintenance-page">
      <header class="maintenance-header">
        <img
          alt="Core"
          class="maintenance-logo"
          height="40"
          src="/branding/core-wordmark-black.svg"
          width="95"
        />
        <span class="maintenance-label">Public site status</span>
      </header>
      <main class="maintenance-main">
        <aside
          aria-label="Public website is temporarily unavailable"
          class="maintenance-panel"
        >
          <div class="maintenance-panel-head">
            <span>Website availability</span>
            <span class="maintenance-code">503</span>
          </div>
          <div class="maintenance-panel-body">
            <div class="maintenance-state">
              <span class="maintenance-state-dot"></span>
              <span>Temporarily unavailable</span>
            </div>
            <h1>Planned maintenance</h1>
            <p>
              We’re making updates to the public site. Please check back soon.
            </p>
          </div>
          <img
            alt=""
            aria-hidden="true"
            class="maintenance-watermark"
            height="180"
            src="/branding/core-icon.svg"
            width="180"
          />
          <div class="maintenance-panel-foot">
            <span>The Unified Data Platform</span>
            <span>Core / 01</span>
          </div>
        </aside>
      </main>
      <footer class="maintenance-footer">
        <span>The Unified Data Platform</span>
        <span>Thanks for your patience.</span>
      </footer>
    </div>
  </body>
</html>`;

export function middleware() {
  if (process.env.MARKETING_MAINTENANCE_MODE !== "true") {
    return NextResponse.next();
  }

  return new NextResponse(maintenancePage, {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "retry-after": "300",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.svg|maintenance.css|branding/).*)",
  ],
};
