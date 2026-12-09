# ADR-015: Dashboard BFF and Workspace Authorization

- Status: Accepted for Phase 04
- Context: The browser dashboard needs API access without exposing bearer tokens
  and must not infer workspace access from navigation state or client-side data.
- Decision: Route dashboard API calls through a same-origin Next.js
  backend-for-frontend proxy. Store access tokens in HttpOnly cookies, forward
  them only from the server, restrict proxied API path roots, reject cross-origin
  mutations, and disable proxy response caching. Resolve workspace membership
  and permissions in FastAPI for every protected workspace operation. Use
  permission-aware UI only to explain and hide unavailable actions; it is not an
  authorization boundary.
- Alternatives: Browser-held bearer tokens with direct API calls; client-only
  workspace checks; unrestricted server-side URL proxying.
- Consequences: The browser uses one origin and never reads the access-token
  cookie. API authorization remains consistent for dashboard and non-dashboard
  clients. Compose configures the server-side API URL as `http://api:8000`;
  host-based development uses `http://localhost:8000`.
- Constraints: OIDC browser login and token exchange must be verified against
  the live Keycloak realm before production readiness is claimed. Cookie
  lifecycle, refresh and logout behavior remain subject to end-to-end testing.
