# Configuration boundary

Phase 01 backend settings live in `platform_shared.config`, browser settings in `apps/dashboard/src/lib/env.ts`, and local examples in `.env.example`. Environment-specific files belong here only when a later phase has a concrete consumer; do not duplicate secrets or active defaults.
