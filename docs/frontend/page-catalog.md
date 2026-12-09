# Frontend page catalog

The dashboard's development server is available at `http://localhost:3001`.
It runs separately from the Compose dashboard at `http://localhost:3000`.
The app has 22 page templates: 9 general routes and 13 workspace routes. The
demo also exposes 32 section URLs.

Replace `{workspaceSlug}`, `{datasetId}`, `{runId}`, and `{pipelineId}` with
values from an authorized workspace. Workspace pages call the live API and
require a valid sign-in session. The public demo is a separate, browser-local
simulation; it does not exercise live API workflows.

## Authentication pages and entrypoints

The sign-in and registration screens are hosted by Keycloak. Start them through
these dashboard URLs so the OIDC state and callback are set up correctly.

| Screen / flow | URL | Notes |
| --- | --- | --- |
| Sign in | [http://localhost:3001/api/auth/login?prompt=login](http://localhost:3001/api/auth/login?prompt=login) | Opens the Keycloak sign-in screen, including Google and GitHub options. |
| Create account | [http://localhost:3001/api/auth/register](http://localhost:3001/api/auth/register) | Redirects to Keycloak registration. |
| Forgot password | Start at [sign in](http://localhost:3001/api/auth/login?prompt=login), then select **Forgot password?** | Keycloak creates a one-time reset URL tied to the current sign-in flow. |
| Authentication error | [http://localhost:3001/auth/error](http://localhost:3001/auth/error) | Dashboard error/recovery screen; supports a `reason` query parameter. |
| Sign out | `POST http://localhost:3001/api/auth/logout` | Use the dashboard's sign-out control; this endpoint is not a browser page. |
| OIDC callback | `GET http://localhost:3001/api/auth/callback` | Provider return endpoint; do not open manually. Keycloak sends temporary authorization code and state parameters. |

## Application pages

| Page | URL | Access / notes |
| --- | --- | --- |
| Workspace entry and sign-in | [http://localhost:3001/](http://localhost:3001/) | Checks the current session, then shows sign-in or workspace selection. |
| Authentication error | [http://localhost:3001/auth/error](http://localhost:3001/auth/error) | Sign-in recovery screen; accepts an optional `reason` query parameter. |
| Interactive demo overview | [http://localhost:3001/demo](http://localhost:3001/demo) | Public, local-only demo data. |
| Help | [http://localhost:3001/help](http://localhost:3001/help) | Public help page. |
| Accept workspace invitation | [http://localhost:3001/invitations/accept?token={invitationToken}](http://localhost:3001/invitations/accept?token={invitationToken}) | Requires a valid invitation token; the token is supplied by the invitation link. |
| Legal information | [http://localhost:3001/legal](http://localhost:3001/legal) | Public legal page. |
| Privacy | [http://localhost:3001/privacy](http://localhost:3001/privacy) | Public privacy page. |
| Terms | [http://localhost:3001/terms](http://localhost:3001/terms) | Public terms page. |
| Create workspace | [http://localhost:3001/workspaces/new](http://localhost:3001/workspaces/new) | The page loads without a session; creation requires an authorized session. |

Unknown routes render the not-found page, for example
[http://localhost:3001/not-a-page](http://localhost:3001/not-a-page).

## Live workspace pages

These pages use real API responses. Sign in first and replace `{workspaceSlug}`
with a workspace you can access. Resource detail routes also require an
existing resource ID from that workspace.

| Page | URL |
| --- | --- |
| Overview | `http://localhost:3001/w/{workspaceSlug}/overview` |
| Audit logs | `http://localhost:3001/w/{workspaceSlug}/audit-logs` |
| Connectors | `http://localhost:3001/w/{workspaceSlug}/connectors` |
| Data sources | `http://localhost:3001/w/{workspaceSlug}/data-sources` |
| Datasets | `http://localhost:3001/w/{workspaceSlug}/datasets` |
| Dataset details | `http://localhost:3001/w/{workspaceSlug}/datasets/{datasetId}` |
| Pipeline runs | `http://localhost:3001/w/{workspaceSlug}/pipeline-runs` |
| Pipeline run details | `http://localhost:3001/w/{workspaceSlug}/pipeline-runs/{runId}` |
| Pipelines | `http://localhost:3001/w/{workspaceSlug}/pipelines` |
| Pipeline details | `http://localhost:3001/w/{workspaceSlug}/pipelines/{pipelineId}` |
| Processing / data quality | `http://localhost:3001/w/{workspaceSlug}/processing` |
| Settings | `http://localhost:3001/w/{workspaceSlug}/settings` |
| Storage | `http://localhost:3001/w/{workspaceSlug}/storage` |

## Demo sections

The demo has 32 section URLs. They use local demonstration state and can be
opened without signing in. The pages for future capabilities are illustrative,
not live implementations.

| Section | URL |
| --- | --- |
| Overview | `http://localhost:3001/demo/overview` |
| Onboarding | `http://localhost:3001/demo/onboarding` |
| Data sources | `http://localhost:3001/demo/data-sources` |
| Connectors | `http://localhost:3001/demo/connectors` |
| Pipelines | `http://localhost:3001/demo/pipelines` |
| Pipeline runs | `http://localhost:3001/demo/pipeline-runs` |
| Schedules | `http://localhost:3001/demo/schedules` |
| Datasets | `http://localhost:3001/demo/datasets` |
| Data catalog | `http://localhost:3001/demo/data-catalog` |
| Data quality | `http://localhost:3001/demo/data-quality` |
| Lineage | `http://localhost:3001/demo/lineage` |
| Storage | `http://localhost:3001/demo/storage` |
| Knowledge bases | `http://localhost:3001/demo/knowledge-bases` |
| Documents | `http://localhost:3001/demo/documents` |
| Embeddings | `http://localhost:3001/demo/embeddings` |
| Vector indexes | `http://localhost:3001/demo/vector-indexes` |
| AI playground | `http://localhost:3001/demo/ai-playground` |
| Conversations | `http://localhost:3001/demo/conversations` |
| AI evaluations | `http://localhost:3001/demo/ai-evaluations` |
| Monitoring | `http://localhost:3001/demo/monitoring` |
| Services | `http://localhost:3001/demo/services` |
| Alerts | `http://localhost:3001/demo/alerts` |
| Logs | `http://localhost:3001/demo/logs` |
| Notifications | `http://localhost:3001/demo/notifications` |
| Audit logs | `http://localhost:3001/demo/audit-logs` |
| Settings | `http://localhost:3001/demo/settings` |
| Members | `http://localhost:3001/demo/members` |
| Roles | `http://localhost:3001/demo/roles` |
| API keys | `http://localhost:3001/demo/api-keys` |
| Credentials | `http://localhost:3001/demo/credentials` |
| Service accounts | `http://localhost:3001/demo/service-accounts` |
| Usage and billing | `http://localhost:3001/demo/usage` |

## Start the development server

From the repository root:

```sh
NEXT_PUBLIC_APP_URL=http://localhost:3001 \
NEXT_PUBLIC_APP_ENV=development \
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000 \
API_BASE_URL=http://localhost:8000 \
NEXT_DIST_DIR=.next-dev \
pnpm --dir apps/dashboard exec next dev --hostname 127.0.0.1 --port 3001
```

The local Keycloak client allows the `localhost:3001` callback. This is a
development server, not an authentication bypass; live workspace routes still
require a valid session and workspace membership. The separate `.next-dev`
build directory avoids sharing the production build cache.
