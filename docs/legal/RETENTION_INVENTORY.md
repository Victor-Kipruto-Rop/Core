# Retention inventory

Status: **IN_PROGRESS**. No approved operational retention schedule was found.

| Data class | Known implementation | Policy decision needed |
| --- | --- | --- |
| Account and identity data | User and Keycloak identity records exist. | Retention after account closure and Keycloak erasure. |
| Workspace and membership metadata | PostgreSQL models exist; workspace has `deleted_at`. | Soft-delete lifecycle, export and final erasure. |
| Connector credentials | Encrypted credential versioning exists. | Rotation, revocation, deletion and backups. |
| Source, pipeline and dataset records | Models and APIs exist. | Deletion and history policy by workspace. |
| Operational and audit logs | Logging and audit models exist. | Actual production retention and access controls. |
| Auth cookies | Code lifetimes in [cookie inventory](COOKIE_INVENTORY.md). | Keycloak cookie and server-session retention. |
| Object, vector and AI data | Roadmap and partial infrastructure boundaries. | Confirm actual use before setting a retention period. |
| Backups | No approved backup schedule found. | Storage period and expiry after active deletion. |

Do not insert guessed periods into a public policy.
