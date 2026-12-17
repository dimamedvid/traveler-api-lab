#!/usr/bin/env bash
# Вмикає синхронну реплікацію на master.
# Через ALTER SYSTEM, а не через "-c" у command: під час ініціалізації бази
# репліки ще немає, і кожен COMMIT чекав би її вічно. ALTER SYSTEM пише в
# postgresql.auto.conf, і налаштування починає діяти вже після init, коли
# entrypoint перезапускає сервер.
set -euo pipefail

: "${SYNC_STANDBY_NAMES:=FIRST 1 (replica1)}"
# on: репліка записала WAL на диск; remote_apply: репліка вже застосувала зміни,
# тобто SELECT на репліці одразу бачить новий запис
: "${SYNC_COMMIT:=on}"

psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v names="$SYNC_STANDBY_NAMES" -v mode="$SYNC_COMMIT" <<'EOF'
ALTER SYSTEM SET synchronous_standby_names = :'names';
ALTER SYSTEM SET synchronous_commit = :'mode';
EOF
echo "synchronous replication enabled: $SYNC_STANDBY_NAMES, synchronous_commit=$SYNC_COMMIT"
