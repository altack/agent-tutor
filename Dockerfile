# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build && pnpm build:builder

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/dist ./dist
# Migrations travel with the image so `docker compose exec next pnpm db:migrate`
# has something to apply.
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
