#!/usr/bin/env bash
# Builds a disposable local Postgres replica of the Cuego schema from the repository migrations.
# Local only: it never connects to the Supabase project. Requires a local Postgres 15+ (run as root
# or a superuser; set PSQL to override). The seeded admin is a local stub row, not a real account.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=../../supabase
DB=${CUEGO_DB:-cuego}
PSQL=${PSQL:-"runuser -u postgres -- psql"}
run() { $PSQL -v ON_ERROR_STOP=1 -q "$@"; }
run -c "drop database if exists $DB with (force)" -c "create database $DB"
run -c "drop role if exists anon" -c "drop role if exists authenticated" -c "drop role if exists service_role" 2>/dev/null || true
run -d "$DB" -f supabase-stub.sql
for f in "$ROOT"/0*.sql; do run -d "$DB" -f "$f"; done
run -d "$DB" -c "insert into auth.users(id,email,email_confirmed_at) values('00000000-0000-0000-0000-0000000000a1','freddie@mullens.com',now())"
for f in "$ROOT"/migrations/*.sql; do run -d "$DB" -f "$f"; done
echo "Replica $DB ready"
