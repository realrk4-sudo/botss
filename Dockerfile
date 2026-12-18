FROM node:20-bookworm-slim

# git is required: Baileys pulls one dependency (libsignal) from GitHub. tini forwards SIGTERM for clean shutdowns.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

ENV NODE_ENV=production \
    DATA_DIR=/var/data \
    PORT=10000

EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "index.js"]