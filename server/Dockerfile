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

COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci --workspace=server --include-workspace-root=false --omit=dev

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/drizzle ./server/drizzle

RUN chown -R node:node /app
USER node

EXPOSE 4000
CMD ["node", "server/dist/index.js"]
