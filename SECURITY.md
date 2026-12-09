# Security

## Reporting

Report suspected vulnerabilities privately to the repository maintainers. Do not open a public issue with exploit details or credentials.

Include affected component, reproduction conditions, impact and suggested remediation where available. The maintainers will coordinate triage and disclosure.

## Phase 01 controls

Phase 01 includes development-only credentials, production secret and CORS validation, restricted CORS, validated correlation IDs, credential-redacted logs, security headers, secret exclusion, non-root containers and network isolation by Compose configuration.

Authentication, RBAC, encryption at rest, tenant isolation, credential encryption, audit logging and complete governance controls remain future work.
