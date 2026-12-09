# Phase 08 Bronze storage slice

```mermaid
flowchart TD
  Extract[Connector extracts batch] --> Encode[Canonical JSON and SHA-256]
  Encode --> Key[Server builds workspace Bronze key]
  Key --> Store{Configured raw destination}
  Store -->|local| Local[Private atomic local write]
  Store -->|s3| S3[Bounded worker thread writes S3 object]
  S3 --> Verify[Stream object back and verify SHA-256]
  Local --> Manifest[Insert workspace raw manifest and batch]
  Verify -->|match| Manifest
  Verify -->|mismatch or error| Failed[Mark ingestion failed]
  Manifest --> Commit[Commit batch and checkpoint together]
  Commit --> Done[Batch durable]
```

The object write and PostgreSQL transaction are separate. Reconciliation is still required for an object written before a failed database commit. Existing Phase 05 object keys are retained through their manifests.
