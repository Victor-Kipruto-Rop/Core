# Google and GitHub sign-in

Google and GitHub sign-in are brokered by Keycloak. The dashboard never
receives provider secrets or handles provider tokens. The Core sign-in and
registration templates render the provider buttons only after Keycloak has
been configured with working provider credentials.

## Create OAuth applications

Create a Google OAuth client of type **Web application** and a GitHub **OAuth
App**. Register these callback URLs with the providers:

```text
http://localhost:8080/realms/data-platform/broker/google/endpoint
http://localhost:8080/realms/data-platform/broker/github/endpoint
```

For the local GitHub OAuth App, set **Homepage URL** to
`http://localhost:3001/` and **Authorization callback URL** to the GitHub
broker endpoint above. In the Keycloak dashboard client, the separate OIDC
redirect remains `http://localhost:3001/api/auth/callback`. Google Cloud must
list the Google broker endpoint above under **Authorized redirect URIs**.

For staging and production, replace `http://localhost:8080` with the public
HTTPS Keycloak origin. These are Keycloak broker callbacks, not dashboard
callback URLs.

## Configure Keycloak

Put the OAuth client IDs and secrets in the local, git-ignored `.env` file.
Use the variable names in `.env.example`; do not commit them or send secrets
through chat. The Compose `identity` and `full` profiles run a one-shot
provisioner after Keycloak is healthy. It applies configured social providers
the dashboard client's exact OIDC callback/web/logout origins, and the SMTP
settings from the environment, keeping provider secrets out of the dashboard.
Set `DASHBOARD_PUBLIC_URL` and `NEXT_PUBLIC_APP_URL` to the dashboard's public
HTTPS origin in production. Set `KEYCLOAK_BASE_URL` to the Keycloak origin
reachable by the provisioning script and `KEYCLOAK_REALM` to the target realm.

To apply provider changes manually after Keycloak is available, run:

```sh
python3 infrastructure/keycloak/configure_identity_providers.py \
  --configure-dashboard-client --configure-smtp
```

The script loads `.env` without executing it, authenticates to the Keycloak
Admin API, and creates or updates only providers with both credentials set.
It does not print client secrets. In production, inject SMTP and provider
credentials from a secret manager and use the public Keycloak callback URLs
registered with each provider.

The providers use Keycloak's default first-login broker flow and do not store
provider tokens or automatically trust provider email claims. Realm email
verification remains enabled. Keycloak controls account creation and linking;
test both new and existing accounts before enabling this in a production realm.
The dashboard also maps broker `access_denied`, `temporarily_unavailable`, and
`server_error` callbacks to dedicated cancellation/outage recovery pages without
creating a session.

After configuration, Google and GitHub buttons appear on both the sign-in and
registration pages. Verify the buttons, provider callbacks, email verification,
account linking, logout, and return to the dashboard with dedicated test
accounts. Keep production credentials in a secret manager and run the
provisioning script with those secrets injected into its environment.
