# Authentication Responsive Design

## All viewports

Dashboard authentication routes use one centered column at every viewport
width. The top header spans the page, with the logo at the left and theme
toggle at the right; the centered form is capped at `400px`. Sign-in, email
verification, and authentication recovery use the same layout.

## Mobile

The single column fills the available viewport height, supports safe-area
padding and natural vertical scrolling, and prevents horizontal overflow.
Keycloak-hosted credential and MFA pages remain outside the dashboard
application, but use the same single-column, centered layout in their theme.
