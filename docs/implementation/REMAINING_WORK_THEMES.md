# Remaining work themes

The themes below summarize open Phase 01–08 work. See the
[remaining-work tracker](./PHASE_01_TO_08_REMAINING_WORK_TRACKER.md) for
acceptance criteria and current evidence.

- **Repository and CI readiness:** Complete the full foundation verification
  matrix and provide remote CI evidence.
- **Authentication and identity providers:** Complete authorized GitHub
  callback, linking, duplicate-email, and user-driven cancellation/error
  acceptance; confirm Google OAuth branding and production callback settings;
  verify expired-link, `KC_RESTART`, and multi-tab recovery.
- **Production email:** Configure production SMTP and sender-domain
  authentication and verify registration, recovery, and invitation delivery.
- **Frontend live acceptance:** Verify authenticated real-provider flows in
  the browser.
- **Connectors and ingestion:** Test authorized Google Drive connection,
  refresh, discovery, extraction, retries/failures, durable ingestion, and
  representative workload performance.
- **Distributed orchestration:** Verify the full Dagster lifecycle across
  physical hosts, including failures, retries, recovery, concurrency, storage
  lifecycle, and restore.
- **Cloud storage and data lake:** Complete authorized AWS S3/R2 acceptance,
  connection rotation and migration, end-to-end publication, immutable
  versions, browser transfers, provider locking, reconciliation and restore,
  storage UI evidence, and security/performance acceptance.
- **Quality and documentation:** Reconcile historical test counts, provider
  evidence, and phase statuses across reports.
- **Legal and consent:** Obtain owner/counsel approval and implement approved,
  versioned legal documents with server-side acceptance records and flow tests.
- **Production readiness:** Verify the production origin and TLS, secrets and
  KMS, database/network configuration, and deployment controls.
