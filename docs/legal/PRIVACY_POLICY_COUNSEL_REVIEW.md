# Core Privacy Policy — owner and counsel review draft

**Not published. Not effective. Not offered for acceptance.** This draft describes only repository-verified behavior. Deployment-specific facts and legal conclusions remain bracketed. It does not replace the owner-supplied 1.0.0 draft.

## 1. Who operates Core

Core is operated by [LEGAL NAME], a [LEGAL FORM], registration number [REGISTRATION NUMBER], at [REGISTERED ADDRESS]. Contact us about privacy at [VERIFIED PRIVACY CONTACT]. The countries in which Core is offered are [COUNTRIES SERVED]. [COUNSEL: identify the entity's role for each processing activity and the applicable laws.]

## 2. What this draft covers

This draft concerns the Core website, dashboard, identity flow, workspaces, APIs, source connectors, ingestion, pipelines and audit features present in the repository. Availability in a production deployment and any customer-specific configuration require confirmation. A public demonstration route uses browser-local example data and is separate from customer workspaces.

## 3. Information Core may process

- **Accounts and identity:** email, display name, identity-provider subject and issuer, email-verification state, status, last sign-in time and profile metadata. The identity system may process registration, sign-in, recovery and security-event information. [VERIFY LIVE KEYCLOAK FIELDS AND RETENTION.]
- **Workspaces:** names, descriptions, settings, memberships, roles, invitations, invited email addresses and invitation state.
- **Connected sources:** connector configuration, credentials or credential references, source metadata, imported records, ingestion batches and raw-file content. Customer-selected sources may contain personal information; Core cannot determine their contents in advance.
- **Pipeline and dataset activity:** definitions, schedules, runs, task attempts, dataset metadata, storage references and processing results.
- **Operations and security:** audit actions, actor identifiers, resource identifiers, outcomes, correlation IDs, API-key metadata and application logs. Audit metadata fields can contain additional information depending on the event.
- **Browser preferences:** theme, motion, sidebar and demo-state preferences. See section 7.

[OWNER/ENGINEERING: confirm any other categories and whether sensitive data is permitted.]

## 4. Where information comes from and why it is used

Information may come from a user, an organization administrator, the configured identity provider, an authorized connector, an API client or normal use of the service. The implemented code uses it to authenticate users, administer accounts and workspaces, enforce access permissions, connect to selected sources, ingest and process data, show pipeline and dataset status, send invitations, and record security or operational events.

The applicable lawful basis for each purpose is [COUNSEL-APPROVED PURPOSE AND LAWFUL-BASIS TABLE]. The respective controller and processor roles are [COUNSEL-APPROVED ROLE ALLOCATION]. This draft does not decide either question.

## 5. Storage and recipients

The checked-in local stack uses PostgreSQL for application records, a separate PostgreSQL database for Keycloak, Redis for queue/cache functions, and local raw-object storage for ingested files. It also defines MinIO and Qdrant services; their presence in Compose does not establish production use or an AI processing flow. The actual hosting provider, storage locations and production regions are [VERIFIED HOSTING PROVIDERS AND REGIONS].

Depending on configuration, identity information may pass through Keycloak and [CONFIGURED IDENTITY BROKERS, IF ANY]; invitation email through [VERIFIED EMAIL PROVIDER]; and source data through the customer-selected connector endpoint. [VERIFIED SUBPROCESSOR LIST, CONTRACTS AND TRANSFER LOCATIONS] is needed before publication. Do not infer a recipient from a package or a local container alone.

## 6. AI and model use

The current audit found no operational AI model endpoint, model provider, prompt flow, embedding pipeline or RAG response path. Therefore this draft makes no claim that customer data is sent to a model or used for model training. If AI is enabled later, add [DATA SENT TO EACH MODEL], [PROVIDER AND REGION], [PROVIDER RETENTION], [TRAINING USE], and [HUMAN REVIEW] only after live verification and counsel review.

## 7. Cookies and local storage

The dashboard code sets short-lived HttpOnly cookies for an OIDC transaction, access session, refresh session and one-time sign-in notification. The code uses a `core-theme` preference cookie; auth pages also use a `core-auth-motion` cookie. Browser local storage holds theme and motion fallbacks, sidebar state and a browser-local demo state. The checked-in code lifetimes are documented in the [cookie inventory](COOKIE_INVENTORY.md). Actual Keycloak cookies, cookie domains and production behavior are [LIVE COOKIE INVENTORY]. No advertising or analytics integration was identified in the inspected app code; [PRODUCTION NETWORK CHECK] remains necessary.

## 8. Security

The code implements OIDC authorization-code sign-in with PKCE, HttpOnly dashboard session cookies, server-side API forwarding, workspace membership and permission checks, credential encryption in application code, API-key digests, correlation IDs and redaction patterns in logs. These are implementation observations, not a claim of certification or a guarantee against incidents. [PRODUCTION TLS, KEY MANAGEMENT, ACCESS CONTROLS, BACKUPS, INCIDENT PROCESS AND SECURITY TEST RESULTS] require live verification.

## 9. Retention and deletion

The code sets particular cookie lifetimes and has soft-delete markers for some workspace, source and pipeline records. It also stores ingestion batches, raw objects and audit logs. A complete account/data erasure workflow, log expiry, raw-object expiry, Keycloak deletion and backup expiry were not verified. Retention periods and deletion handling are [APPROVED RETENTION AND DELETION SCHEDULE]. Do not assume a soft-delete marker removes all copies.

## 10. Requests and choices

The API permits an authenticated user to view and change their display name. Workspace-authorized routes expose some records and audit listings. A complete personal-data access, correction, portability/export and erasure workflow has not been verified. Requests may be sent to [VERIFIED PRIVACY REQUEST CHANNEL], subject to [IDENTITY VERIFICATION AND RESPONSE PROCESS]. Applicable rights and response obligations are [COUNSEL REVIEW UNDER APPLICABLE LAW].

Users can change theme and motion preferences in the interface and can remove browser-local preferences through browser controls. [CONSENT MECHANISM, IF REQUIRED] remains to be determined.

## 11. Children, transfers and changes

The minimum account age is [OWNER-APPROVED MINIMUM AGE AND COUNSEL REVIEW]. The actual international transfers and safeguards are [VERIFIED TRANSFERS AND COUNSEL-APPROVED SAFEGUARDS]. Any change to an approved policy would require [VERSIONING AND NOTICE PROCESS]; none is established by this draft.

## 12. Contact

Privacy contact: [VERIFIED PRIVACY CONTACT]  
Postal address: [REGISTERED ADDRESS]  
Data Protection Officer or representative, if required: [COUNSEL DECISION AND VERIFIED CONTACT]

**Review gate:** Complete the [evidence table](LEGAL_REVIEW_EVIDENCE.md) and [open questions](LEGAL_REVIEW_QUESTIONS.md), obtain owner and counsel approval, then build and test publication/versioning separately. This file must not be rendered as an effective policy.
