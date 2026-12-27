# ADR-043: Public system status feed

- Status: Accepted
- Context: The public marketing site needs an honest view of system availability.
  Internal monitoring already records API scrape health and bounded request
  metrics in Prometheus, but its platform views are restricted to operators.
  The current scrape configuration does not cover every customer-facing
  service, and Alertmanager data is not approved for direct public disclosure.
- Decision: Serve the public status page from the marketing app and proxy only
  allow-listed status GET routes server-side to the Core API. The API exposes
  a sanitized public service catalog and Core API summary; recorded daily
  uptime is derived from Core API Prometheus scrape data. Services without
  configured telemetry, and missing or stale measurements, are unknown, never
  healthy. These read-only routes are exempt from production API
  authentication; all other `/api/v1` routes retain their existing
  protection. Monitoring labels, internal target names, logs, traces and
  Alertmanager incidents are not returned.
- Status semantics: Missing or stale scrape data is unknown, not operational.
  A confirmed unavailable API target can be reported as an API outage, but
  partial scrape coverage does not establish overall platform health.
  Request-performance measurements require at least 100 actual requests in
  the selected period. Daily uptime is published only when at least 80% of
  expected 15-second scrapes were recorded; missing days are omitted.
- Consequences: `API_BASE_URL` must be configured on the marketing server to
  enable live data. The catalog includes public website, dashboard,
  authentication and data-operation entries, but only the Core API is
  monitored. The feed depends on the marketing app, API and Prometheus, so it
  is not an independent outage channel. Public probes, incidents, maintenance
  publishing, subscriptions, RSS/webhooks, administration and independent
  hosting remain unimplemented. No service-level objective or full-platform
  availability claim is made.
- Verification: See the [public site guide](../../frontend/marketing-site.md),
  [API reference](../../../apps/marketing/src/content/docs/api-reference.md)
  and [implementation tracker](../../implementation/IMPLEMENTATION_TRACKER.md)
  for current coverage and verification evidence.
