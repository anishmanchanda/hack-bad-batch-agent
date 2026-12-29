"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildIndex, check, changes, clean, monthNumber, unpack, words } = require("../match.js");

const root = path.resolve(__dirname, "..");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "bad-batch-marks-"));
let list;
try {
  const output = path.join(temporary, "list.json");
  execFileSync("python3", ["collector/collect.py", "--from", "tests/fixtures", "--out", output], { cwd: root });
  list = unpack(JSON.parse(fs.readFileSync(output, "utf8")));
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}

const seed = 202611;
let randomState = seed;
function random() {
  randomState = (Math.imul(1664525, randomState) + 1013904223) >>> 0;
  return randomState / 4294967296;
}
const pick = entries => entries[Math.floor(random() * entries.length)];
const confirmed = state => state === "FAILED" || state === "FAKE";
const stripFrom = row => ({ name: row.p, batch: row.b, maker: row.m });
const rowExample = row => ({ batch: row.b, name: row.p, maker: row.m, source: row.s, listed: row.l });
const index = buildIndex(list);
const { rows } = list;

function example(samples, value) {
  if (samples.length < 4) samples.push(value);
}

function score(passed, total, target, examples) {
  return { passed, total, percent: Number((100 * passed / total).toFixed(2)), target, examples };
}

const printedMisses = [];
let printedPasses = 0;
for (const row of rows) {
  const result = check(stripFrom(row), index);
  if (confirmed(result.state)) printedPasses++;
  else example(printedMisses, { ...rowExample(row), state: result.state });
}

function mixedCase(text) {
  return [...text].map(character => random() < 0.5 ? character.toUpperCase() : character.toLowerCase()).join("");
}

function messyBatch(batch) {
  const swaps = { O: "0", 0: "O", I: "1", 1: "I" };
  const characters = [...batch.replace(/[ -]/g, "")];
  const candidates = characters.map((char, position) => swaps[char.toUpperCase()] ? position : -1)
    .filter(position => position !== -1);
  if (candidates.length) {
    const position = pick(candidates);
    characters[position] = swaps[characters[position].toUpperCase()];
  }
  const text = mixedCase(characters.join(""));
  if (text.length < 2 || random() < 0.5) return text;
  const position = 1 + Math.floor(random() * (text.length - 1));
  return text.slice(0, position) + pick([" ", "-"]) + text.slice(position);
}

const plainBatch = batch => batch.trim().toUpperCase();
const exactBatches = new Set(rows.map(row => plainBatch(row.b)));
const messyMisses = [];
const exactMisses = [];
let messyConfirmed = 0;
let messyLook = 0;
let exactPasses = 0;
for (let i = 0; i < 1000; i++) {
  const row = pick(rows);
  const typed = { batch: messyBatch(row.b), name: mixedCase(row.p.split(/\s+/).slice(0, 2).join(" ")), maker: "" };
  const { state } = check(typed, index);
  if (confirmed(state)) messyConfirmed++;
  else if (state === "LOOK") messyLook++;
  else example(messyMisses, { printed: rowExample(row), typed, state });
  if (exactBatches.has(plainBatch(typed.batch))) exactPasses++;
  else example(exactMisses, { printed: row.b, typed: typed.batch });
}

const wrongExamples = [];
let wrongAlerts = 0;
const names = rows.map(row => new Set(words(row.p + " " + row.g)));
for (let i = 0; i < 500; i++) {
  const first = Math.floor(random() * rows.length);
  let second;
  do {
    second = Math.floor(random() * rows.length);
  } while (second === first || [...names[second]].some(word => names[first].has(word)));
  const typed = { ...stripFrom(rows[second]), batch: rows[first].b };
  const result = check(typed, index);
  if (confirmed(result.state)) {
    wrongAlerts++;
    example(wrongExamples, { printed: rowExample(rows[first]), typed, state: result.state,
      matched: result.rows.map(rowExample) });
  }
}

// Replay only the dated national quality list, starting with all its older months.
const national = rows.filter(row => row.s === "cdsco" && row.l);
const earliest = new Map();
for (const row of national) {
  const batch = clean(row.b);
  const previous = earliest.get(batch);
  if (!previous || row.l < previous) earliest.set(batch, row.l);
}
const candidates = national.filter(row => row.l >= "2025-01");
const dated = candidates.filter(row => earliest.get(clean(row.b)) === row.l);
const setAsideEarlierBatch = candidates.length - dated.length;
const periods = new Map();
function at(month) {
  if (!periods.has(month)) {
    periods.set(month, national.filter(row => monthNumber(row.l) <= month));
  }
  return periods.get(month);
}

const replayMisses = [];
let replayPasses = 0;
for (let i = 0; i < 200; i++) {
  const position = Math.floor(random() * dated.length);
  const row = dated.splice(position, 1)[0];
  const month = monthNumber(row.l);
  const strip = stripFrom(row);
  const before = at(month - 2);
  const between = at(month - 1);
  const listed = at(month);
  const baseline = check(strip, buildIndex(before)).state;
  const early = changes([strip], before, between)[0]?.state;
  const onTime = changes([strip], between, listed)[0]?.state;
  if (!confirmed(baseline) && !confirmed(early) && confirmed(onTime)) replayPasses++;
  else example(replayMisses, { ...rowExample(row), baseline, early: early || null, onTime: onTime || null });
}

const marks = {
  seed,
  printed: score(printedPasses, rows.length, "100%", printedMisses),
  messy: { ...score(messyConfirmed + messyLook, 1000, "98%", messyMisses), failedOrFake: messyConfirmed, look: messyLook },
  exactText: score(exactPasses, 1000, null, exactMisses),
  wrongProduct: { alerts: wrongAlerts, total: 500, target: 0, examples: wrongExamples },
  replay: { warnedInListingMonth: replayPasses, total: 200, target: 200, setAsideEarlierBatch, examples: replayMisses },
};
const output = JSON.stringify(marks, null, 2) + "\n";
fs.writeFileSync(path.join(__dirname, "marks.json"), output);
process.stdout.write(output);
if (printedPasses !== rows.length || messyConfirmed + messyLook < 980 || wrongAlerts || replayPasses !== 200) {
  process.exitCode = 1;
}
