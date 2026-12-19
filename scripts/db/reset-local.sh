#!/usr/bin/env bash
# Recria o banco de teste num Postgres puro (sem Docker): dublê do Supabase + migrações + seed.
# Uso: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/db/reset-local.sh
# Com Docker disponível, prefira `npx supabase start` / `npx supabase db reset`.
set -euo pipefail

BASE_URL="${DATABASE_URL:?defina DATABASE_URL apontando para um Postgres local}"
DB_NAME="${LIAME_TEST_DB:-liame_test}"
ADMIN_URL="${BASE_URL%/*}/postgres"
TEST_URL="${BASE_URL%/*}/${DB_NAME}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "drop database if exists ${DB_NAME} with (force);" -c "create database ${DB_NAME};"
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/scripts/db/auth-stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/seed.sql"
echo "Banco ${DB_NAME} pronto: ${TEST_URL}"
