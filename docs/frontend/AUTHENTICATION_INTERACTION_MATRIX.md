# Authentication Interaction Matrix

| Surface | Control | Handler | Result |
|---|---|---|---|
| Dashboard entry | Sign in | `/api/auth/login` | Starts Keycloak OIDC authorization with PKCE |
| Dashboard entry | Create workspace account | `/api/auth/register` | Starts Keycloak registration |
| Keycloak login | Password visibility | Keycloak native PatternFly control | Toggles provider-controlled password field |
| Keycloak login | Forgot password | Realm reset-password URL | Starts provider recovery |
| Keycloak login | Remember me for 30 days | Keycloak `rememberMe` field and realm session policy | Persists the provider-managed remember-me session |
| Keycloak login | Google/GitHub provider | Provider URL from Keycloak | Starts the configured identity-provider broker flow |
| Keycloak registration | Continue | `url.registrationAction` | Creates identity through Keycloak |
| Keycloak registration | Google/GitHub provider | Provider URL from Keycloak | Registers or signs in through the configured broker flow |
| Keycloak recovery | Send recovery link | `url.loginAction` | Generic confirmation; Keycloak rate-limits eligible accounts and sends an expiring action token |
| Keycloak recovery | Invalid or expired link | Keycloak error template | Explains recovery failure and offers a new request |
| Keycloak recovery | Set password | Keycloak password policy | Validates and updates the password, consumes the token, revokes sessions, and records the event |
| Dashboard callback | Callback | `/api/auth/callback` | Validates state and exchanges authorization code |
| Dashboard logout | Logout | `/api/auth/logout` | Clears local cookies and starts Keycloak logout |
| Dashboard workspace | Create | `/api/v1/workspaces` | Creates a real workspace |
| Authentication header | Theme | Next/theme or Keycloak cookie | Persists synchronized theme |
| Architecture | Motion | Local SVG state | Pauses/resumes decorative motion |
| Footer | Privacy/Terms | Dashboard routes | Opens real local content pages |
