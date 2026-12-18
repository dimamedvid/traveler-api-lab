#!/usr/bin/env bash
# Запускається один раз при ініціалізації порожнього вузла (docker-entrypoint-initdb.d).
# Створює БД цього вузла (SHARD_DBS, наприклад "db_0 db_1 db_2 db_3"),
# у кожній застосовує схему з /docker-entrypoint-migrations
# і пише pg_hba.conf, щоб до всіх цих БД можна було під'єднатись одним користувачем.
set -euo pipefail

: "${SHARD_DBS:?SHARD_DBS is not set}"
: "${DB_ALLOWED_SUBNET:?DB_ALLOWED_SUBNET is not set}"

for db in $SHARD_DBS; do
  echo "Creating database $db"
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -c "CREATE DATABASE \"$db\" OWNER \"$POSTGRES_USER\";"

  find /docker-entrypoint-migrations -maxdepth 1 -type f -name "*.sql" | sort | while read -r f; do
    echo "Applying SQL: $f -> $db"
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$db" -f "$f"
  done
done

# користувач для postgres_exporter (моніторинг): тільки читання статистики (pg_monitor)
if [ -n "${MONITOR_PASSWORD:-}" ]; then
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
    -v pass="$MONITOR_PASSWORD" <<'SQL'
CREATE ROLE monitor LOGIN PASSWORD :'pass' IN ROLE pg_monitor;
SQL
fi

# тільки БД шардів і тільки з мережі docker compose
dbs=$(echo "$SHARD_DBS" | tr ' ' ',')
{
  echo "# TYPE  DATABASE  USER  ADDRESS  METHOD"
  echo "local   all       all            trust"
  echo "host    all       all   127.0.0.1/32  scram-sha-256"
  echo "host    all       all   ::1/128       scram-sha-256"
  echo "host    ${dbs}  ${POSTGRES_USER}  ${DB_ALLOWED_SUBNET}  scram-sha-256"
  echo "host    postgres  monitor  ${DB_ALLOWED_SUBNET}  scram-sha-256"
} > "${PGDATA}/pg_hba.conf"

echo "pg_hba.conf replaced"
