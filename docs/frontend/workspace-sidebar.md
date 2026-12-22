# Workspace navigation and backend contracts

Every sidebar item goes to a workspace-scoped view. Navigation filters are a convenience; the API continues to authorize every request based on the current workspace and role. Read-only views do not request key or credential secrets. Unavailable records and failed requests are not replaced with mock data.

| Sidebar area | API-backed experience |
| --- | --- |
| Workspace | Overview reads workspace summary; onboarding reuses the existing setup flow and disappears once setup is complete. |
| Data engineering | Data sources, connectors, pipelines and runs retain their existing API-backed views. Schedules loads the selected pipeline’s schedules and links to its existing schedule manager. |
| Data management | Catalog, glossary, processing and storage retain their current integrations. Lineage loads the selected dataset’s recorded graph and links to the dataset-level details. |
| AI and knowledge | The document, embeddings and vector-index views load data for the selected knowledge base, and link into the relevant existing management view. AI Playground, Conversations and AI evaluations open the existing workspace assistant and evaluations UI. |
| Operations | Existing workspace monitoring, notifications and audit routes remain in place. Infrastructure remains platform-admin-only and must continue to be authorized by the backend. |
| Administration | Settings is unchanged. Members, Roles, API keys, Credentials and Service accounts are connected read-only inventories. The former billing placeholder now opens Core’s actual **Embedding usage** estimates. Core does not expose an invoicing endpoint. |

The schedule, lineage and knowledge-base selectors fetch a page of resources and request the selected resource only. Identifiers come from the authorized workspace response, and query keys are scoped by workspace and resource ID. Existing management screens remain the place to change schedules, manage documents and quotas, or invite members.

The browser test in `apps/dashboard/tests/e2e/workspace-sidebar.spec.ts` uses controlled API fixtures. It exercises desktop and mobile sidebar navigation, scoped requests, deep links and a denied route; it does not establish live Keycloak authentication, live provider health, or production deployment.
