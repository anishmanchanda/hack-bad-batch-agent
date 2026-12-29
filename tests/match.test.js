"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { clean, look, words, buildIndex, check, changes, rowKey, danger, unpack } = require("../match.js");
const actual = { p: "Paracetamol tablets", g: "Feverdown", b: "AB-O123", m: "Cedar Remedies Ltd.", ex: "2027-05" };
const fake = { ...actual, b: "ABCDE7", k: "fake" };
const short = { ...actual, b: "A 29" };
const list = { rows: [actual, fake, short] };
const index = buildIndex(list);
const saved = { batch: "ab o123", name: "paracetamol", expiry: "2027-06" };
const state = strip => check(strip, index).state;

assert.equal(clean(" abc-12 / हिंदी "), "ABC12");
assert.equal(look("OILSBZ"), "011582");
assert.deepEqual(words("Tablet PHARMA Industries Dist. Cedar Remedies"), ["cedar"]);
assert.equal(state(saved), "FAILED");
assert.deepEqual(check(saved, index).rows, [actual]);
assert.equal(state({ ...saved, batch: "ABCDE7" }), "FAKE");
assert.equal(state({ ...saved, batch: "AB0123" }), "LOOK");
assert.equal(state({ ...saved, batch: "AB0123", name: "Cetirizine" }), "NOT_LISTED");
assert.equal(state({ ...saved, name: "Cetirizine" }), "LOOK");
assert.equal(check({ ...saved, name: "Cetirizine", maker: "Oriel Limited, Hyderabad" },
  buildIndex([{ ...actual, m: "Cedar Limited, Hyderabad" }])).state, "LOOK");
assert.equal(state({ ...saved, expiry: "2027-07" }), "LOOK");
assert.equal(state({ ...saved, expiry: "" }), "FAILED");
assert.equal(state({ ...saved, name: "Paracetmol" }), "FAILED");
assert.equal(state({ ...saved, name: "Paracetamool" }), "FAILED");
assert.equal(state({ ...saved, name: "Feverdawn" }), "FAILED");
assert.equal(state({ ...saved, name: "", maker: "Cedar" }), "FAILED");
assert.equal(state({ batch: "A29", maker: "Cedar" }), "LOOK");
assert.equal(state({ batch: "A29", name: "Feverdown", maker: "Cedar" }), "FAILED");
assert.equal(state({ ...saved, batch: "Q1" }), "NOT_LISTED");
assert.equal(state({ batch: "ABC" }), "INCOMPLETE");
assert.equal(state({ name: "Paracetamol" }), "INCOMPLETE");
assert.equal(state({ batch: "हिंदी", name: "दवा" }), "INCOMPLETE");
assert.equal(state({ batch: "AB-O123", name: "पैरासिटामोल" }), "LOOK");
assert.equal(state({}), "INCOMPLETE");
assert.equal(state({ ...saved, name: "Cetirizine", decisions: { [rowKey(actual)]: "yes" } }), "FAILED");
assert.equal(state({ ...saved, decisions: { [rowKey(actual)]: "no" } }), "NOT_LISTED");

const otherProduct = {
  p: "Rabeprazole Sodium Tablets IP", g: "PAN 40", b: "P-12345",
  m: "Mfd by M/s Cedar Lifesciences Pvt Ltd Baddi Solan Distt.",
};
const otherIndex = buildIndex([otherProduct]);
const otherState = (name, maker, batch = "P-12345") => check({ batch, name, maker }, otherIndex).state;
assert.equal(otherState("PAN 40"), "FAILED");
assert.equal(otherState("Panorama 40"), "LOOK");
assert.equal(otherState("Pantoprazole Sodium Tablets IP", "Mfg by Maple Lifesciences Baddi Solan Distt."), "LOOK");
assert.equal(otherState("Cetirizine Hydrochloride", "Manufactured by Cedar Laboratories"), "LOOK");
assert.equal(otherState("sodium", "", "P-I2345"), "NOT_LISTED");
assert.equal(otherState("", "Manufactured by Cedar Remedies, Solan"), "FAILED");
assert.equal(otherState("", "Maple Plot Cedar", "P-I2345"), "NOT_LISTED");
for (const cut of [",", "7", "Plot", "Kh", "Khasra", "Survey", "Village", "Vill", "At", "Unit", "Mkt", "Marketed", "\n"]) {
  assert.equal(otherState("", `M/s Maple ${cut} Cedar`), "LOOK", cut);
}
const salts = buildIndex([{ p: "Cetirizine Hydrochloride Tablets", b: "12345", m: "Cedar" }]);
assert.equal(check({ name: "Ambroxol Hydrochloride Syrup", batch: "12345" }, salts).state, "LOOK");
assert.equal(check({ name: "Hydrochloride", batch: "I2345" }, salts).state, "NOT_LISTED");
const minerals = buildIndex([{ p: "Magnesium Sulphate Injection", b: "201", m: "Cedar" }]);
assert.equal(check({ name: "Magnesium sulfate", batch: "201" }, minerals).state, "FAILED");
assert.equal(check({ name: "Ferrous Sulphate", batch: "201", maker: "Maple" }, minerals).state, "LOOK");
const combination = buildIndex([{ p: "Rabeprazole and Domperidone Capsules", b: "12345" }]);
assert.equal(check({ name: "Rabeprazol Domperdon", batch: "12345" }, combination).state, "LOOK");
assert.equal(check({ name: "Rabeprazol Domperidon", batch: "12345" }, combination).state, "FAILED");
const generic = buildIndex([{ p: "Tablets IP", b: "12345", m: "Labs India Ltd Baddi" }]);
assert.equal(check({ name: "Capsules BP", batch: "12345", maker: "Remedies Baddi Ltd" }, generic).state, "LOOK");

const snapshot = unpack(JSON.parse(fs.readFileSync(path.join(__dirname, "../data/list.json"), "utf8")));
const coldrif = snapshot.rows.find(row => row.s === "cdsco" && row.b === "SR-13" && /Coldrif/.test(row.p));
assert.ok(coldrif);
assert.deepEqual([coldrif.mf, coldrif.l, coldrif.w], ["2025-05", "2025-10", "Adulterated"]);
assert.equal(check({ name: "Coldrif Syrup", batch: "SR-13", maker: "Sresan" }, buildIndex(snapshot)).state, "FAILED");
assert.equal(danger(coldrif), true);
assert.equal(danger(fake), true);
for (const reason of [
  "Adulterated", "Declared spurious", "Diethylene Glycol", "Ethylene Glycol", "DEG exceeds the limit",
  "Test for Sterility", "Bacterial endotoxins", "Pyrogen", "Microbial count", "Heavy metals", "Mercury",
  "Does not conform for Identification and Content of Pantoprazole (0 CONTENT)",
  "IDENTIFICATION TEST: No peak observed. ASSAY OF CEFPODOXIME: NIL.",
  "Identification failed and there was no drug content.",
  "Identification failed and the content of the active ingredient was 0.0%.",
  "Negative identity test for Diethylene Glycol (DEG) & Ethylene Glycol (EG). Sterility failed.",
  "Sterillity", "Test of Total fungal count", "The sample is infested with fungus growth", "Total Yeast and Mould Count",
]) assert.equal(danger({ w: reason }), true, reason);
for (const reason of [
  "", "Dissolution and Disintegration", "Assay lower than the stated content", "200 DEGREE MARK",
  "Identification and Assay", "Identification and content", "Identification and assay found 0.15%.",
  "Sample gives negative identity test for Diethylene Glycol (DEG) & Ethylene Glycol (EG).",
  "Does not conform in respect of Content of Piperazine Citrate & gives negative identity for Diethylene Glycol (DEG) & Ethylene Glycol LEG",
  "Content of Fungal Diastase and Pepsin", "Foreign matter",
]) assert.equal(danger({ w: reason }), false, reason);

const legacy = { rows: [actual] };
assert.equal(unpack(legacy), legacy);
const packed = {
  cols: ["p", "g", "b", "m", "mf", "ex", "w", "by", "l", "s", "k"],
  makers: ["Cedar"], reasons: ["Dissolution"],
  rows: [["Medicine", "", "ABC", 0, "", "", 0, "", "", "cdsco", "nsq"]],
};
assert.deepEqual(unpack(packed).rows[0],
  { p: "Medicine", g: "", b: "ABC", m: "Cedar", mf: "", ex: "", w: "Dissolution", by: "", l: "", s: "cdsco", k: "nsq" });
assert.throws(() => unpack({ ...packed, makers: [] }), /Invalid batch list value/);
assert.throws(() => unpack({ rows: packed.rows }), /Invalid batch list row/);

assert.deepEqual(changes([saved], [], list).map(({ strip, state, rows }) => ({ strip, state, rows })),
  [{ strip: saved, state: "FAILED", rows: [actual] }]);
assert.deepEqual(changes([saved], list, list), []);
assert.deepEqual(changes([saved], list, []), []);
assert.equal(changes([saved], [{ ...actual, b: "AB0123" }], list)[0].state, "FAILED");
console.log("Match tests passed");
