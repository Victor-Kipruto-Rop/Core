# Incremental synchronization and reconciliation

The 15-minute reconciliation task compares indexed content hashes and current
vector counts with storage checksums, repairs missing points, retries stale jobs,
removes deleted-source vectors/chunks and old database chunk versions, and scans
Qdrant for stale or orphaned points. Version deletion is always scoped to one document.

```mermaid
flowchart LR
  N0["15-minute scheduled reconciliation"]
  N1["Compare storage checksum, indexed version, and exact vector count"]
  N0 --> N1
  N1 -->|Changed source| N2["Create or recover indexing job"]
  N2 --> N3["Worker builds and verifies new vector version"]
  N3 --> N4["Retire previous document-scoped vector version and old chunks"]
  N1 -->|Missing current point| N2
  N1 -->|Current points complete| N9["Remove stale PostgreSQL chunk versions"]
  N1 -->|Deleted source| N5["Delete vectors and chunks; mark source_deleted"]
  N0 --> N6["Scan Qdrant in pages"]
  N6 -->|Missing document, deleted source, stale version| N7["Delete orphan point IDs"]
  N6 -->|Current or active next version| N8["Preserve points"]
```
