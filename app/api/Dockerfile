# Build context: app/
FROM node:22-alpine AS build
WORKDIR /src
COPY shared ./shared
COPY api/package*.json ./api/
RUN cd api && npm ci
COPY api/src ./api/src
# Shared modules are bundled in, so the runtime image needs no node_modules.
RUN cd api && npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /src/api/dist/server.cjs ./
USER node
EXPOSE 8080
CMD ["node", "server.cjs"]
