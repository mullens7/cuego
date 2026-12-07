#!/usr/bin/env bash
# Rebuilds the local replica, runs the SQL QA suites and both browser flows. Local only.
set -euo pipefail
cd "$(dirname "$0")"
PSQL=${PSQL:-"runuser -u postgres -- psql"}
[ -d node_modules ] || npm install --silent
pkill -f "node server.js" 2>/dev/null || true
if curl -s -o /dev/null "http://localhost:${PORT:-4173}/"; then echo "Port ${PORT:-4173} is already in use; stop that process first." >&2; exit 1; fi
./build-replica.sh
$PSQL -d "${CUEGO_DB:-cuego}" -v ON_ERROR_STOP=1 -q -f ../order-flow.sql >/dev/null && echo "SQL order checks passed"
$PSQL -d "${CUEGO_DB:-cuego}" -v ON_ERROR_STOP=1 -q -f ../event-flow.sql >/dev/null && echo "SQL event checks passed"
$PSQL -d "${CUEGO_DB:-cuego}" -v ON_ERROR_STOP=1 -q -f ../karaoke-flow.sql >/dev/null && echo "SQL karaoke checks passed"
node server.js > shots-server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
kill -0 $SERVER 2>/dev/null || { cat shots-server.log; exit 1; }
node order-flow.js
node quiz-flow.js
node display-flow.js
node karaoke-flow.js
