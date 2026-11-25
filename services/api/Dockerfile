# Build context is the repository root (see infra/docker-compose.yml).
FROM node:22-alpine AS build
WORKDIR /repo
RUN npm install -g pnpm@12.18.0
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/protocol/package.json packages/protocol/
COPY services/api/package.json services/api/
RUN pnpm install --frozen-lockfile --filter @absolute-cinema/api...
COPY packages/protocol packages/protocol
COPY services/api services/api
RUN pnpm --filter @absolute-cinema/api build \
 && pnpm --filter @absolute-cinema/api deploy --prod /out

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/package.json ./
COPY --from=build /out/node_modules node_modules
COPY --from=build /out/dist dist
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]
