# CloudOps Manager web app (Next.js, standalone output)
# Built by docker-compose.yml from the repo root: docker compose up -d --build

# ---- 1. Build ----
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# NEXT_PUBLIC_* values are written into the JavaScript sent to the browser
# when the app is BUILT, so the API URL is a build argument, not a runtime
# variable. It must be the address the BROWSER uses to reach the API
# (http://<VM IP>:3001/api/v1 on a VM), not the Docker service name.
ARG NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- 2. Run: the standalone server and the static files only ----
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000
CMD ["node", "server.js"]
