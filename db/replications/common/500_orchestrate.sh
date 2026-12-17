#!/usr/bin/env bash
# Запускається один раз при ініціалізації порожньої бази (docker-entrypoint-initdb.d).
# Спочатку схема з /docker-entrypoint-migrations, потім налаштування реплікації
# з /docker-entrypoint-replications (publisher або subscriber, залежно від сервісу).
# /docker-entrypoint-extra необов'язковий, туди override файли додають свої скрипти.
set -euo pipefail

run_dir() {
  local dir="$1"
  [ -d "$dir" ] || return 0
  # спочатку *.sql за алфавітом, потім *.sh
  find "$dir" -maxdepth 1 -type f -name "*.sql" | sort | while read -r f; do
    echo "Applying SQL: $f"
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$f"
  done
  find "$dir" -maxdepth 1 -type f -name "*.sh" | sort | while read -r f; do
    echo "Running SH: $f"
    bash "$f"
  done
}

run_dir "/docker-entrypoint-migrations"
run_dir "/docker-entrypoint-replications"
run_dir "/docker-entrypoint-extra"
