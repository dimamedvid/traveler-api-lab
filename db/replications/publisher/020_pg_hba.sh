#!/usr/bin/env bash
set -euo pipefail
# Дозволити репліці підключатися до master під користувачем repuser по паролю
echo "host all repuser 0.0.0.0/0 md5" >> "${PGDATA}/pg_hba.conf"
