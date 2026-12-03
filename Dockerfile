# syntax=docker/dockerfile:1
# Multi-stage Alpine image (repo README অনুযায়ী): build → deps → runner
FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable                      # package.json-এর "packageManager" দেখে pnpm 12 আনে
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# 1) build: সব package install করে TypeScript → dist/*.js
FROM base AS build
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN pnpm build

# 2) শুধু production package (argon2-এর Alpine/musl binary এখানেই আসে)
FROM base AS deps
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts

# 3) runner: শুধু node + dist + prod node_modules + migrations
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# npm, npx, corepack runtime-এ লাগে না → container-এ কেউ ঢুকলেও package install করতে পারবে না
# (base image-এর layer থেকে মোছা, তাই image-এর size কমে না)
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src/db/migrations ./src/db/migrations
COPY package.json ./
# file গুলো root-এর, app চলে "node" user হয়ে → app নিজের code বদলাতে পারে না
USER node
EXPOSE 4000
# PORT env থেকে নেয় — Render-এর মতো host নিজের port দিলেও (যেমন 10000) health check ঠিক থাকে
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/index.js"]
