# Phase 04 frontend test layers

Component and fixture-backed browser tests complement static checks. Live
identity acceptance is a separate check and remains blocked by callback config.

```mermaid
flowchart TD
  Components[Focused component tests] --> Unit[Vitest and Testing Library]
  Permissions[Capability and authorization UI tests] --> Unit
  Unit --> Browser[Playwright browser tests]
  Browser --> Fixtures[Isolated deterministic API fixtures]
  Browser --> Accessibility[Axe scans and responsive checks]
  Browser --> Identity[Live OIDC acceptance]
  Identity -->|Callback configured| Protected[Verify real protected routes]
  Identity -->|Callback rejected| Blocked[Record blocker; do not claim acceptance]
  Unit --> CI[CI lint typecheck unit E2E and build]
  Browser --> CI
```
