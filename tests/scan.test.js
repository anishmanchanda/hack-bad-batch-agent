"use strict";

const assert = require("node:assert/strict");
const { parsePack } = require("../scan.js");
const cases = [
  ["Batch No: A321 | Expiry Date: 30/11/2027 | Manufacturer: Cedar Drugs",
    { batch: "A321", expiry: "2027-11", maker: "Cedar Drugs" }],
  ["Mfg Lic No. K103 B.No=AB3, Mfd=Jan-2026 Exp: 11/2027",
    { batch: "AB3", mfg: "2026-01", expiry: "2027-11" }],
  ["Manufacturer: ACME; Lot #X-101; Product: Erythromycin; EXP 271100",
    { batch: "X-101", maker: "ACME", name: "Erythromycin", expiry: "2027-11" }],
  ["Brand Name = Example Brand\nB. No. AB 100\nExpiry Date: NOV-2027",
    { name: "Example Brand", batch: "AB 100", expiry: "2027-11" }],
  ["Exp—2028-05\tMFD 01/03/2026\tBATCH NUMBER 82716",
    { batch: "82716", expiry: "2028-05", mfg: "2026-03" }],
  ["MFG.LIC. NO AB105", null],
  ["Product: पैरासिटामोल | Lot: G24", { name: "पैरासिटामोल", batch: "G24" }],
  ["(01)89012345678901(10)ABC123(17)271130", { batch: "ABC123", expiry: "2027-11" }],
  ["(01)89012345678901(10)LOT A12(17)271130", { batch: "LOT A12", expiry: "2027-11" }],
  ["Product: Coldrif | Batch No: LOT-5 | Exp: 2027-04",
    { name: "Coldrif", batch: "LOT-5", expiry: "2027-04" }],
  ["(11)260101(17)271100(01)89012345678901(10)AB-123",
    { batch: "AB-123", mfg: "2026-01", expiry: "2027-11" }],
  ["018901234567890110ABC123\x1d17271100", { batch: "ABC123", expiry: "2027-11" }],
  ["]d20189012345678901112601011727113010AB121", { batch: "AB121", mfg: "2026-01", expiry: "2027-11" }],
  ["10LOT5\x1d17270228\x1d21SERIAL5", { batch: "LOT5", expiry: "2027-02" }],
  ["Expiry: 31/02/2027", null],
  ["(01)89012345678901", null],
  ["just some junk", null],
  ["https://example.org/Batch/123?Exp=11", null],
  ["example.org/Lot/123", null],
  ["", null],
];

for (const [text, expected] of cases) {
  assert.deepEqual(parsePack(text), expected && { batch: "", name: "", maker: "", expiry: "", mfg: "", ...expected }, text);
}
console.log(`Scan tests passed (${cases.length} texts)`);
