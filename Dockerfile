FROM node:22-bookworm-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/web/package.json packages/web/package.json
COPY packages/domain packages/domain
COPY packages/web packages/web
RUN npm install && npm run build --workspace=@calendar/web

FROM denoland/deno:2.9.7
WORKDIR /app
COPY deno.json deno.lock ./
COPY packages/domain packages/domain
COPY packages/api packages/api
COPY --from=web /app/packages/web/dist packages/web/dist
ENV WEB_ROOT=packages/web/dist
CMD ["deno", "run", "--allow-net", "--allow-env", "--allow-read", "--allow-write", "packages/api/src/server.ts"]
