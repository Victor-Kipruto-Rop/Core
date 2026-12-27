---
slug: security
title: Security and access boundaries
description: Understand production API authentication, workspace authorization, permission checks, credential handling and deployment responsibilities.
category: Security
order: 1
version: 0.1.0
availability: available
updated: "2026-12-15"
keywords:
  - security
  - authentication
  - authorization
  - workspace
  - credentials
  - API keys
---

Core applies multiple access checks. A request may need an authenticated
identity or API key, workspace authorization, route-specific permission and
deployment-level approval. Passing one check does not imply access to every
resource. Exact identity-provider and deployment settings vary by
environment.

## Production API authentication

At the production API boundary, requests under `/api/v1` require an
`Authorization` header or `X-API-Key`, except for paths under
`/api/v1/auth/`. The exception is only for this middleware check; individual
authentication routes still apply their own behavior and are not a general
anonymous API bypass.

The application supports bearer-token authentication when an identity
provider has been configured. The presence of either header is not proof the
credential is valid: downstream authentication, workspace and permission
checks still apply. The configured identity provider handles sign-in; do not
assume Core provides a local username/password flow or a particular
multifactor, social-login or session-lifetime policy.

The generated OpenAPI schema and authorized operator documentation are the
source of truth for the authentication options enabled in a specific
deployment. Never place API credentials in dashboard JavaScript, public
frontend environment variables, URLs, analytics events or support messages.

## Workspace authorization and permissions

Workspace IDs in request paths are identifiers, not access grants. Protected
routes resolve the caller's workspace context and check membership or
service-principal access along with the required permission. Requests for an
inaccessible or unavailable resource may fail; do not infer access from
sidebar visibility or from a successful call to a different route.

The dashboard uses read permissions to control navigation visibility. The
API independently enforces action permissions for operations such as
creating or deleting a dataset, managing a connection, indexing a document,
reviewing a classification or acknowledging an alert. Platform monitoring
uses a separate operator-admin allowlist and is not an ordinary workspace
permission.

For knowledge bases, document-level grants further restrict which indexed
documents a caller can list or retrieve. A search result is not an
authorization grant to the underlying source. See
[Retrieval and knowledge bases](/docs/rag) for the applicable access checks.

## Mutation gates and browser origins

In production, a deployment with the administrative API disabled can reject
mutating `/api/v1` requests with `403` and error code `ADMIN_API_DISABLED`.
This is an operator-controlled safety gate; do not keep retrying a request
rejected by it.

The API's configured CORS policy currently permits cross-origin `GET`,
`HEAD` and `OPTIONS`, not cross-origin mutation methods. This does not make
same-origin dashboard operations equivalent to anonymous access. Use an
approved same-origin flow or an authorized server-side client; do not embed a
secret in browser code to work around CORS.

## Connector and storage credentials

Supply source and storage credentials through the protected credential
workflow referenced by the deployment. Credential handling uses configured
credential services; encryption and key management depend on operator
configuration. Do not copy secret material into connector definitions,
version control, logs, URLs, screenshots or documentation. If a credential
is exposed, notify the credential owner and rotate it according to the
organization's procedure.

When a connector or storage connection references a credential by ID, that
reference does not make the secret value safe to display. Use only the
least-privilege credential required by the source or destination. Details
about the accepted settings are in the [connector reference](/docs/data-sources/connectors)
and [storage guide](/docs/storage).

## Errors, correlation IDs and audit

API errors use a machine-readable error code and request metadata that
includes a correlation/request ID. Share the route, approximate UTC time,
error code and request ID with an authorized operator. Do not attach bearer
tokens, API keys, raw request bodies, personal data or secret values.

The API records audit events for implemented administrative and data
operations. Audit coverage is operation-specific; do not assume every read
or external system action is recorded. Use the workspace audit-log API and
deployment retention policy when investigating a change.

## Deployment responsibilities

Operators configure identity providers, API credentials, secret storage and
encryption keys, network access, TLS termination, backups, monitoring and
environment-specific hardening. The marketing documentation does not publish
private runbooks, service addresses, secret values or a production security
certification. Confirm controls and availability with the operator for the
environment you use.

## Related documentation

- [API routes and reference](/docs/api-reference#authentication-and-authorization)
- [Dashboard guide](/docs/dashboard-guide)
- [Source connectors](/docs/data-sources/connectors)
- [Storage, datasets and exports](/docs/storage)
- [Retrieval and knowledge bases](/docs/rag)
- [Contact Core](/contact)
