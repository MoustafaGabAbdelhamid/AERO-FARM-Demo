# The backend and its worker. The same image runs on Railway, on our own server and on a laptop.
FROM node:22-alpine3.22
# pg_dump and pg_restore, for the backup
RUN apk add --no-cache postgresql17-client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY db ./db
ENV NODE_ENV=production FILES_DIR=/data/files BACKUPS_DIR=/data/backups NODE_OPTIONS=--disable-warning=ExperimentalWarning
EXPOSE 8787
CMD ["node", "src/main.ts"]
