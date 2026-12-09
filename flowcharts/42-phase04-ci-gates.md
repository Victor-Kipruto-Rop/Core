# Phase 04 CI gates

CI runs the browser suite with its required Chromium runtime between unit
checks and the production build.

```mermaid
flowchart TD
  Commit[Pull request or protected branch push] --> Install[Install locked Python and pnpm dependencies]
  Install --> Backend[Python lint format typecheck and tests]
  Install --> Frontend[Frontend lint typecheck and unit tests]
  Backend --> Browser[Install Playwright Chromium and run E2E]
  Frontend --> Browser
  Browser --> Build[Build frontend]
  Build --> Compose[Validate Docker Compose configuration]
  Compose --> Status[Publish required CI result]
  Browser -->|Failure| Failure[Fail CI]
  Build -->|Failure| Failure
```
