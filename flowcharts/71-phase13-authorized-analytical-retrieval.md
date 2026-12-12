# Authorized analytical retrieval

Analytical requests use a validated query shape against the latest committed,
checksum-verified dataset version in the authenticated workspace. Callers never
submit SQL text.

```mermaid
flowchart TD
  Q["Authenticated analytical request"]
  A["Require datasets.read"]
  D["Resolve dataset and latest committed verified version within workspace"]
  V["Validate requested fields against registered schema"]
  O["Read only the version's Parquet object"]
  C{"Checksum, size, row count, and schema valid?"}
  X["Fail closed; do not query"]
  T["Register Arrow table as the only relation"]
  S["Build allowlisted SQL with bound values"]
  E["Execute with external access disabled and resource caps"]
  R["Return at most 100 rows and audit metadata"]
  Q --> A --> D --> V --> O --> C
  C -->|No| X
  C -->|Yes| T --> S --> E --> R
```
