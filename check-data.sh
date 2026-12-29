#!/bin/sh
cd -P "$(dirname "$0")" || exit 1
status=0
python3 -B tests/test_collect.py || status=1
node --preserve-symlinks --preserve-symlinks-main - <<'NODE' || status=1
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { unpack } = require("./match.js");

const file = JSON.parse(fs.readFileSync("data/list.json", "utf8"));
assert.ok(Array.isArray(file.cols), "Expected the packed list format");
const { rows, sources } = unpack(file);
assert.ok(rows.length >= 5000, `Expected at least 5,000 rows, got ${rows.length}`);
for (const id of ["cdsco", "spurious", "maharashtra"]) {
  const source = sources?.find(source => source.id === id);
  assert.ok(source?.read && Number.isFinite(Date.parse(source.read)), `Missing read date for ${id}`);
}
assert.ok(sources.every(source => source.read && Number.isFinite(Date.parse(source.read))),
  "Every source needs a read date");
console.log(`List checks passed (${rows.length} rows, ${sources.length} sources)`);
NODE
exit "$status"
