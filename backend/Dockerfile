# CloudOps Manager API (NestJS + Prisma)
# Built by docker-compose.yml from the repo root: docker compose up -d --build

# ---- 1. Build: install everything, generate the Prisma client, compile TypeScript ----
FROM node:24-alpine AS build
# Prisma's query engine needs OpenSSL on Alpine.
RUN apk add --no-cache openssl
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
# npm may skip the postinstall script: generate the client explicitly.
RUN npx prisma generate

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# node_modules is kept whole (no "npm prune --omit=dev"): the container runs
# "prisma migrate deploy" when it starts, and the Prisma CLI is a devDependency.

# ---- 2. Run: compiled code, dependencies and migrations (no sources) ----
FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist

# Do not run as root inside the container.
USER node
EXPOSE 3001

# Apply the migrations that are not in the database yet, then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
