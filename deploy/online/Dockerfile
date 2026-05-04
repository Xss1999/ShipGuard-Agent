FROM node:24-bookworm-slim

WORKDIR /app

ENV DATABASE_URL=postgresql://shipguard_app:CHANGE_ME_DB_PASSWORD@shipguard_postgres:5432/shipguard_agent?schema=public
ENV NEXT_TELEMETRY_DISABLED=1

RUN corepack enable && corepack prepare pnpm@10.33.2 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm prisma:generate && pnpm build

EXPOSE 3001

CMD ["pnpm", "--filter", "@shipguard/api", "start"]

