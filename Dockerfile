FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY docs ./docs
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
# accounts, Schoology keys and sessions live here: mount a volume
VOLUME /app/data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
