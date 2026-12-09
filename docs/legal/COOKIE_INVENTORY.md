# Cookie and browser storage inventory

Status: **IN_PROGRESS**. Lifetimes below come from checked-in code, not a live
cross-browser inventory. Keycloak-managed cookies need separate live capture.

| Identifier | Purpose | Set by | Code lifetime | Access |
| --- | --- | --- | --- | --- |
| `dp_oidc_tx_*` | OIDC state, PKCE verifier, nonce and return path during sign-in | Dashboard | 600 seconds | HttpOnly, callback path, SameSite Lax |
| `dp_access` | Dashboard API access session | Dashboard | 300 seconds | HttpOnly, SameSite Lax |
| `dp_refresh` | Session refresh | Dashboard | 1800 seconds | HttpOnly, SameSite Lax |
| `dp_auth_notification_*` | One-time signed sign-in notification | Dashboard | 60 seconds | HttpOnly, consume path, SameSite Lax |
| `core-theme` | Dark, light or system choice shared with auth pages | Dashboard/Keycloak theme | 31,536,000 seconds | Browser-readable, SameSite Lax |
| `core-auth-motion` | Auth data-network motion choice | Dashboard/Keycloak theme | 31,536,000 seconds | Browser-readable, SameSite Lax |
| `core-auth-theme` | Auth theme fallback preference | Keycloak theme localStorage | No code expiry | Browser-readable |
| `core-auth-motion` | Auth motion fallback preference | Keycloak theme localStorage | No code expiry | Browser-readable |
| `data-platform.sidebar-collapsed` | Dashboard sidebar preference | Dashboard localStorage | No code expiry | Browser-readable |

All dashboard cookies above set `Secure` in production. The checked-in Keycloak
realm also configures remember-me and session lifetimes, but this does not
enumerate its actual browser cookies. The dashboard demo stores isolated demo
state in localStorage; it is not a production customer-data store.

No advertising or analytics cookie integration was found in the inspected
application code. A production network and dependency audit is still required
before making a public tracking claim. No consent banner has been added.
