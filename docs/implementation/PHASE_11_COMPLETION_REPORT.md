# Phase 11 completion report

**Status: INCOMPLETE (2026-12-09).**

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
- Custom Phase 11 Prometheus rule evaluation, assignment, escalation policies, and live provider escalation/recovery notifications are not implemented end-to-end.
- Authenticated browser streaming and populated inbox acceptance remain open; the browser session was unauthenticated during this tranche.
- Live digest delivery, provider failure/recovery, and cross-workspace isolation are unverified even though daily/weekly grouping is implemented.
- DNS pinning is implemented and unit tested, but a controlled runtime DNS-rebinding test has not been run.
- Live tenant isolation, worker/service failure and recovery, retention behavior, and authenticated browser/provider acceptance remain open. Performance has temporary isolated PostgreSQL evidence but no live production load.
- Phase 10 remains IN_PROGRESS, so it remains a prerequisite to Phase 11 completion.

No full Phase 11 acceptance or production-ready provider security claim is made.
