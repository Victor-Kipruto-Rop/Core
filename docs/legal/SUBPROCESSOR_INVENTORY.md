# Provider and subprocessor inventory

Status: **IN_PROGRESS**. A local component is not necessarily a production
subprocessor. The operator must confirm contracts, locations and roles.

| Function | Repository evidence | Production provider and location |
| --- | --- | --- |
| Identity | Keycloak; optional Google/GitHub broker links if configured | Unverified |
| Email | Local Mailpit and configurable SMTP | Unverified |
| Database | Local PostgreSQL | Unverified |
| Object storage | MinIO/S3-compatible code and Compose boundary | Unverified |
| Cache/queue | Redis | Unverified |
| Vector store | Qdrant boundary | Unverified |
| AI models | No verified production provider | Unverified |
| Analytics and payments | No production integration found | Unverified |

No provider should be named as an approved public subprocessor until the
operator verifies the actual deployment and contractual processing roles.
