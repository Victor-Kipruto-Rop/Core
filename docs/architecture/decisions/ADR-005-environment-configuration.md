# ADR-005: Environment Configuration

- Status: Accepted for Phase 01
- Context: Backend and browser configuration have different trust and exposure boundaries.
- Decision: Use Pydantic Settings for typed backend configuration and strict public environment validation in Next.js. Production rejects insecure credentials and debug mode.
- Alternatives: Ad hoc process environment access.
- Consequences: Startup failures are explicit and development defaults are centralized.
- Constraints: Never expose backend secrets through `NEXT_PUBLIC_*`.
