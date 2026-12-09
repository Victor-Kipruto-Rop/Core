# Owner workspace provisioning

See [Mermaid source](24-phase04-workspace-provisioning.mmd). Workspace owners
complete required preferences and make explicit invite-team and connect-source
decisions. Setup state is resumable. A source must be persisted before its
connection test because connector tests operate on a stored source; failures
leave the step pending for retry or an explicit skip. The API validates
workspace readiness and records membership completion before dashboard access.
