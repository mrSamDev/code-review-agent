FROM node:22-alpine

WORKDIR /app

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy package files
COPY package.json pnpm-lock.yaml ./

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy source
COPY . .

EXPOSE 3000

# Default: single process (MVP)
# Override with: docker run -e CLUSTER_ENABLED=true -e CLUSTER_WORKERS=0
CMD ["pnpm", "start"]