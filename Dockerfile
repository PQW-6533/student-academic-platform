FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY server.js ./
COPY lib ./lib
COPY docs ./docs
ARG BUILD_COMMIT
ARG BUILD_BRANCH
COPY scripts/stamp-build.mjs ./scripts/
RUN --mount=type=bind,target=/source node scripts/stamp-build.mjs
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
# A restrictive checkout umask can leave root-owned source unreadable to node.
# Keep code read-only for the service user and give it a private writable volume.
RUN chmod -R a=rX,u+w /app && mkdir -p /app/data && chown node:node /app/data && chmod 700 /app/data
VOLUME /app/data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
