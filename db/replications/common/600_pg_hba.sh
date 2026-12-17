#!/usr/bin/env bash
# Свій pg_hba.conf замість стандартного з образу.
# У стандартному є рядок "host all all all scram-sha-256", тобто підключитись
# може будь-хто з будь-якої адреси. Тут дозволяємо тільки те, що реально треба,
# і тільки з мережі docker compose (DB_ALLOWED_SUBNET).
set -euo pipefail

: "${DB_ALLOWED_SUBNET:?DB_ALLOWED_SUBNET is not set}"

cat > "${PGDATA}/pg_hba.conf" <<EOF
# TYPE  DATABASE        USER            ADDRESS                 METHOD
# сокет всередині контейнера (entrypoint, healthcheck, docker exec)
local   all             all                                     trust
host    all             all             127.0.0.1/32            scram-sha-256
host    all             all             ::1/128                 scram-sha-256
# API (і pgcat) під користувачем додатку, тільки до своєї бази
host    ${POSTGRES_DB}  ${POSTGRES_USER}  ${DB_ALLOWED_SUBNET}    scram-sha-256
# логічна реплікація: підписка підключається до бази як звичайний клієнт
host    ${POSTGRES_DB}  ${REPL_USER}      ${DB_ALLOWED_SUBNET}    scram-sha-256
# фізична реплікація (pg_basebackup і streaming)
host    replication     ${REPL_USER}      ${DB_ALLOWED_SUBNET}    scram-sha-256
EOF

echo "pg_hba.conf replaced"
