# Phase 04 mutation and toast lifecycle

Feedback follows confirmed API outcomes. Validation stays inline, duplicate
submissions are prevented, and successful writes invalidate affected queries.

```mermaid
flowchart TD
  User[User submits metadata form] --> Validate[Validate fields locally]
  Validate -->|Invalid| Inline[Show inline field errors]
  Validate -->|Valid| Pending[Disable duplicate submission]
  Pending --> Request[Send typed mutation through API client]
  Request --> Result{API confirms success?}
  Result -->|Yes| Invalidate[Invalidate affected workspace queries]
  Invalidate --> Success[Show success toast]
  Result -->|No| Parse[Parse sanitized error]
  Parse --> InlineOrToast[Show field error or deduplicated error toast]
  Pending --> Loading[Optional loading toast for long operation]
  Loading --> Result
```
