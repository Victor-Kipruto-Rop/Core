# ADR-016: Dashboard theme, Core branding, and feedback

- Status: Accepted for Phase 04
- Context: Implemented dashboard pages shared a blue palette and a letter placeholder as platform identity. Sonner was already mounted once and wrapped by `notify`.
- Decision: Keep the existing component and provider structure. Set dark as the default while preserving the `next-themes` storage key and system option. Put semantic colors in `packages/ui` tokens. Render the Core hexagon through a reusable component and public assets. Keep one Sonner mount at the root and route mutation feedback through the shared service and safe API error mapping.
- Consequences: Existing pages inherit the palette without new API contracts or duplicate toasters. Future modules must use the same tokens and feedback service.
- Constraints: External Keycloak screens are outside this repository's theme; authenticated browser verification remains blocked by the live callback URI configuration.
- Root hydration note: A browser extension or other pre-hydration script can add a private attribute to `<body>`. React reported this as a root attribute mismatch even though Core's server HTML did not emit it. Suppress the body-level warning only; descendant hydration checks remain active. A focused Playwright test injects the reported marker and checks that no warning is emitted.
