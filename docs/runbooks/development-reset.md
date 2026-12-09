# Development reset

Ordinary cleanup and shutdown preserve database, Redis, MinIO and Qdrant volumes.

Run `make clean` to remove generated build and test artifacts.

## Destructive reset

`make reset` asks for explicit `RESET` confirmation before removing containers and named persistent volumes. This operation destroys local database, object storage and vector data and must not be used on environments containing important data.
