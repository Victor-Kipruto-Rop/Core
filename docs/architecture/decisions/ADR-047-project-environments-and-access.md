# ADR-047: Project environments and access

- Status: Accepted
- Decision:
  - Keep projects inside the existing workspace boundary. Project roles
    (`admin`, `editor`, `viewer`) grant project access to active workspace
    memberships; workspace owners and administrators retain their existing
    override. The API remains authoritative for access checks.
  - Give each project exactly three isolated environment records:
    development, staging, and production. Environment configuration is
    non-secret JSON; sensitive-looking keys are rejected.
  - Store environment variable values encrypted with the existing credential
    encryption mechanism and return names/status only. Secret values remain
    write-only in the dashboard API.
  - Archive projects without removing their configuration. Permanent deletion
    explicitly cascades project environments, access grants, and variables;
    the audit history is retained.
  - Persist the selected project and environment per workspace in the
    dashboard browser. This is presentation context, not an authorization
    boundary and does not scope existing workspace-level resources.
  - Persist validated CPU, memory, storage, and concurrent-run settings as
    environment policy. Do not claim execution enforcement or infrastructure
    provisioning until a project-aware executor consumes these settings.
- Consequences: Project access is enforced for project management routes, but
  existing pipelines and other workspace-level resources are not assigned to a
  project by this decision. Environment secrets are not injected into runtime
  jobs, and resource limits are not enforced by the current scheduler/executor.
  Those integrations require explicit project/environment ownership on the
  execution path.
