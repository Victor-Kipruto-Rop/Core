# Login GeoIP database operations

Core's Keycloak login-risk listener reads a City-format MaxMind MMDB from
`/opt/keycloak/geoip/GeoLite2-City.mmdb`. Docker Compose mounts the host
`infrastructure/keycloak/geoip/` directory read-only. The database is excluded
from Git. Provision a current licensed database through the deployment secret
or data-delivery process, then restart Keycloak to load it. Rotate it on the
provider's update schedule and check its age during deployment acceptance.

The [MaxMind GeoLite download process](https://support.maxmind.com/knowledge-base/articles/using-maxmind-license-keys)
requires an authorized account and license key. The repository cannot obtain
that account or license automatically. The small public MaxMind test database
can exercise the lookup path locally, but contains dummy data and must never
be treated as production location coverage.

After installing a real database, test two authorized sign-ins whose source
addresses map to different countries, confirm one security email, repeat the
second sign-in to confirm no duplicate country alert, and review Keycloak
events for delivery failures. Do not log raw browser headers or database
credentials. A missing or unmapped database disables country and travel
signals while source-address, browser-header, and failed-attempt checks remain
active. IP geolocation is approximate, so these signals notify users and do
not block access.
