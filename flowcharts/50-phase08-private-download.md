# Phase 08 private small download

```mermaid
flowchart LR
  Browser[Dashboard browser] --> Proxy[Authenticated Next.js API proxy]
  Proxy --> Auth[Workspace permission and object metadata]
  Auth --> Limit{Registered size up to 5 MiB?}
  Limit -- No --> Stream[Authenticated chunked stream]
  Stream --> Metadata{Provider size and digest metadata match?}
  Metadata -- No --> Reject[Reject read]
  Metadata -- Yes --> Browser
  Limit -- Yes --> Store[Bounded read from internal object store]
  Store --> Digest{Size and SHA-256 match?}
  Digest -- No --> Reject
  Digest -- Yes --> JSON[Base64 JSON response]
  JSON --> Browser
```

See [Mermaid source](50-phase08-private-download.mmd). The API authorizes the workspace. For files up to 5 MiB it bounds the read, verifies the bytes, and returns content through the JSON proxy. Larger files use an authenticated chunked stream after provider metadata verification.
