# Phase 11 completion report

**Status: INCOMPLETE (updated 2026-12-13).**

## Additional implementation on 2026-12-13

- Added workspace-scoped alert rule APIs and scheduled evaluation of allowlisted database and outbox counts. Evaluation history, threshold testing, pending/firing/resolved transitions, recovery events, and resolution on rule disablement are implemented.
- Added escalation policy APIs and a scheduled worker that queues deliveries to configured recipients/channels after rechecking membership and channel availability. Quiet hours and repeat intervals are supported in code.
- Added alert listing/details, assignment, acknowledgement, and silencing APIs, with workspace alert, rule, and escalation screens in the dashboard.
- Connected connector failure, ingestion result, schema drift, completed dataset profiling, and processing quality degradation to registered outbox events.
- Added branded HTML plus plain-text email content, retaining provider-acceptance semantics.
- Migration `7a11b2c3d4e5` upgraded, passed Alembic schema comparison, and downgraded on an isolated disposable PostgreSQL 16 database. On 2026-12-13, the persistent Compose database was backed up and advanced through Phase 14 revision `6f2a4c8d1b3e` to `7a11b2c3d4e5`; the current API image was rebuilt and deployed. The database schema check reports no new operations after excluding Dagster-owned tables.

These additions do not close Phase 11. Authorized external providers, secure optional-email unsubscribe, retention policy selection and execution, maintenance windows, complete event emitter coverage, live tenant and browser acceptance, and production load remain open. The new UI has not completed authenticated provider and responsive acceptance.

## Implemented in this tranche

- Persistent recipient-scoped inbox materialization from the existing PostgreSQL outbox, using static templates.
- Outbox event emitters for workspace creation, pipeline outcomes, membership add/removal, and processing completion/failure.
- Workspace channel, preference, delivery-history, and dead-letter retry APIs.
- SMTP, Slack incoming webhook, and HMAC-signed generic webhook adapter implementations.
- Encrypted storage for webhook endpoint URLs and signing material.
- A leased delivery worker with bounded retries, dead-lettering, and guards that skip jobs after channel disablement or membership revocation.
- Workspace settings UI for channel setup/testing/disablement, delivery preferences, and recent delivery attempts.
- Focused backend and dashboard tests, plus repository-wide tests, static checks, and a production dashboard build. Exact results are in the [test report](PHASE_11_TEST_REPORT.md).
- DNS-pinned HTTPS webhook requests that preserve the validated hostname for TLS verification, with focused regression coverage.
- Migration `d4e5f6a7b8c9`, which adds the `notifications.manage` permission and grants it to eligible system roles.
- Authenticated workspace SSE, PostgreSQL `LISTEN/NOTIFY`, migration `e5f6a7b8c9d0`, proxy streaming, and dashboard query invalidation. Focused API, proxy, and UI tests pass; the isolated database migration and trigger signal were verified live. Authenticated browser stream acceptance remains open.
- Daily/weekly notification digest grouping implemented in the delivery worker. Due rows for the same workspace, recipient, channel, and frequency are sent as one digest and accepted or retried together; focused tests cover digest content and grouped worker acceptance.
- Alertmanager platform synchronization now creates, fires, acknowledges, silences, unsilences, and resolves parallel Phase 11 `NotificationAlert` records. Arbitrary Alertmanager workspace labels are not trusted for tenant assignment.
- Added recipient-scoped notification list/unread indexes in migration `f1g2h3i4j5k6`. Temporary PostgreSQL benchmarks passed 250 ms/100 ms thresholds at 10k and 100k and 2500 ms/1500 ms thresholds at 1m.
- An isolated PostgreSQL upgrade through the current Alembic head and an authenticated local Keycloak/OIDC browser workflow for notification preferences, channel setup, and the inbox empty state.
- An authenticated browser email-channel test accepted by an isolated Mailpit service, which captured the test message; the test channel was disabled afterward.
- A Compose dashboard bind fix required for host access when the service is attached to multiple Docker networks.

## Acceptance still open

- Migration downgrade was intentionally not run; the isolated PostgreSQL schema is at `e5f6a7b8c9d0`.
- Local Mailpit accepted the browser SMTP channel test, but external SMTP, Slack, and webhook delivery remain unverified; authorized external provider endpoints are unavailable. An earlier test before Mailpit was attached returned HTTP 503.
- The authenticated inbox rendered its empty state, but no fresh domain event was generated to verify outbox-to-inbox materialization or a populated notification workflow. The synthetic account’s email-verification state was enabled administratively for OIDC testing; the normal verification action remains unverified.
- Arbitrary workspace PromQL is intentionally unsupported; allowlisted workspace metrics are implemented. Assignment and escalation policies are implemented in code, while live provider escalation/recovery notifications remain unverified.
- Authenticated browser streaming and populated inbox acceptance remain open; the browser session was unauthenticated during this tranche.
- Live digest delivery, provider failure/recovery, and cross-workspace isolation are unverified even though daily/weekly grouping is implemented.
- DNS pinning is implemented and unit tested, but a controlled runtime DNS-rebinding test has not been run.
- Live tenant isolation, worker/service failure and recovery, retention behavior, and authenticated browser/provider acceptance remain open. Performance has temporary isolated PostgreSQL evidence but no live production load.
- Phase 10 remains IN_PROGRESS, so it remains a prerequisite to Phase 11 completion.

No full Phase 11 acceptance or production-ready provider security claim is made.
