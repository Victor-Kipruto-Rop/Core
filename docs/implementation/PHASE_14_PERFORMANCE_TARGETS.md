# Phase 14 local performance targets

Status: engineering acceptance target established 2026-12-13. The earlier Phase 14 notes called for performance verification but contained no numeric targets. These numbers define the local graph and draft benchmark; they do not represent a previously approved production SLA.

| Workload | Target |
| --- | --- |
| Validate a 100-node, 99-edge executable graph in process | p95 at most 250 ms over 50 samples |
| Save a 100-node draft through the Phase 14 service and PostgreSQL transaction | p95 at most 500 ms over 30 sequential writes after five warmups |
| Sequential persisted draft throughput on the same workload | At least 10 writes per second, calculated from mean write latency |

Run `PHASE14_TEST_DATABASE_URL=postgresql+asyncpg://[test credentials]@127.0.0.1:[port]/phase14_test uv run python scripts/benchmark_phase14.py` against a disposable PostgreSQL 16 database migrated through `6f2a4c8d1b3e`. The script refuses a non-local or differently named database, uses synthetic data, and removes its rows. The benchmark includes service validation, locking, audit writes, commit, and refresh. It excludes browser rendering, HTTP transport, concurrent users, and provider latency.

The targets are intentionally above the local baseline to allow CI and development-machine variation while still detecting a material regression. Provider response and retrieval performance need separate workload definitions and authorized provider availability before numeric targets can be set. Report cold and warm local-model latency separately; do not treat provider rate limits as a performance pass.
