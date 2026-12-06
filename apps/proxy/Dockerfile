# Yume proxy. Build from the repository root:
#   docker build -f apps/proxy/Dockerfile .
FROM node:24-slim

WORKDIR /app
ENV NODE_ENV=production

# Install only what the proxy needs (workspace manifests first for layer caching).
COPY package.json package-lock.json ./
COPY packages/protocol/package.json packages/protocol/
COPY apps/proxy/package.json apps/proxy/
COPY apps/desktop/package.json apps/desktop/
RUN npm ci --workspace apps/proxy --workspace packages/protocol --include-workspace-root=false --omit=dev --ignore-scripts \
  && npm cache clean --force

COPY packages/protocol/src packages/protocol/src
COPY apps/proxy/src apps/proxy/src

USER node
EXPOSE 8787
# Keys and tokens come from the host's environment settings, never from the image.
CMD ["node", "--import", "tsx", "apps/proxy/src/index.ts"]
