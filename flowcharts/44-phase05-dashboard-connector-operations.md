# Phase 05 dashboard connector operations

The dashboard uses backend-reported connector capabilities, authenticated
workspace-scoped APIs and real operation results. Missing upload, persisted
schema-read and webhook-status routes are disclosed rather than represented as
working controls.

```mermaid
flowchart TD
  Page[Open workspace connector or data-source page] --> Scope{Workspace read permission?}
  Scope -->|No| Denied[Show access denied]
  Scope -->|Yes| Registry[Load connector registry and workspace sources]
  Registry --> Capabilities[Read backend status and capability flags]
  Capabilities --> Create{Create source?}
  Create -->|Yes| Eligible[Allow implemented connectors with executable capabilities]
  Create -->|No| Source[Open existing workspace source operations]
  Eligible --> Source
  Source --> Actions{Capability and role check}
  Actions -->|Test| Test[POST connection test]
  Actions -->|Discover| Discover[POST schema discovery]
  Discover --> Schema[Render returned stream and field definitions]
  Actions -->|Preview| Preview[GET bounded source preview]
  Preview --> Table[Render returned records in a table]
  Actions -->|Sync| Sync[POST request-driven sync]
  Sync --> History[Refresh run history, batches, checkpoints and raw manifests]
  History --> RunState{Run state}
  RunState -->|Queued or running| Cancel[Allow cancellation]
  RunState -->|Failed or cancelled| Retry[Allow retry]
  Actions -->|Webhook| Webhook[Show signed inbound endpoint guidance and latest webhook run]
  Actions -->|File input| File[Show bounded path or bucket guidance; no upload control]
  Test & Schema & Table & Cancel & Retry & Webhook & File --> Feedback[Use centralized notifications and query invalidation]
```
