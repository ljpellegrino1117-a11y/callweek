FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json .npmrc ./

FROM base AS build
RUN npm ci --include=dev --ignore-scripts --no-audit
COPY index.html tsconfig.json ./
COPY client/ ./client/
COPY public/ ./public/
COPY shared/ ./shared/
RUN npm run build

FROM base
ENV NODE_ENV=production
RUN npm ci --omit=dev --ignore-scripts --no-audit
COPY --from=build /app/dist/ ./dist/
COPY server/ ./server/
COPY shared/ ./shared/
CMD ["node", "server/main.ts"]
