# ADR-044: Persist public documentation feedback

- Status: Accepted
- Context: The public documentation portal needs a useful helpful/not-helpful
  interaction on its article pages. The marketing app has no durable data
  store, and the Core API production middleware requires authentication for
  `/api/v1` routes. The public portal must not embed an API credential in
  client-side code.
- Decision: Add a public, validated `POST /public/docs/feedback` Core API
  endpoint outside `/api/v1`. It records the documentation page slug/version,
  helpful vote, selected improvement reasons, optional details and creation
  time in PostgreSQL. It does not record a user identity or client IP address.
  The endpoint applies a shared Redis limit of 120 submissions per minute
  across the API deployment and caps request size and free-text length.
  The marketing app provides a same-origin `POST /api/docs-feedback` route
  that forwards to the configured server-only `API_BASE_URL`; the browser
  never calls the Core API origin directly.
- Alternatives: Keep a contact link with no feedback persistence; send
  feedback to a third-party service; add an authenticated dashboard-only
  workflow; collect identifying metadata to rate-limit each visitor.
- Consequences: A feedback response is shown as logged only after the API
  commits it. If the marketing API origin is not configured, the API database
  migration is absent, rate limiting is unavailable, or persistence fails,
  the page reports that feedback could not be saved. Submissions are
  anonymous; the optional free-text field is stored after trimming, so the
  interface warns visitors not to enter credentials or sensitive information.
  No public read endpoint or moderation UI is added.
- Constraints: Do not include API credentials in the marketing client bundle.
  Validate the public request, do not log its body, use bounded input sizes,
  and preserve the existing `/api/v1` authentication behavior.
- Verification: See the [marketing site guide](../../frontend/marketing-site.md),
  [API route guide](../../../apps/marketing/src/content/docs/api-reference.md)
  and [implementation tracker](../../implementation/IMPLEMENTATION_TRACKER.md).
