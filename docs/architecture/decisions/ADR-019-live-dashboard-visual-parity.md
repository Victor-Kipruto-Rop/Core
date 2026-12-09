# ADR-019: Live dashboard visual parity with the demonstration

## Status

Accepted for the Phase 04 frontend.

## Context

The public `/demo` dashboard established a compact visual design, while authenticated `/w/{workspaceSlug}` pages retained the earlier shell. The user requested the same layout and theme in the real dashboard, with live data in place of demonstration data.

## Decision

Apply the demo's sidebar, workspace selector placement, grouped navigation, header, cards, charts, lists, page spacing, and responsive rules to the authenticated workspace shell. Keep the existing shared theme tokens and branding. Existing workspace routes, same-origin API proxy, permission checks, command search, account actions, and error states remain active.

The overview renders its available metrics from the workspace summary API. Future-phase metric slots are visibly marked unavailable, never given simulated values. Activity and run charts use the first authorized API page and identify that scope. Unauthorized, loading, error, and empty states do not invent records. Future navigation entries appear disabled and labeled planned.

The shared resource table supports the same table/grid presentation choice as the demo without changing its API query. A visual pipeline builder can create a new immutable version through the existing pipeline API. It offers available control, source, storage, and event task types, requires a real source ID for source tasks and a valid event type for event tasks, and leaves validation and publishing to the backend. A newly created source opens its real operations drawer so connection testing and schema discovery can continue against the API.

## Consequences

- The live workspace and demo have matching visual structure and theme across desktop and mobile layouts.
- The API remains authoritative for data and access. The demo store never feeds authenticated pages.
- Exact widget content differs where the active phase has no backend capability. Live Keycloak callback acceptance remains a separate inherited blocker.

