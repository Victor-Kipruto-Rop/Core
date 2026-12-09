# Core brand coverage

| Surface | Implementation | Remaining owner evidence |
| --- | --- | --- |
| Shared brand name, descriptor, motto, copy and mark geometry | Canonical JSON manifest, typed Python loader and dashboard import | None for repository source |
| Dashboard shell, auth, error, workspace and legal UI | React brand components and canonical copy | Browser review after the final build |
| Dashboard title, description, robots and social metadata | Next.js metadata; public origin is optional | Configure the approved public origin before publishing |
| Favicon, PWA icons and maskable icon | Generated SVG, PNG, ICO and web manifest | Verify install behavior on target browsers/devices |
| API title, description, health/version display name and logging default | Shared settings derive Core display values | Verify deployment environment overrides |
| Keycloak login and email theme source | Generated brand symbol/copy; email uses PNG | Activate updated theme on the live realm and send real test mail |
| Realm/client human display names | Checked-in realm export says Core | Live Keycloak values are not changed by source edits |
| External identity provider display/consent pages | Controlled by Google/GitHub provider consoles | Authorized account verification and provider branding review |
| Production sender/domain | Local Mailpit configuration remains development-only | Domain, SPF/DKIM/DMARC and deliverability are external blockers |
| Persistent database, buckets and service identities | Existing identifiers remain unchanged | No migration required |

## Scope guard

The animated auth network is an illustrative sign-in graphic, not a running
pipeline or data operation. The brand marketing message does not authorize
claims that deferred platform features are available. `/demo` remains an
explicitly browser-local demonstration.
