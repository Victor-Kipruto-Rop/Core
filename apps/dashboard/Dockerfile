FROM node:22.24.0-alpine3.25 AS dependencies
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.27.0 --activate
WORKDIR /workspace
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile

FROM dependencies AS builder
COPY apps/dashboard apps/dashboard
COPY packages/ui packages/ui
COPY packages/shared packages/shared
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
ARG NEXT_PUBLIC_APP_ENV=development
ARG NEXT_PUBLIC_APP_URL=
ARG NEXT_PUBLIC_DOCS_URL=
ARG NEXT_PUBLIC_STATUS_URL=
ARG NEXT_PUBLIC_KEYCLOAK_ISSUER=http://localhost:8080/realms/data-platform
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
ENV NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_DOCS_URL=$NEXT_PUBLIC_DOCS_URL
ENV NEXT_PUBLIC_STATUS_URL=$NEXT_PUBLIC_STATUS_URL
ENV NEXT_PUBLIC_KEYCLOAK_ISSUER=$NEXT_PUBLIC_KEYCLOAK_ISSUER
RUN pnpm --filter @platform/dashboard build

FROM node:22.24.0-alpine3.25 AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup --system nodejs && adduser --system --ingroup nodejs nextjs
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/dashboard/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/dashboard/.next/static ./apps/dashboard/.next/static
COPY --from=builder --chown=nextjs:nodejs /workspace/apps/dashboard/public ./apps/dashboard/public
USER nextjs
EXPOSE 3000
CMD ["node", "apps/dashboard/server.js"]
