# Connect storage as a data source

Open **Data sources → New data source**. A source reads a provider or bucket. It does not change where Core stores generated assets; workspace storage destinations are managed separately in **Cloud storage**.

| Source | Configure | What Core reads |
| --- | --- | --- |
| Google Drive | An encrypted Google OAuth credential, optional folder ID, and optional MIME types. Use the credential's approved Drive access. | Metadata for visible files. With content enabled, uploads are streamed one file at a time, up to 16 MiB. Google-native Docs, Sheets, Slides, and other native file types remain metadata-only. A folder filter selects direct children, not descendants. |
| AWS S3 | Standard AWS region, an existing bucket and optional prefix, and an encrypted credential with access to that location. Other AWS partitions can use their approved HTTPS endpoint under **Other HTTPS S3-compatible storage**. | Lists matching objects and reads their bytes, up to 16 MiB each. |
| Cloudflare R2 | Account ID, bucket, optional prefix, and a scoped R2 S3 credential. | Uses the S3 protocol against the account endpoint. The app does not create buckets. |
| MinIO or another S3-compatible service | Use the server-configured endpoint or enter a compatible HTTPS endpoint, region, bucket, and optional prefix with a scoped credential. | Uses the same supported list and read operations. Private endpoint access is subject to the deployment's existing allowlist and network policy. |

Authorized operators can add credentials directly from the source form. Drive accepts an existing OAuth refresh credential; this is not a Google consent screen. S3 accepts an access key and secret, with an optional session token. The connector configuration stores a credential **reference** only. Never paste secrets into source configuration or send them in chat. An external endpoint never inherits the server's object storage credentials.

After you create a source, Core opens its operation panel. Run **Test connection** before relying on the source. Then use Preview or the relevant ingestion action. A successful connection test verifies current access, not that every file, native-document format, object, or permission is supported. External providers require authorized live accounts to confirm provider-specific connection and reads.
