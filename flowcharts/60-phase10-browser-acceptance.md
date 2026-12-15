# Phase 10 browser acceptance

```mermaid
flowchart LR
    test[Playwright monitoring acceptance] --> session[Fixture-backed session state]
    session --> workspace[Workspace summary and alert route]
    workspace --> acknowledge[Authorized alert acknowledgement]
    session --> admin[Platform monitoring route]
    admin -->|non-admin| denied[Access denied]
    session -.->|live OIDC credentials unavailable| oidc[Authenticated Keycloak browser gate]
```

See [Mermaid source](60-phase10-browser-acceptance.mmd). Chromium and Firefox
exercise the monitoring UI using fixture-backed sessions and mocked API
responses. A live OIDC-authenticated monitoring workflow remains unverified
because no local browser-test credentials are configured.
