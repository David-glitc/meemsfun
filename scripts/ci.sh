#!/usr/bin/env bash
# Local CI. This repo runs every gate on the machine that changes it; there is no
# hosted CI. Run it before every push and every deploy: `bun run ci`.
set -euo pipefail

cd "$(dirname "$0")/.."
root="$(pwd)"

bun install --frozen-lockfile
bun run check
bun run test
bun run build

jar="${TLA_JAR:-$root/.cache/tla2tools.jar}"

if ! command -v java >/dev/null 2>&1; then
  echo "ci: java not found, skipping TLA+ (Bun checks, tests and build passed)" >&2
  exit 0
fi

if [ ! -f "$jar" ]; then
  echo "ci: fetching TLC to $jar" >&2
  mkdir -p "$(dirname "$jar")"
  curl -fsSL -o "$jar" \
    https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar
fi

for cfg in MEEMS.cfg MEEMS-live.cfg MEEMS-hook.cfg MEEMS-hook-live.cfg; do
  echo "ci: TLC $cfg" >&2
  (
    cd docs/formal
    java -XX:+UseParallelGC -cp "$jar" tlc2.TLC \
      -deadlock -workers auto -config "$cfg" MEEMS.tla
  )
done
