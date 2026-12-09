# Isolated cloud storage test resources

The owner will provide real AWS S3 and Cloudflare R2 test resources later. Keep credentials in a local secret store or an ignored environment file; never commit them or paste them into a ticket. The Phase 08 live tests are **not verified** until these resources are available.

## AWS S3

Provide these values to the test runner through a secure environment:

```text
CORE_TEST_AWS_BUCKET=[ISOLATED_TEST_BUCKET]
CORE_TEST_AWS_REGION=[REGION]
CORE_TEST_AWS_ACCESS_KEY_ID=[TEST_IDENTITY_ACCESS_KEY_IF_USED]
CORE_TEST_AWS_SECRET_ACCESS_KEY=[TEST_IDENTITY_SECRET_IF_USED]
CORE_TEST_AWS_SESSION_TOKEN=[OPTIONAL_SHORT_LIVED_TOKEN]
```

Prefer a short lived role or test identity limited to the isolated bucket. Allow creation, read, listing, and deletion only under a dedicated `core-phase08-test/` prefix. Record the bucket region, encryption policy, versioning setting, lifecycle rule, and whether the identity may delete test objects. The test runner must refuse a bucket or prefix not explicitly marked for tests.

## Cloudflare R2

```text
CORE_TEST_R2_ACCOUNT_ID=[ACCOUNT_ID]
CORE_TEST_R2_BUCKET=[ISOLATED_TEST_BUCKET]
CORE_TEST_R2_ACCESS_KEY_ID=[SCOPED_TEST_TOKEN_ID]
CORE_TEST_R2_SECRET_ACCESS_KEY=[SCOPED_TEST_TOKEN_SECRET]
CORE_TEST_R2_ENDPOINT_URL=[ACCOUNT_S3_ENDPOINT]
```

Scope the R2 token to the isolated test bucket. Record the jurisdiction/region expectation and any lifecycle or retention controls. No production bucket or tenant object should be used for compatibility tests.

## Live verification checklist

Once real resources are supplied, test scoped upload, HEAD, streamed readback, checksum mismatch, list pagination, and deletion; then test denied access and provider-specific error handling. Clean up only objects created with the dedicated test prefix. Record the outcome in the Phase 08 completion report without recording credentials.
