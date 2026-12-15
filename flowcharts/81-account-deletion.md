# Account deletion

```mermaid
flowchart TD
    A[User confirms DELETE] --> B[Dashboard sends Core API request]
    B --> C{Owns workspace?}
    C -- Yes --> D[409: transfer ownership]
    C -- No --> E{Deletion client configured?}
    E -- No --> F[503: no mutation]
    E -- Yes --> G[Transaction: anonymize Core user and remove memberships]
    G --> H[Write workspace audit entries and deletion job]
    H --> I[202: pending]
    I --> J[Revoke all Core dashboard sessions]
    I --> K[Worker obtains service client token]
    K --> L{Keycloak DELETE result}
    L -- 204 or 404 --> M[Mark job completed]
    M --> O[Keycloak rejects refresh tokens from deleted identity]
    L -- Error --> N[Record error code and retry with backoff]
    N --> K
```

The Core account becomes inaccessible when the transaction commits. Keycloak
deletion is asynchronous and retried by the worker. A 503 response leaves the
account unchanged. Deletion jobs retain the provider subject and issuer until
the job succeeds for auditability and retries.
Local disposable-account acceptance confirmed that Keycloak rejected a refresh
token issued before the worker deleted the identity.
