# API client and server state

## Request path

Browser requests target the same-origin BFF, not a hardcoded backend host.
The BFF forwards credentials server-side and returns non-cacheable responses.
The centralized client handles typed payloads, cancellation, bounded request
time, correlation IDs, response validation and sanitized API errors.

Do not expose access tokens to client components or log credentials, raw
upstream bodies or internal exception details. GET requests do not create
success toasts. Unsafe mutations are not automatically retried.

## Workspace isolation

Use query keys that include the workspace ID for every tenant-scoped
resource. Resource search is permission-gated and uses workspace-scoped keys.
On workspace transition, cancel in-flight workspace queries, clear prior
workspace cache entries, then navigate. Do not infer authorization from a
workspace slug or selected workspace.

Queries should only be enabled when their prerequisites are available. Keep
security-sensitive data reasonably fresh and invalidate resource keys after
successful mutations. Avoid polling unless a real backend operation requires
it. Do not optimistically report success for destructive, security-sensitive,
or unsupported operations.

## Error behavior

The client parses API errors into a stable application error shape and avoids
showing raw backend messages. Authentication expiry triggers sensitive cache
cleanup and returns to the signed-out entry flow. Field validation remains
inline; meaningful mutation outcomes use the shared notification service.

For detailed authorization, session and BFF boundaries, see
[ADR-015](../architecture/decisions/ADR-015-dashboard-bff-and-workspace-scope.md)
and [ADR-017](../architecture/decisions/ADR-017-workspace-query-lifecycle.md).
