#!/usr/bin/env bash
# Вмикає синхронну реплікацію на master.
# Через ALTER SYSTEM, а не через "-c" у command: під час ініціалізації бази
# репліки ще немає, і кожен COMMIT чекав би її вічно. ALTER SYSTEM пише в
# postgresql.auto.conf, і налаштування починає діяти вже після init, коли
# entrypoint перезапускає сервер.
set -euo pipefail

: "${SYNC_STANDBY_NAMES:=FIRST 1 (replica1)}"

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v names="$SYNC_STANDBY_NAMES" <<'EOF'
ALTER SYSTEM SET synchronous_standby_names = :'names';
-- on: master чекає, поки репліка запише WAL на диск
ALTER SYSTEM SET synchronous_commit = 'on';
EOF
echo "synchronous replication enabled: $SYNC_STANDBY_NAMES"
