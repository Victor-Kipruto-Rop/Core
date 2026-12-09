# Privacy Policy — owner review draft

**Unpublished. Not effective. Do not display as an agreement or use for
registration acknowledgment.** Operator identity, jurisdiction, processing
roles, production providers, retention, rights and contact details are missing.

This outline separates repository-verified technical facts from decisions that
need operational verification and counsel. See the
[legal information audit](LEGAL_INFORMATION_AUDIT.md).

## 01 Introduction and scope

Core is a DataOps and AI platform under development. The legal operator, covered
services, audience and controller/processor roles are **owner confirmation
required**. Do not claim an operational AI service based on roadmap diagrams.

## 02 Information processed

Checked-in account and workspace models store email, display name, identity
issuer/subject, verification status, workspace metadata, membership and role.
Connector and pipeline models may process customer-configured source data.
Confirm actual production data categories and whether visitor information,
support messages and diagnostic identifiers are collected.

## 03 How information is obtained

Identity claims arrive through the configured Keycloak OIDC flow. Users and
workspace administrators may supply profile and workspace details. Connectors
may access authorized external sources when configured. Confirm production
collection channels and any externally supplied data.

## 04 Purposes and legal bases

The code uses identity and workspace records to authenticate and authorize
access. It uses source and pipeline metadata to perform configured operations.
Owner and counsel must determine actual purposes, legal bases and notices for
each processing activity. Do not treat required Terms acceptance as general
consent.

## 05 Authentication and identity

Keycloak is the configured identity service. The dashboard uses OIDC
authorization code with PKCE and HttpOnly session cookies. Registration,
recovery, verification and optional external brokers need live verification
before detailed public claims. The dashboard does not render password inputs;
Keycloak does. Confirm which broker claims are actually received.

## 06 Customer data and connected sources

Customers configure sources and credentials through workspace APIs. A source
disconnection is not the same action as deleting previously ingested records.
Confirm source types deployed, extraction scope, access controls, disconnection
and deletion effects, and instructions from customer organizations.

## 07 Data operations

Connector and orchestration slices exist; complete production behavior and
retention need verification. Describe only deployed extraction, validation,
transformation, scheduling, error handling and export operations in the final
policy.

## 08 AI and retrieval

No production AI model provider or prompt processing path was verified in this
audit. Owner confirmation required before disclosing AI inputs, outputs,
training restrictions, external providers or conversation retention.

## 09 Storage and hosting

Local Compose includes PostgreSQL, Redis, MinIO and Qdrant boundaries. This
does not establish production hosting or location. Confirm actual providers,
regions, backups and encryption controls.

## 10 Cookies and browser storage

The [cookie inventory](COOKIE_INVENTORY.md) records identifiers and code
lifetimes visible in this repository. Keycloak-managed cookies and production
third-party scripts need live inspection. Confirm any nonessential tracking and
genuine consent controls before publication.

## 11 Sharing and subprocessors

The [provider inventory](SUBPROCESSOR_INVENTORY.md) lists potential service
roles; it does not verify production subprocessors. Confirm contracts, purpose,
recipient categories, access locations and transfers.

## 12 International transfers

Production processing locations and transfer arrangements are unknown. Counsel
must determine what disclosures and safeguards are required for the confirmed
footprint.

## 13 Retention

The [retention inventory](RETENTION_INVENTORY.md) has no approved periods.
Confirm account, customer data, logs, audit events, cookies, vector data and
backup schedules. Distinguish active deletion from backup expiry.

## 14 Security

The repository contains OIDC, workspace permission checks, credential
encryption and audit-log structures. Deployment controls, coverage and
assurance claims need verification. Do not claim absolute security or a
certification without evidence.

## 15 Individual rights

The operator and applicable jurisdictions are unknown. Counsel must identify
applicable rights, request channels, authentication, timelines and exceptions.

## 16 Account and data deletion

No complete self-service deletion workflow was found. Owner confirmation is
needed for request handling, export, workspace data deletion and backup expiry.

## 17 Children

No approved age policy exists. Counsel and owner must determine whether this
section is needed and its exact wording.

## 18 Changes

Define an approved versioning, notice and effective-date process. Do not change
effective dates automatically on deployment or silently replace old versions.

## 19 Contact and complaints

Insert verified operator and privacy contact details only after owner approval.
Counsel must confirm any regulator reference and complaint process.
