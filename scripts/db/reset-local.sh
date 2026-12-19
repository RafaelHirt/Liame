#!/usr/bin/env bash
# Recria um banco de TESTE LOCAL num Postgres puro (sem Docker): dublê do Supabase + migrações + seed.
# Uso: DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/db/reset-local.sh
# Com Docker disponível, prefira `npx supabase start` / `npx supabase db reset`.
#
# Proteções: só aceita servidor local (localhost, 127.0.0.1, ::1 ou socket) e banco cujo nome
# comece com "liame_test". Nunca imprime a URL (que pode conter senha).
set -euo pipefail

# Variáveis do libpq podem redirecionar a conexão para outro servidor mesmo com URL local
# (ex.: PGHOSTADDR substitui o endereço de rede do host). Neutraliza todas as que mudam o destino.
unset PGHOST PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR PGDATABASE PGOPTIONS \
  PGTARGETSESSIONATTRS PGLOADBALANCEHOSTS

BASE_URL="${DATABASE_URL:?defina DATABASE_URL apontando para um Postgres LOCAL}"
DB_NAME="${LIAME_TEST_DB:-liame_test}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ ! "$DB_NAME" =~ ^liame_test[a-z0-9_]*$ ]]; then
  echo "Recusado: o banco de teste precisa se chamar liame_test[...] (recebido: ${DB_NAME})." >&2
  exit 1
fi

# Extrai o host com o parser de URL do Node (lida com usuário, senha, porta e IPv6).
HOST="$(node -e 'try { const u = new URL(process.argv[1]); process.stdout.write(u.hostname || ""); } catch { process.exit(2); }' "$BASE_URL")" || {
  echo "Recusado: DATABASE_URL não é uma URL válida." >&2
  exit 1
}
case "$HOST" in
  localhost | 127.0.0.1 | "[::1]" | ::1 | "") ;;
  *)
    echo "Recusado: este script só recria bancos em servidor local (host recebido: ${HOST})." >&2
    exit 1
    ;;
esac

# Descarta a query string (host=, hostaddr=, service= e afins redirecionariam a conexão).
URL_SEM_BANCO="${BASE_URL%%\?*}"
URL_SEM_BANCO="${URL_SEM_BANCO%/*}"
ADMIN_URL="${URL_SEM_BANCO}/postgres"
TEST_URL="${URL_SEM_BANCO}/${DB_NAME}"

psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "drop database if exists ${DB_NAME} with (force);" -c "create database ${DB_NAME};"
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/scripts/db/auth-stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/seed.sql"
echo "Banco local ${DB_NAME} recriado em ${HOST:-socket}."
