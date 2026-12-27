# Authentication Responsive Design

All Core sign-in and account recovery interfaces use one centered, unframed
content column on desktop, tablet and mobile. The Next.js entry and recovery
screens and the Keycloak provider's shared layout use identical 440px maximum
content widths, adaptive vertical spacing, a subtle theme-aware page background,
and a full-width primary action. There is no enclosing card, side illustration,
or motion control. Individual inputs retain a visible border, focus ring, error
state and native form semantics.

- Desktop and tablet: the form is centered horizontally, with the Core wordmark
  and independent theme control in the header and the legal footer below.
- Mobile: safe-area padding, natural vertical scrolling, 48px primary actions,
  and 16px provider form inputs. Long messages wrap; long forms grow the page
  rather than clipping content. The same one-column composition is retained.
- OTP digits, recovery code lists and QR codes retain the compact presentation
  needed for their individual controls; ordinary fields and provider sign-in
  alternatives are vertically stacked. No changes to credentials, identity
  provider actions, OIDC session handling, MFA or account recovery policy.

The responsive layout tests assert a centered, bounded and borderless content
column, absence of the decorative panel or motion control and no horizontal
overflow. Existing provider-flow tests still require isolated local Keycloak
and supporting services. Historical split-screen screenshots predate this
revision and are not evidence for the new design.
