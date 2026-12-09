# Local S3 image assessment — 2026-12-08

## Current state

- Compose previously pinned `quay.io/minio/minio:RELEASE.2024-12-18T13-15-44Z`; that pull returned HTTP 401. During this work an independently started `rustfs/rustfs:latest` container was found healthy under the `data-platform-minio-1` service name. The owner requested MinIO, so Compose now specifies the local official MinIO source build, and that service was recreated using the built image without deleting its volume.
- The [upstream MinIO repository](https://github.com/minio/minio) was archived on 2026-04-25. Its [last listed upstream release](https://github.com/minio/minio/releases) recommends building a container from source. An old, inaccessible image is unsuitable as a reproducible development dependency.

## Owner decision and current source

The owner chose to keep MinIO and declined the alternative fork. The [official MinIO repository](https://github.com/minio/minio) describes the community edition as source-only. Its [latest release](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z) fixes a reported security issue and instructs operators to build a container from source. The local build recipe in `infrastructure/minio/Dockerfile` checks out that exact official release commit, `9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a`, and builds a non-root image. The repository is archived and no longer maintained, so this is a **local development** path, not a production security or support claim.

The previous Silo candidate was only assessed by manifest inspection and was **not selected**:

```
docker.io/pgsty/silo:RELEASE.2026-11-12T00-00-00Z@sha256:c20d112390b9a9ce8c11b8af95ad35bcaa62f4759663c09c936cd8d2b511f329
```

The tag exposes `linux/amd64` and `linux/arm64` manifests. The digest above is the OCI index digest returned by `docker buildx imagetools inspect` on 2026-12-08. Registry visibility establishes access to the manifest, not that the image pulls, starts, or passes Core's authenticated object test.

## Safety and verification sequence

1. The existing `data-platform_minio-data` volume was backed up read-only to a private `0600` archive in `/tmp`; the archive passed a tar integrity listing. The volume was not deleted. The active RustFS container may have written to that volume after the backup, so inspect compatibility before treating it as a MinIO data migration.
2. The exact upstream source built successfully into local image `data-platform-minio:RELEASE.2025-10-15T17-29-55Z`; the binary reports commit `9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a`. The image runs as UID/GID 10001, and Compose retains localhost-only ports and the internal network.
3. Only the object-store service was recreated. It reports healthy. `make test-integration` passed seven tests, including authenticated MinIO object creation/read/deletion and Core's S3 raw-store write/readback/checksum contract against an isolated bucket.
4. Restart, backup restoration, and compatibility with any prior RustFS data remain unverified. The archived upstream repository is not a production support commitment.

Build and integration results are recorded in the [Phase 08 report](PHASE_08_COMPLETION_REPORT.md).
