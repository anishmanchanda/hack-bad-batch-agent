"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildIndex, changes, check, danger, rowKey, unpack } = require("../match.js");
const { rows } = unpack(require("../data/list.json"));
const index = buildIndex(rows);
const state = (batch, name, maker, expiry) => check({ batch, name, maker, expiry }, index).state;

test("shared ingredient cannot confirm another formulation", () => {
  assert.equal(state("18250527", "Telmisartan and Metoprolol"), "LOOK");
  assert.equal(state("18250527", "Telmisartan"), "LOOK");
  assert.equal(state("18250527", "Telmisartan and Amlodipine"), "FAILED");
  assert.equal(state("18250527", "Telma-AM"), "FAILED");
  assert.equal(state("18250527", "Telma-H"), "LOOK");
});

test("conflicting strength or manufacturer requires comparison", () => {
  assert.equal(state("PCTJ26008", "Paracetamol 650 mg", "Vivek"), "LOOK");
  assert.equal(state("SR-13", "Coldrif", "Glenmark"), "LOOK");
  assert.equal(state("SR-13", "Coldrif", "Sresan"), "FAILED");
  assert.equal(state("SR-13", "Coldrif", "Sresan", "2028-04"), "LOOK");
});

test("dosage form conflicts require comparison and equivalent units agree", () => {
  assert.equal(state("SR-13", "Coldrif Tablets", "Sresan"), "LOOK");
  assert.equal(state("GLB 26001", "Telmisartan and Metoprolol Immediate Release"), "LOOK");
  assert.equal(state("PCTJ26008", "Paracetamol 0.5 g", "Vivek"), "FAILED");
});

test("a short batch and a shared partial name cannot confirm a different product", () => {
  assert.equal(state("05", "Dressing Bandage"), "LOOK");
  assert.equal(state("05", "Dressing Pad"), "FAILED");
  assert.equal(state("05", "", "Sri Sandana Magalingam"), "LOOK");
});

test("an exact product with the same batch at two distinct makers needs maker evidence", () => {
  const pair = rows.filter(row => row.b === "406" && /Beaute Blanc Fruit Vinegar/i.test(row.p));
  assert.equal(pair.length, 2);
  const candidates = buildIndex(pair);
  const pack = { name: pair[0].p, batch: "406" };
  assert.equal(check(pack, candidates).state, "LOOK");
  assert.deepEqual(check({ ...pack, maker: "Guangdong Rongsheng" }, candidates).rows, [pair[1]]);
});

test("printed codes survive list annotations and multiple batch codes", () => {
  assert.equal(state("AS-9057", "Atropine"), "FAILED");
  assert.equal(state("IEW1480C", "Eldervit-12"), "FAILED");
  assert.equal(state("IEW-1480B", "Eldervit-12"), "FAILED");
});

test("short brands can appear after other short words or contain digits", () => {
  assert.equal(state("c0I4", "UV ETO"), "LOOK");
  assert.equal(state("E50058", "O2"), "FAILED");
});

test("unknown Hindi transliteration gets a comparison and maker-only checks still work", () => {
  assert.equal(state("SR-13", "कोल्ड्रिफ"), "LOOK");
  assert.equal(state("18250527", "", "Glenmark"), "FAILED");
  const row = { b: "H1234", p: "पैरासिटामोल टैबलेट", m: "भारत" };
  assert.equal(check({ batch: row.b, name: row.p.normalize("NFD") }, buildIndex([row])).state, "FAILED");
});

test("confirming a lookalike on the fake list retains the fake verdict", () => {
  const fake = rows.find(row => row.b === "05251007A" && row.k === "fake");
  assert.equal(check({ batch: "O5251007A", name: "Telma AM", decisions: { [rowKey(fake)]: "yes" } }, index).state, "FAKE");
});

test("published methanol, Salmonella, microbial typo and explicit missing drug reasons route urgently", () => {
  for (const batch of ["HSAL0050", "AVA23I1", "XSR525046", "TPC25015", "PD24089", "CDTP-265"]) {
    const row = rows.find(row => row.b === batch);
    assert.ok(row, batch);
    assert.equal(danger(row), true, row.w);
  }
});

test("a composite reason can pass a glycol test while failing an ordinary assay", () => {
  for (const row of rows.filter(row => /negative identity.*glycol/i.test(row.w))) {
    assert.equal(danger(row), false, row.w);
  }
  assert.equal(danger({ w: "Methanol not detected. Assay failed." }), false);
  assert.equal(danger({ w: "Assay of Phenylephrine Hydrochloride & Caffeine (Anhydrous) (NIL)." }), false);
  assert.equal(danger({ w: "Assay as \"Viability\" (Total viable count)" }), false);
  const measured = rows.find(row => /0\.0071 % w\/v Ethylene glycol/i.test(row.w));
  assert.ok(measured);
  assert.equal(danger(measured), false, measured.w);
  assert.equal(danger({ w: measured.w.replace("0.0071 %", "0.71 %") }), true);
  assert.equal(danger({ w: "Negative test for methanol, Ethylene Glycol exceeds its limit." }), true);
});

test("a newly listed hazard alerts even when the strip already failed a quality test", () => {
  const emergency = rows.find(row => row.b === "SR-13");
  const minor = { ...emergency, w: "Assay below limit" };
  const strip = { name: "Coldrif", batch: "SR-13" };
  assert.equal(changes([strip], [minor], [minor, emergency])[0]?.state, "FAILED");
});
