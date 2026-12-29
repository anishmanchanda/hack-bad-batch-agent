#!/bin/sh
cd -P "$(dirname "$0")" || exit 1
status=0
node --preserve-symlinks --preserve-symlinks-main tests/match.test.js || status=1
node --preserve-symlinks --preserve-symlinks-main tests/scan.test.js || status=1
sh check-data.sh || status=1
node --preserve-symlinks --preserve-symlinks-main tests/marks.js || status=1
node --preserve-symlinks --preserve-symlinks-main --test "tests/*.test.mjs" || status=1
node --preserve-symlinks --preserve-symlinks-main tools/build_network.mjs bad_batch.hocon --manifest agent-manifest.json --check || status=1
exit "$status"
