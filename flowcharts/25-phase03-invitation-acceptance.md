# Workspace invitation acceptance

See [Mermaid source](25-phase03-invitation-acceptance.mmd). Workspace
invitations use a one-time cryptographic token whose hash is stored by the API.
The recipient can inspect safe workspace and role details before signing in or
registering. Acceptance requires an active verified identity matching the
invited email. Membership activation, invitation consumption, and the audit
record are committed together; workspace permissions are resolved by the API.
Memberships with incomplete onboarding continue through the existing
onboarding gate before the dashboard.
