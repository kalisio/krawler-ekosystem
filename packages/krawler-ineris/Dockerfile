ARG KRAWLER_TAG=latest
ARG NODE_VERSION=24
ARG DEBIAN_VERSION=bookworm

FROM node:${NODE_VERSION}-${DEBIAN_VERSION} AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.5 --activate

COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/krawler/package.json ./packages/krawler/
COPY packages/krawler-ineris/package.json ./packages/krawler-ineris/

RUN pnpm install --frozen-lockfile --ignore-scripts --filter krawler-ineris --prod

COPY packages/krawler-ineris/jobfile.*.js ./packages/krawler-ineris/
COPY packages/krawler-ineris/src/ ./packages/krawler-ineris/src/

FROM kalisio/krawler:${KRAWLER_TAG}
LABEL maintainer="KALISIO<contact@kalisio.com>"

ENV CRON="0 0 0 * * *"
ENV JOBFILE=jobfile.geodair.measurements.js

COPY --from=builder --chown=node:node /app/node_modules /app/node_modules
COPY --from=builder --chown=node:node /app/packages/krawler-ineris /app/packages/krawler-ineris

USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends gdal-bin rclone \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /app/packages/krawler-ineris/node_modules/@kalisio/krawler \
 && ln -s /krawler/packages/krawler /app/packages/krawler-ineris/node_modules/@kalisio/krawler
USER node

WORKDIR /app/packages/krawler-ineris

HEALTHCHECK CMD node /krawler/packages/krawler/healthcheck.js
CMD exec krawler --cron "$CRON" --run "$JOBFILE"
