# Phase 04 session and API error lifecycle

Session expiry clears sensitive client state. Authorization failures and other
errors remain distinct and never expose raw upstream exception details.

```mermaid
flowchart TD
  Request[Workspace API request] --> Response{Response status}
  Response -->|Success| Render[Render real API response]
  Response -->|401| Event[Dispatch session-expired event]
  Event --> Clear[Clear sensitive query cache]
  Clear --> Return[Return to signed-out entry route]
  Response -->|403| Denied[Show access-denied state]
  Response -->|Other error| Sanitized[Show sanitized error and retry option]
  Render --> NoStore[Keep response non-cacheable at BFF boundary]
```
