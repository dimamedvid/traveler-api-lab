# Traveler API: образ для запуску Node.js додатку
# Збірка у два етапи: deps ставить залежності, runtime запускає додаток.

# ---------- Етап 1: встановлення залежностей ----------
FROM node:24-alpine AS deps
WORKDIR /app

# Спочатку копіюємо тільки package*.json, щоб Docker кешував шар з node_modules
COPY package.json package-lock.json ./
# Тільки production залежності (без nodemon)
RUN npm ci --omit=dev && npm cache clean --force

# ---------- Етап 2: робочий образ ----------
FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=4567

# Беремо готові node_modules з першого етапу
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
# mapping.json: адреси 16 БД шардів
COPY --chown=node:node config ./config
# CLI для SQL скриптів на всіх 16 БД
COPY --chown=node:node tools ./tools

# Запускаємо не від root, а від вбудованого користувача node (uid 1000)
USER node

EXPOSE 4567

# Перевірка, що API відповідає і має зв'язок з БД
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://localhost:${PORT}/health" || exit 1

CMD ["node", "src/server.js"]

# ---------- Етап для розробки (docker-compose.dev.yml) ----------
# Тут є dev залежності (nodemon), а код підключається з диска через volume
FROM node:24-alpine AS dev
WORKDIR /app
ENV NODE_ENV=development \
    PORT=4567
COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force
USER node
EXPOSE 4567
CMD ["npx", "nodemon", "--legacy-watch", "src/server.js"]
