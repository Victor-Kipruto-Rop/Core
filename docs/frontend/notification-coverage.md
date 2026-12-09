# Notification coverage

| Module | Operation | Success | Failure | Loading | Verified |
| --- | --- | --- | --- | --- | --- |
| Workspace entry | Create workspace | Toast | Toast and inline error | Button pending | Existing page test, service test |
| Data sources | Create, update, delete metadata | Toast | Toast | Mutation pending | Service test; UI flow not browser verified |
| Pipelines | Create metadata | Toast | Toast | Mutation pending | Service test; UI flow not browser verified |
| Pipeline detail | Save version | Toast | Toast | Mutation pending | Service test; UI flow not browser verified |
| Pipeline detail | Copy configuration hash | Toast | Toast | Not needed | Service test; UI flow not browser verified |
| Shell | Sign out failure | Not applicable | Toast | Not shown | Not browser verified |

Read-only searches and navigation do not emit success toasts. Connector execution, pipeline execution, indexing, uploads, monitoring, security administration, and other future phase actions are not implemented and have no synthetic notifications.
