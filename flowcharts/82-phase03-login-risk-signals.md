# Phase 03 login risk signals

Keycloak compares login signals for verified accounts. It sends security
notifications and preserves Keycloak's existing authentication decisions. The
country and travel checks require a current, read-only City MMDB database.

```mermaid
flowchart TD
    A[Keycloak sign-in event] --> B{Known verified account?}
    B -- No --> Z[Keep ordinary Keycloak audit event]
    B -- Yes --> C{Failed sign-in?}
    C -- Yes --> D[Count known-account failures for 15 minutes]
    C -- No --> E[Compare source IP with previous sign-in]
    E --> F[Hash bounded browser and language headers; compare known hashes]
    F --> G{City MMDB available and IP mapped?}
    G -- Yes --> H[Compare country and travel speed between city centers]
    G -- No --> I[Skip geographic signals]
    H --> J[Check recent failed-attempt count]
    I --> J
    J --> K{Any risk signal?}
    K -- Yes --> L[Send security notification to verified email]
    K -- No --> M[Persist bounded baseline only]
    L --> M
```
