# Dashboard architecture

## Boundaries

The dashboard is a presentation and interaction layer, not an authorization
boundary. Its permission-aware navigation improves discoverability; the API
must enforce workspace membership and each operation independently.

The browser uses the same-origin Next.js backend-for-frontend (BFF). The BFF
allowlists backend API paths, forwards the HttpOnly access cookie server-side,
checks request origin for mutations, propagates correlation IDs, disables
caching, and sanitizes upstream errors. Browser JavaScript never receives the
access token.

## Application structure

- `src/app` owns App Router pages, route layouts, loading/error boundaries and
  the BFF route handler.
- `src/features` owns domain-specific dashboard views and interactions.
- `src/components` contains shared layout and UI primitives.
- `src/providers` mounts query, theme and notification infrastructure once.
- `src/lib/api` centralizes typed API requests and error handling.
- `src/config/capabilities.ts` maps supported routes to required permissions
  and distinguishes available from planned modules.
- `packages/ui/src/tokens.css` provides semantic design tokens shared by the
  application.

The authenticated workspace shell is shared across workspace route
transitions. Workspace data uses explicit workspace-scoped query keys. On
workspace change, in-flight workspace queries are cancelled and cached
workspace data is removed before navigation to prevent previous-tenant data
from flashing in the new context.

## Implemented user flows

The current UI reads actual API responses for workspace summaries, data
sources, connector metadata, pipelines and versions, pipeline runs and tasks,
datasets and versions, audit events, and workspace settings. Search and
pagination are sent to the backend where supported. Loading, empty, error,
access-denied and not-found states are represented explicitly.

Connector pages use the backend registry's status and capability flags to
distinguish executable connectors from planned entries. Workspace data-source
operations use the session-aware BFF and workspace-scoped endpoints for
connection tests, discovery, bounded previews, request-driven sync, run
history, cancellation, retry, batches, checkpoints and raw-object manifests.
The API persists discovered schemas but does not expose a schema-read route;
the dashboard renders the streams returned by the latest discovery response.
File connectors are configured against the API's bounded file root because the
backend has no browser upload route. Webhook delivery history is derived from
webhook-triggered runs because there is no separate delivery-status endpoint.

Pipeline orchestration, storage operations, monitoring, notifications as a
persistent center, vector indexing, RAG execution and AI playground execution
are not claimed as available. Navigation marks planned capabilities and does
not invent data to fill unavailable modules.

## Resource lifecycle

Queries are scoped to workspace identity and have explicit cancellation and
invalidation behavior. Mutations report success only after the API confirms
the operation. Authentication expiry clears sensitive cached data and returns
the user to the entry route. The API remains responsible for authorization
even if a user edits a URL or client state.

See [ADR-015](../architecture/decisions/ADR-015-dashboard-bff-and-workspace-scope.md),
[ADR-016](../architecture/decisions/ADR-016-dashboard-theme-and-feedback.md),
[ADR-017](../architecture/decisions/ADR-017-workspace-query-lifecycle.md), and
the [Phase 04 request flow](../../flowcharts/15-phase04-dashboard-request-flow.md)
and [Phase 05 connector operations flow](../../flowcharts/44-phase05-dashboard-connector-operations.md).
