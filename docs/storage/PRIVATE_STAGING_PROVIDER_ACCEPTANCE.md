# Phase 4: provider acceptance on private staging

This is preparation for #62, not proof of live provider support. Complete
Phases 1–3 first. Run only with reviewed isolated staging infrastructure,
synthetic test data, separately authorized scoped provider accounts and
approved cost/egress limits. Never reuse production or personal cloud
credentials. Do not print or attach credentials, tokens, private bucket names,
live account IDs, raw customer data or workspace content.

## Independent fixtures and expected results

The repository includes two exact synthetic CSVs:
`tests/fixtures/provider_acceptance/core-alpha.csv` (two data rows) and
`core-beta.csv` (one data row). Preserve bytes unchanged, including line
endings. Before upload locally record SHA-256 and byte sizes. Do not confuse
three CSV data rows with the connector's two file records.

| Provider | Source scope | Required captured content |
| --- | --- | --- |
| Google Drive | Newly created ordinary My Drive folder; two CSVs and one native Sheet named `core-native-sheet`; no MIME filter; page size 1; include file content | Exactly two downloaded CSV records with identical bytes; one native spreadsheet record metadata-only (no content). A distinct outside-folder synthetic CSV must never be listed/imported. |
| AWS S3 | Isolated test bucket, explicit region and unique `core-phase04-test/<run>/` prefix, two CSVs, page size 1 | Precisely two file records with exact keys and bytes. A sentinel outside prefix must not be imported. |
| Cloudflare R2 | Separate isolated R2 bucket and credential; account S3 endpoint and explicit region `auto`; unique test prefix and two CSVs | Same two-record byte checks as AWS; no cross-provider credentials or bucket fallback. |

Create a fresh synthetic Core data source for each test; attach the encrypted
credential reference instead of inline credentials. Ensure Drive credential
access and folder scope are approved; a folder filter is not an OAuth access
boundary. Use a separate outside control to test the provider credential's
actual permission boundary, not merely absence in listing. For S3 use
trailing-slash prefix, scoped list/read and deny access to outside/unapproved
objects. These fixtures do not verify uploads/exports, shared Drive support,
native Google export, consumer AI subscriptions or automatic billing linkage.

## Run through actual Core

1. Validate the staging principal, workspace context, source configuration and
   provider credentials through authorized operator configuration; ensure a
   nonmember and restricted viewer cannot read or alter another workspace's
   resource. Verify provider credentials remain encrypted and absent from
   browser responses. Disable real provider egress until test authorization.
2. Upload the exact two files and controls using the approved provider account.
   Then run Test connection and preview; those return metadata only. A
   successful connection/HeadBucket is not proof of read access or complete
   pagination. Record the fixture source and first-page result.
3. Start an actual full refresh on the isolated source, without a limit that
   truncates the expected files. Check the actual run succeeded, with two S3
   file records or three Drive records including the Sheet, and persisted
   batch counts. Record run ID and exact reviewed source revision. Inspect
   actual batch/raw-manifest association. Repeat with a separate synthetic
   source for access denial, token revocation and retry/failure paths; do not
   treat partially written batches on a failed run as completion.
4. For **one new synthetic source only**, save the full
   `GET /api/v1/workspaces/{workspace_id}/data-sources/{source_id}/files`
   response as `manifest-list.json`. Fetch each corresponding raw **batch**
   object directly from the approved private platform storage with the
   authorized operator's read-only access. The API's object checksum is the
   hash of the serialized JSON batch, not the provider's CSV. Save unchanged
   raw bytes as `<manifest-id>.json` using its actual UUID, not the object key.
   Confirm batch manifests belong to the specific observed ingestion run.
   Capture files only from a fresh test source; do not include historical
   objects or credentials. Use a separate protected directory per source.
5. Run the offline content verifier; it checks the raw manifest checksum,
   byte size and record count, exact file bytes, no duplicate/missing/foreign
   file records, and the Drive native-Sheet metadata-only control.

```bash
python scripts/verify-provider-capture.py --provider drive --capture-dir /path/to/drive-capture
python scripts/verify-provider-capture.py --provider aws --prefix core-phase04-test/aws-pilot/ --capture-dir /path/to/aws-capture
python scripts/verify-provider-capture.py --provider r2 --prefix core-phase04-test/r2-pilot/ --capture-dir /path/to/r2-capture
```

The verifier's pass means **offline captured content is correct**; it cannot
establish origin, actual provider authorization, TLS, access denial or runtime
execution. Preserve separate run/tenant evidence. No live provider traffic
or control actions are triggered by this verifier.

For negative tests, verify missing/invalid/repeated pagination tokens and
out-of-prefix responses fail closed (local connector fixtures cover these
S3 conditions). Real providers need their own observed tests of permission
denial, revoked credentials, interrupted read, rate limiting/retry, and the
16 MiB file/object cap. Keep cleanup limited to the specific synthetic scope
and only with authorization.

## Optional AI

Follow [Workspace AI provider setup](../runbooks/workspace-ai-provider.md).
Run no-AI onboarding first and verify non-model services work. In a new
workspace without its verified model, answer generation is denied rather than
falling back to a shared key. For each **separately approved** provider/model
(Anthropic Console, Gemini project, OpenAI Platform), confirm model discovery,
explicit authorization of one short fixed synthetic generation probe and
usage attributable to the authorized project. Use only approved synthetic
source excerpts; an unapproved passage must not leave Core, and revoked
workspace credentials must fail without global-key fallback. Compare visible
provider-project evidence, not a connection badge. Check privacy/terms and
billing controls before sending any real content; no ChatGPT/Codex consumer
subscription sign-in claims. Defer provider calls if no approved keys or
spending limits exist. Record the provider and outcome without secrets.

Close #62 only after actual authorized connector, model-scope (if included),
and negative-path evidence; no offline fixture pass substitutes for these.
