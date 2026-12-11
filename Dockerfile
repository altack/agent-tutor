# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable

FROM base AS deps
WORKDIR /app
# patches/: pnpm applies them while installing (pnpm-workspace.yaml).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# Production packages only: what both processes load at run time.
FROM base AS prod-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile

FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The standalone output's node_modules holds only what Next traced from the
# app; the runner takes the full production install instead (below).
RUN pnpm build && pnpm build:builder && rm -rf .next/standalone/node_modules

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
# git, for repository sources (lib/course/repo/git.ts): the app clones, the
# builder reads history from the copy.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/.next/standalone ./
# Every production package, not Next's traced subset: the builder
# (dist/builder.js) keeps its packages external, and loads some the app never
# does, the Claude Agent SDK and its native Claude Code binary among them.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/dist ./dist
# Migrations travel with the image: compose's migrate service applies them
# (`node dist/builder.js migrate`, Drizzle's migrator) before the app starts.
COPY --from=build /app/lib/db/migrations ./lib/db/migrations
# The Anatomy skill, for the builder's figure pass (lib/course/figures.ts). It
# is mounted read-only into the workshop box, so it travels whole: kit,
# references and examples.
COPY --from=build /app/skills ./skills
# The narration renderer, for the builder's narration pass. The image has no
# Python or GPU, so the pass skips itself unless a deployment adds both and
# sets NARRATION_PYTHON (see narration/setup.sh).
COPY --from=build /app/narration ./narration
EXPOSE 3000
CMD ["node", "server.js"]
