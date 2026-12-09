# Core legal information audit

Status: **IN_PROGRESS** (2026-12-08). This is a source audit, not legal approval.

## Operator and publication facts

| Fact                                                  | Finding    | Evidence / next owner action                                                                                                                                                    |
| ----------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legal operator, registered address and number         | Unverified | No approved operator record found in the repository. Owner must supply the registered identity.                                                                                 |
| Operating jurisdiction and governing law              | Unverified | Owner and counsel must identify applicable law before Terms publication.                                                                                                        |
| Privacy, support and legal contacts; DPO              | Unverified | No verified public contact was found. Do not fabricate an address or officer.                                                                                                   |
| Approved Privacy Policy and Terms versions            | None found | The owner supplied a 1.0.0 Privacy Policy draft with unfilled operator, dates, contacts, retention and provider references. No Terms text or approval record has been supplied. |
| Approval, publication and effective dates             | None found | Publication remains locked until authorized approval is recorded.                                                                                                               |
| Hosting provider, regions and international transfers | Unverified | Compose describes local infrastructure, not production hosting. Owner must verify deployment contracts and regions.                                                             |
| Retention and backup deletion policy                  | Unverified | See [retention inventory](RETENTION_INVENTORY.md).                                                                                                                              |
| Account and customer-data deletion process            | Unverified | Workspace model has `deleted_at`; no complete self-service erasure workflow was found.                                                                                          |
| Payment provider and commercial terms                 | None found | Do not describe paid plans or payment processing as active.                                                                                                                     |

## Implementation evidence

The owner-supplied Privacy text is preserved, with Markdown table and link formatting, as
[`OWNER_PRIVACY_POLICY_DRAFT.md`](OWNER_PRIVACY_POLICY_DRAFT.md). It is a review
input, not an approved or effective policy. The development `/privacy` route
renders an unpublished preview and replaces unresolved bracketed fields with
explicit pending-confirmation text. No approval, publication, or effective
date has been set. Its proposed AI training, data sale, lawful-basis, breach-notification
and regional-rights statements require operational and counsel review before
publication.

| Area                      | Verified from repository                                                                                             | Publication caution                                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                  | Keycloak realm export, Next.js OIDC authorization-code flow with PKCE, and HttpOnly dashboard session cookies exist. | Live successful password, Google, GitHub and required-action flows remain unverified in Phase 03. Credentials are handled in the Keycloak authentication flow; the dashboard does not collect a password. |
| Account data              | FastAPI `User` stores email, display name, identity issuer/subject, verification state and login time.               | Operator role as controller/processor needs legal review.                                                                                                                                                 |
| Workspaces                | Workspace, membership, role and permission models and APIs exist.                                                    | Describe only verified isolation; do not promise a regulatory certification.                                                                                                                              |
| Sources and processing    | Connector, data-source, ingestion and orchestration code exists; Phase 05/06 reports describe partial verification.  | Do not present all connector, pipeline or storage roadmap items as available.                                                                                                                             |
| Storage                   | Local Compose uses PostgreSQL, Redis, MinIO and Qdrant boundaries.                                                   | Production provider, regions, encryption configuration, backup lifecycle and data classes need operational confirmation.                                                                                  |
| AI and RAG                | Roadmap and flowcharts describe future RAG features.                                                                 | No operational model provider or AI conversation retention was verified.                                                                                                                                  |
| Email                     | Local Keycloak export uses Mailpit; FastAPI has SMTP support.                                                        | Production sender and provider remain unverified.                                                                                                                                                         |
| Logging                   | Correlation middleware and audit-log model exist.                                                                    | Operational log retention, access and monitoring need confirmation.                                                                                                                                       |
| Cookies and local storage | Actual identifiers and code lifetimes are recorded in [cookie inventory](COOKIE_INVENTORY.md).                       | Keycloak's own cookies must be inventoried from a live realm and version before publication.                                                                                                              |
| Registration acceptance   | Keycloak registration includes its inherited `termsAcceptance` macro.                                                | No approved Terms version or authoritative acceptance record exists. The macro alone is insufficient evidence of acceptance.                                                                              |

Repository sources include `apps/dashboard/src/lib/auth/oidc.ts`,
`apps/dashboard/src/app/api/auth/callback/route.ts`,
`apps/api/src/platform_api/models/`, `apps/api/src/platform_api/api/v1/`,
`infrastructure/keycloak/data-platform-realm.json`, and
`docs/implementation/IMPLEMENTATION_TRACKER.md`.

## Legal review references

The applicable jurisdiction has not been established. Counsel should assess
the relevant law after the operator and service footprint are confirmed. Primary
texts for conditional review include the [Kenya Data Protection Act](https://kenyalaw.org/akn/ke/act/2019/24)
and [EU GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/). Listing
these sources does not assert that either applies to Core.

## Required owner confirmations

1. Registered operator, jurisdiction, legal and privacy contact details.
2. Production hosting, regions, subprocessors and transfers.
3. Data categories, purposes, lawful bases and controller/processor roles.
4. Retention, backups, export, erasure and incident processes.
5. Approved policy text, versions, effective dates and publication authorization.

Until these are provided, production routes must show publication status, not
draft agreements, and no draft may be presented for Terms acceptance. The
development Privacy preview remains clearly marked as unapproved and
ineffective.
