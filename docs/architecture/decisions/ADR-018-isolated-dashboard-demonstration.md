# ADR-018: Isolated dashboard demonstration

## Status

Accepted for the Phase 04 frontend extension.

## Context

The requested reference dashboard presents workflows from future platform phases. The current authenticated workspace routes must continue to show API data and enforce the existing session and workspace boundaries. Backend services for many requested operations do not exist yet.

## Decision

Provide a clearly labeled, public `/demo` experience with browser-local example state. Its route, provider, data model, and UI state are separate from `/w/{workspaceSlug}`. The demonstration never calls future domain APIs or presents generated results as live platform results. Source wizard endpoints use the reserved `example.invalid` domain, and credentials are not persisted. Demo workspace switching filters local resources, notices, audit entries, and conversations. The existing root toaster provides feedback.

Use the reference page's compact grouped navigation, dense overview, tables, activity charts, and three-panel AI layout as visual guidance while retaining the project's branding. Add `zustand` for persisted presentation preferences, `recharts` for overview and monitoring charts, and `@xyflow/react` for the interactive pipeline canvas. All three are used by the demo and pinned in the lockfile.

## Consequences

- The demonstration is useful without a running API or identity provider, and browser checks can verify its interactions.
- Local storage holds only example resources and demonstration conversations. Clearing browser storage or using Reset demo restores seed state.
- Generic resource pages and deterministic simulations do not implement the future connector, orchestration, RAG, billing, security, or monitoring services. Their real workflows remain governed by the phase roadmap.
- Authenticated workspace acceptance remains dependent on the existing Keycloak callback configuration.

