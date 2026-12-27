# ADR-005: Environment Configuration

- Status: Accepted for Phase 01
- Context: Backend and browser configuration have different trust and exposure boundaries.
- Decision: Use Pydantic Settings for typed backend configuration and strict public environment validation in Next.js. Staging and production reject development credentials and debug mode; staging requires HTTPS public endpoints, API-key digest configuration, and credential encryption. Production additionally requires HTTPS service endpoints, authenticated STARTTLS email, and AWS KMS.
- Alternatives: Ad hoc process environment access.
- Consequences: Startup failures are explicit, development defaults are centralized, and staging cannot silently start with local-only security defaults.
- Constraints: Never expose backend secrets through `NEXT_PUBLIC_*`.
