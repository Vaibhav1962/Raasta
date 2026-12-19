# syntax=docker/dockerfile:1
# Isolated, repeatable environment for Praapya: Node 24, dependencies installed from the lockfiles.

FROM node:24-slim AS base
WORKDIR /app
# Dependencies first, so this layer is reused until a lockfile changes.
COPY package.json package-lock.json ./
COPY web/package.json web/package-lock.json ./web/
RUN npm ci && npm ci --prefix web && npm ci --prefix infra
COPY . .

# The app with live reload. Source is bind-mounted by docker-compose.yml.
FROM base AS dev
ENV CHOKIDAR_USEPOLLING=true
EXPOSE 5173
CMD ["npm", "run", "dev", "--prefix", "web", "--", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

# The rules-engine, checker and app tests.
FROM base AS test
CMD ["npm", "test"]
