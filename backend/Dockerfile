# ---------------------------------------------------------------------------
#  Vylaura API - production image.
#
#  WHY A DOCKERFILE RATHER THAN RAILWAY'S AUTODETECTION: this service must not
#  be rebuilt differently by a platform heuristic six months from now. The
#  Node version, the dependency set and the entrypoint are pinned here, so the
#  image that runs in production is the image that was tested, and moving off
#  Railway later is a change of host rather than a change of build.
#
#  THIS SERVICE IS NOT SERVERLESS-COMPATIBLE. It runs pg-boss in-process, which
#  holds long-lived Postgres connections, takes advisory locks and owns eight
#  cron schedules. It needs a container that stays running between requests.
#  Run ONE instance: the scheduler starts in every process and multi-instance
#  has never been tested.
# ---------------------------------------------------------------------------

# ---- build -----------------------------------------------------------------
# devDependencies (typescript) are needed to compile and are then thrown away
# with this stage.
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime ---------------------------------------------------------------
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Production dependencies only. `npm ci --omit=dev` rather than pruning the
# build stage, so nothing from the toolchain can be reachable at runtime.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

# Never run as root. The node image ships an unprivileged `node` user.
USER node

# Informational only - Railway injects PORT and the app reads it. Do not
# hardcode a port anywhere; the platform picks it.
EXPOSE 4000

# `node dist/server.js` directly, not `npm start`: npm would sit between the
# platform and the process and swallow SIGTERM. server.ts installs its own
# SIGTERM handler to finish in-flight requests before exiting, and that only
# works if the signal actually reaches it.
CMD ["node", "dist/server.js"]
