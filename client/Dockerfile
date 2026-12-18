FROM node:22-alpine AS builder
WORKDIR /app

ARG VITE_API_URL=
ARG VITE_SOCKET_URL=
ARG VITE_PUBLIC_JOIN_BASE_URL=http://localhost:8080
ARG VITE_GOOGLE_CLOUD_PROJECT_NUMBER=123456789012

ENV VITE_API_URL=$VITE_API_URL
ENV VITE_SOCKET_URL=$VITE_SOCKET_URL
ENV VITE_PUBLIC_JOIN_BASE_URL=$VITE_PUBLIC_JOIN_BASE_URL
ENV VITE_GOOGLE_CLOUD_PROJECT_NUMBER=$VITE_GOOGLE_CLOUD_PROJECT_NUMBER

COPY package.json package-lock.json ./
COPY client/package.json ./client/
COPY server/package.json ./server/
RUN npm ci --workspace=client --include-workspace-root=false

COPY client/ ./client/
RUN npm run build --workspace=client

FROM nginx:1.27-alpine AS runner
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/client/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
