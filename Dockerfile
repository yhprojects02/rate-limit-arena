# Multi-stage production Dockerfile (linux/amd64, configurable PORT, zero hardcoded secrets)
FROM --platform=linux/amd64 node:20-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json tsconfig.server.json vite.config.ts tailwind.config.js postcss.config.js index.html ./
COPY shared ./shared
COPY server ./server
COPY src ./src
COPY migrations ./migrations

RUN npm run build

FROM --platform=linux/amd64 node:20-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/migrations ./migrations

EXPOSE 4000
CMD ["node", "dist/server/index.js"]
