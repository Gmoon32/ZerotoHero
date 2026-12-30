FROM node:22-bookworm-slim
WORKDIR /workspace
RUN corepack enable
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts
CMD ["pnpm", "typecheck"]
