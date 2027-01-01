FROM node:24-bookworm-slim AS build
WORKDIR /opt/app
COPY package*.json tsconfig*.json index.html vite.config.mjs ./
RUN npm ci --ignore-scripts --no-audit
COPY src ./src
COPY server ./server
COPY shared ./shared
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit

FROM node:24-bookworm-slim
WORKDIR /opt/app
COPY --from=build /opt/app/node_modules ./node_modules
COPY --from=build /opt/app/dist ./dist
COPY package.json ./
RUN mkdir -p /var/lib/ledger && chown node:node /var/lib/ledger
USER node
ENV COMMUNITY_HOST=0.0.0.0 COMMUNITY_DATA_DIR=/var/lib/ledger
EXPOSE 3310
HEALTHCHECK --interval=30s CMD node -e "fetch('http://127.0.0.1:3310/api/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "dist/server/src/main.js"]
