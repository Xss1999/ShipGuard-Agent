ARG SHIPGUARD_NODE_IMAGE=node:24-alpine
FROM ${SHIPGUARD_NODE_IMAGE}

WORKDIR /app

ENV DATABASE_URL=postgresql://shipguard_app:CHANGE_ME_DB_PASSWORD@shipguard_postgres:5432/shipguard_agent?schema=public
ENV NEXT_TELEMETRY_DISABLED=1

RUN if command -v apk >/dev/null 2>&1; then \
      apk add --no-cache openssl libc6-compat git bash patch; \
    elif command -v apt-get >/dev/null 2>&1; then \
      apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates git bash patch && rm -rf /var/lib/apt/lists/*; \
    fi

RUN corepack enable && corepack prepare pnpm@10.33.2 --activate

ARG SHIPGUARD_NPM_REGISTRY=https://registry.npmjs.org/
RUN pnpm config set registry "${SHIPGUARD_NPM_REGISTRY}" && \
    pnpm config set fetch-retries 5 && \
    pnpm config set fetch-timeout 600000 && \
    pnpm config set fetch-retry-maxtimeout 120000

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/agent-runner/package.json apps/agent-runner/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm config set manage-package-manager-versions false && \
    pnpm install --frozen-lockfile --reporter=append-only

RUN npm install -g opencode-ai

COPY . .

RUN pnpm prisma:generate && pnpm build

EXPOSE 3000 3001

CMD ["pnpm", "--filter", "@shipguard/api", "start"]
