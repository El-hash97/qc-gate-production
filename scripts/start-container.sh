#!/bin/sh
# Titik masuk container (Dockerfile): siapkan tabel (aman diulang), lalu jalankan web.
set -e
node scripts/setup-supabase.mjs
# Pengganti cron Vercel: arsip + reset shift 07:10 / 19:50 WIB walau tidak ada layar yang terbuka (server yang memutuskan).
while sleep 60; do
  wget -qO- --post-data='' "http://127.0.0.1:$PORT$QCGATE_BASE_PATH/api/auto-reset" >/dev/null 2>&1 || true
done &
exec node_modules/.bin/next start -p "$PORT"
