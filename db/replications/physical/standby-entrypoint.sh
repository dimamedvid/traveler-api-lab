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

  mkdir -p "$PGDATA"
  chown postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"

  echo "Running pg_basebackup for $REPLICA_NAME..."
  # -C -S створює на master слот реплікації з ім'ям репліки,
  # тому master не видалить WAL, поки репліка його не отримала
  gosu postgres pg_basebackup -h postgres -p 5432 -U "$REPL_USER" \
    -D "$PGDATA" -X stream -C -S "$REPLICA_NAME" -R \
    -d "application_name=$REPLICA_NAME"
  echo "Base backup is done"
fi

unset PGPASSWORD
exec docker-entrypoint.sh "$@"
