# Root Dockerfile configured for Hugging Face Docker Spaces (port 7860, non-root uid=1000)
# Also portable to Google Cloud Run by overriding PORT=8080 at runtime.
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci --workspace=server --include-workspace-root=false

COPY server/tsconfig.json ./server/
COPY server/src ./server/src
COPY server/drizzle ./server/drizzle
RUN npm run build --workspace=server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=7860

COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci --workspace=server --include-workspace-root=false --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/drizzle ./server/drizzle

RUN chown -R node:node /app
USER node

EXPOSE 7860
CMD ["node", "server/dist/index.js"]
