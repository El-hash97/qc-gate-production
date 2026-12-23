# Web QC Gate sebagai container di samping CASPER (service qcgate di docker-compose.yaml casper-react-node).
# Dibuka lewat http://<casper>/qcgate. Vercel tidak memakai file ini. Panduan: docs/casper-source.md
FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 PUPPETEER_SKIP_DOWNLOAD=1 QCGATE_BASE_PATH=/qcgate
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# build diulang sekali: font Inter diunduh dari Google saat build dan kadang gagal
RUN npm run build || npm run build
# SWC hanya dipakai saat build (~280 MB)
RUN npm prune --omit=dev --no-audit --no-fund && find .next/cache node_modules/@next/swc-* -delete

FROM node:24-alpine
# chromium + font: tombol Download PDF
RUN apk add --no-cache tzdata chromium font-noto
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3100 QCGATE_BASE_PATH=/qcgate PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3100/qcgate/dashboard >/dev/null || exit 1
CMD ["sh", "scripts/start-container.sh"]
