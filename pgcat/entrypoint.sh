#!/usr/bin/env bash
# Створює /tmp/pgcat.toml з шаблону, підставляючи змінні оточення, і запускає pgcat
set -euo pipefail

for v in DB_NAME DB_USER DB_PASSWORD PGCAT_ADMIN_USER PGCAT_ADMIN_PASSWORD; do
  if [ -z "${!v:-}" ]; then
    echo "$v is not set" >&2
    exit 1
  fi
done

cfg=/tmp/pgcat.toml
cp /pgcat.toml.template "$cfg"
for v in DB_NAME DB_USER DB_PASSWORD PGCAT_ADMIN_USER PGCAT_ADMIN_PASSWORD; do
  # | як роздільник, бо в паролі може бути /
  sed -i "s|\${$v}|${!v}|g" "$cfg"
done
chmod 600 "$cfg"

exec pgcat "$cfg"
