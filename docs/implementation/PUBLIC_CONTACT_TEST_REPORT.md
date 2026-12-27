# Public contact verification — 2026-12-15

## Verified locally

- `uv run pytest -o addopts='' apps/api/tests/test_contact.py -q`: 10 passed. Covers persistence and reference response with an isolated session double, validation, payload size, support-recipient gate, rate-limit rejection and SMTP failure tolerance.
- `uv run pytest -o addopts='' apps/api/tests/test_app.py apps/api/tests/test_docs_feedback.py apps/api/tests/test_contact.py -q`: 25 passed.
- `uv run ruff check` and `uv run ruff format --check` on the new Python endpoint, model, migration and tests: passed.
- `uv run pyright` on the endpoint, model and tests: 0 errors.
- `uv run alembic heads`: `9c13d4e5f6a7 (head)`.
- `pnpm --filter @platform/marketing typecheck` and `lint`: passed.
- `pnpm --filter @platform/marketing build`: passed; `/contact` and `/api/contact` are present in the route output.
- Headless Chromium against a fresh local production server: `/contact` loaded at 390, 768 and 1440px with the exact page title, no horizontal overflow or page errors, five required-field errors on empty submit and a working `/privacy` link. With valid fields and no configured API origin, the proxy returned 503; the form preserved its values and displayed the specified error toast. A successful browser submission remains unverified.
- Full-page [mobile](../frontend/screenshots/contact-mobile-390.png) and [desktop](../frontend/screenshots/contact-desktop-1440.png) screenshots were visually inspected: the form is centered, the name fields stack on mobile, and the existing navigation and footer are present without extra contact sections.
- Headless Chromium with an intercepted 201 response verified the client success path: the button stayed disabled while the request was pending, a forced second click generated only one request, and success cleared the email, displayed the inquiry reference and toast, and offered a new-message action. This test did not exercise the real API or database.

## Unverified acceptance

A real isolated PostgreSQL, Redis and SMTP stack was not configured for this task. The running Compose stack belongs to existing workspace work and was left untouched. The migration was not applied to that stack. Database persistence, Redis rate limiting, outbound confirmation/support delivery and complete browser submission against real services remain unverified. There is no SMTP retry queue; an email failure leaves a stored inquiry requiring operator follow-up. Production intake requires `API_BASE_URL`, `CONTACT_SUPPORT_EMAIL`, a verified SMTP sender and recipient, and the migration.
