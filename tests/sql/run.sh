#!/usr/bin/env bash
# Runs every migration on a throwaway Postgres, then every tests/sql/*.test.sql. Needs Postgres 15+ binaries (PG_BIN or on PATH).
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN="${PG_BIN:-$(dirname "$(command -v postgres 2>/dev/null || echo /usr/lib/postgresql/16/bin/postgres)")}"
DIR="$(mktemp -d)"; PORT="${PGPORT_TEST:-54329}"
trap '"$BIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; chmod -R u+rwX "$DIR" 2>/dev/null; rm -rf "$DIR"' EXIT
run() { "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$DIR" -p "$PORT" -U postgres "$@"; }
# postgres refuses to run as root, so hand the throwaway cluster to an ordinary user when needed
if [ "$(id -u)" = 0 ]; then
  id -u pgtest >/dev/null 2>&1 || useradd -m pgtest
  chown pgtest "$DIR"; AS=(su pgtest -s /bin/bash -c); chmod 755 "$HOME" 2>/dev/null || true
else AS=(bash -c); fi
"${AS[@]}" "'$BIN/initdb' -D '$DIR/data' -U postgres -A trust >/dev/null && '$BIN/pg_ctl' -D '$DIR/data' -o \"-p $PORT -k '$DIR' -c listen_addresses='' -c wal_level=logical\" -l '$DIR/log' -w start >/dev/null"
run -d postgres -c "create database app" 
run -d app -f tests/sql/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do
  # pg_net and pg_cron are Supabase extras; the stub already provides what the migrations call
  sed -e '/create extension if not exists pg_net/d' -e '/create extension if not exists pg_cron/d' -e '/cron\.\(un\)\?schedule/d' "$f" | run -d app -f - || { echo "FAILED migration: $f"; exit 1; }
  echo "applied $(basename "$f")"
done
for t in tests/sql/*.test.sql; do echo "== $(basename "$t")"; run -d app -o /dev/null -f "$t" || { echo "FAILED test: $t"; exit 1; }; done
# every rpc("...") call in the app must name a real function and real arguments
run -d app -At -c "select proname || '|' || coalesce(proargnames::text, '{}') from pg_proc where pronamespace = 'public'::regnamespace" > "$DIR/fns.txt"
node scripts/check-rpc.mjs "$DIR/fns.txt"
echo "SQL tests passed"
