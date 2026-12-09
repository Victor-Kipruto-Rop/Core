# External rollout and migration

The repository implementation does not deploy itself. External systems remain
unchanged until an operator deliberately activates the updated theme and
metadata in the intended environment.

## Before production

1. Select and approve the public Core origin. Set `NEXT_PUBLIC_APP_URL` at
   dashboard build time; it is optional locally and must not contain
   credentials or query parameters.
2. Confirm domain ownership and legal approval for the Core name, descriptor,
   tagline, product description and any third-party identity-provider
   branding requirements.
3. Configure the production email sender and delivery provider with SPF,
   DKIM and DMARC. Do not use the development `.local` sender.
4. Build and deploy the dashboard with its generated static assets. Verify
   canonical/social metadata against the approved public origin.
5. Deploy the Core Keycloak theme and email theme using the environment's
   established deployment process. Activate them explicitly and verify
   sign-in, registration, recovery, verification and email rendering.
6. Confirm approved OAuth provider consent pages and callback flows with
   authorized accounts. External Google/GitHub screens are not controlled by
   these repository assets.

## Keycloak and data safety

Updating `data-platform-realm.json` or theme source does not mutate an
already-imported realm. Apply a reviewed, narrow update to the live realm and
client display-name fields; do not re-import a complete realm export into a
stateful instance as a branding shortcut. Preserve client IDs, redirect URIs,
issuer, keys, users, roles and persisted credentials.

This rebrand needs no database migration and no volume reset. Do not remove
Compose volumes or recreate user accounts. Verify changes in a disposable
environment first, and retain an operator-approved rollback path.

## Release checks

- Run the repository validation in [TESTING.md](TESTING.md).
- Verify all public metadata, favicons, PWA install icons and social previews
  using the actual public origin.
- Send test transactional emails to Mailpit or an approved test mailbox and
  inspect a representative set of clients.
- Verify Keycloak login and email themes in supported browsers, including
  dark/light/system preference, reduced motion and keyboard navigation.
- Confirm internal technical identifiers and persisted user preferences are
  unchanged.

Do not claim production branding, external OAuth verification, or email
deliverability until those environment-specific checks have evidence.
