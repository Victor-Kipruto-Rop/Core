# Data processing inventory

Status: **IN_PROGRESS**. This maps checked-in capabilities; it does not select
legal bases or decide controller and processor roles.

| Data | Purpose visible in code | System | Review need |
| --- | --- | --- | --- |
| Identity claims and account profile | Sign-in, account lookup, workspace access | Keycloak, Next.js, FastAPI, PostgreSQL | Provider claims and legal role |
| Workspace names, members and roles | Workspace administration and authorization | FastAPI, PostgreSQL | Access and deletion rules |
| Connector configuration and credentials | Source connection and execution | FastAPI, credential storage | Secret handling and third-party authorization |
| Source and pipeline metadata | Ingestion and run orchestration | FastAPI, PostgreSQL, Redis | Retention and customer instructions |
| Audit events and correlation IDs | Security and operations | FastAPI logs and audit tables | Retention and access |
| Theme and UI preferences | Remember interface choices | Cookies and localStorage | Cookie disclosure |
| AI prompts, embeddings and outputs | Not verified as operational | Planned services | Do not describe as active processing |

Review actual deployed services and network flows before publishing a Privacy
Policy. A planned feature in a flowchart is not evidence of current processing.
