#!/usr/bin/env bash
# Запуск репліки для фізичної (streaming) реплікації.
# Якщо каталог даних порожній, робимо копію master через pg_basebackup.
# Ключ -R створює standby.signal і primary_conninfo, тому сервер стартує як репліка.
# Після цього запускається звичайний entrypoint образу postgres.
set -euo pipefail

: "${REPLICA_NAME:=replica1}"
export PGPASSWORD="$REPL_PASSWORD"

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "Waiting for master..."
  until pg_isready -h postgres -p 5432 -U "$REPL_USER"; do
    sleep 2
  done

  # Слот реплікації з ім'ям репліки: master не видалить WAL, поки репліка його не отримала.
  # Створюємо тільки якщо його ще немає, щоб повторний запуск після помилки не падав.
  psql -h postgres -U "$REPL_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v slot="$REPLICA_NAME" <<'EOF'
SELECT pg_create_physical_replication_slot(:'slot', true)
WHERE NOT EXISTS (SELECT 1 FROM pg_replication_slots WHERE slot_name = :'slot');
EOF

  mkdir -p "$PGDATA"
  chown postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"

  echo "Running pg_basebackup for $REPLICA_NAME..."
  gosu postgres pg_basebackup -h postgres -p 5432 -U "$REPL_USER" \
    -D "$PGDATA" -X stream -S "$REPLICA_NAME" -R \
    -d "application_name=$REPLICA_NAME"
  echo "Base backup is done"
fi

unset PGPASSWORD
exec docker-entrypoint.sh "$@"
