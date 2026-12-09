# Authentication integration

Keycloak's shared footer links to `/privacy` and `/terms` when the client has a
base URL; they open a new tab so entered form values stay in place. The
dashboard authentication footer and workspace onboarding link to the same
public routes.
The routes do not require a dashboard session or workspace membership. The
checked-in Keycloak client base URL and deployed URL must be reconciled in each
environment so footer links reach the correct dashboard origin. The live local
realm currently points to `localhost:3001`; a browser check passed with the
dashboard serving that origin. A test dashboard on port 3100 needs a matching
realm client setting or it cannot validate the popup destination.

The registration macro is inherited from Keycloak; it has no approved Core
document version to record. Password recovery, verification, MFA and error
templates share the footer, but full live route coverage remains unverified.
Versioned acceptance still requires work.
