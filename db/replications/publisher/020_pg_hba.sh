#!/usr/bin/env bash
set -euo pipefail
# Дозволити репліці підключатися до master під користувачем для реплікації по паролю
echo "host all ${REPL_USER} 0.0.0.0/0 md5" >> "${PGDATA}/pg_hba.conf"
