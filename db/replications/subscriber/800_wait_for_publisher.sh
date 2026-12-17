#!/usr/bin/env bash
set -euo pipefail

echo "Waiting for publisher..."
until pg_isready -h postgres -p 5432 -U "$REPL_USER" -d "$POSTGRES_DB"; do
  echo "Publisher is not ready, waiting..."
  sleep 2
done
echo "Publisher is ready"
