# The online dashboard. The CLI does not run in here.
FROM node:22-slim AS build
WORKDIR /repo
ENV CI=true
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
# Only the evdnt package with what it needs to run.
RUN pnpm --filter evdnt deploy --prod --legacy /app

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 10000
CMD ["node", "dist/server.js"]
