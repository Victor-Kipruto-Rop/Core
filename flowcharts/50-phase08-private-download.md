# Phase 08 private small download

See [Mermaid source](50-phase08-private-download.mmd). The API authorizes the workspace. For files up to 5 MiB it bounds the read, verifies the bytes, and returns content through the JSON proxy. Larger files use an authenticated chunked stream after provider metadata verification.
