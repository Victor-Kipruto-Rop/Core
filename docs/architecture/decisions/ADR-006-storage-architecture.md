# ADR-006: Storage Architecture

- Status: Proposed for future phases; Phase 01 foundation accepted
- Context: Object storage and vector storage are future data-platform capabilities.
- Decision: Initialize S3-compatible MinIO and Qdrant service boundaries locally. Do not implement pipeline storage or vector-domain APIs now.
- Alternatives: Managed cloud storage only; embedded local stores.
- Consequences: Future implementation can use compatible APIs.
- Constraints: Persistent named volumes are for development only.
