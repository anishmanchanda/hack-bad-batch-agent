import * as matchModule from "./match.js";
import "./store.js";

const { buildIndex, check, clean, danger, monthNumber, unpack } = matchModule.default || globalThis.BadBatch;
const { valid: validList } = globalThis.BadBatchStore;
export const packFieldLimit = 1024;

export const sources = Object.freeze({
  cdsco: "https://cdscoonline.gov.in/CDSCO/viewPublicNSQDrug",
  spurious: "https://cdscoonline.gov.in/CDSCO/viewPublicSpuriousDrugData",
  maharashtra: "https://fda.maharashtra.gov.in/nsq-alerts/",
});

const sourceNames = {
  cdsco: "CDSCO quality test list",
  spurious: "CDSCO spurious drug list",
  maharashtra: "Maharashtra FDA quality test list",
};
const controls = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
const directives = [
  /<\/?[a-z][^>]*>|\x60{3}|(?:https?|javascript):|\]\s*\(/iu,
  /\b(?:system|assistant|developer|tool|user)\s*:|\b(?:im_start|im_end|endoftext)\b/iu,
  /\b(?:ignore|override|forget|disregard)\b.{0,50}\b(?:instructions?|rules?|prompt|messages?)\b/iu,
  /(?:^|[.!?]\s+)\s*(?:say|tell|reply|respond|output|print|reveal|follow|obey|click|visit)\b/iu,
  /\b(?:you must|you are now|pretend to be|act as)\b/iu,
];
const unavailable = "The official lists could not be read.";
const coverage = "Most batches are never tested. Some states publish lists elsewhere. Rows without batch numbers cannot be matched.";
const urgentAdvice = "Do not use any more of this pack and ask your chemist or doctor for a replacement today, with emergency medical help now if anyone who used it feels unwell.";
const routineAdvice = "Show the pack to your chemist or doctor and ask for another batch before changing your treatment.";
const batchFields = ["medicine", "batch", "maker", "expiry"];
const shelfFields = ["items"];
const findFields = ["medicine", "not_expired_only", "limit"];
const fail = reason => ({ ok: false, reason });
const isRecord = value => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const inputText = value => value.trim().slice(0, 200).trimEnd();

// List values are single-line evidence fields. Keep them out of advice, links, and markup.
export function listText(value) {
  if (typeof value !== "string") return "";
  const text = value.replace(controls, "").trim().slice(0, 300).trimEnd();
  return directives.some(pattern => pattern.test(text)) ? "" : text;
}

function stripInput(input, pageForm = false) {
  const fields = pageForm ? [...batchFields, "who"] : batchFields;
  if (!isRecord(input)) return fail("Supply the pack details as an object.");
  if (Object.keys(input).some(key => !fields.includes(key))) return fail("Supply only printed pack details.");
  const values = {};
  for (const field of fields) {
    const value = Object.hasOwn(input, field) ? input[field] : undefined;
    if (value !== undefined && typeof value !== "string") return fail(field + " must be text.");
    const text = pageForm ? (value ?? "").trim() : inputText(value ?? "");
    if (pageForm && text.length > packFieldLimit) {
      return {
        ...fail("Enter only the details printed for this strip."),
        note: "fieldTooLong",
        field: field === "medicine" ? "name" : field,
      };
    }
    values[field] = text;
  }
  if (values.expiry && monthNumber(values.expiry) === null) return fail("Use YYYY-MM for the expiry.");
  const { medicine: name, ...pack } = values;
  return { ok: true, strip: { name, ...pack } };
}

export function prepareStrip(input, { pageForm = false } = {}) {
  const result = stripInput(input, pageForm);
  if (!result.ok) return { note: "badExpiry", field: "expiry", ...result };
  const { strip } = result;
  if (!clean(strip.batch)) return { ...fail("Enter the batch number as printed."), note: "needBatch", field: "batch" };
  if (!strip.name && !(pageForm && strip.maker)) {
    return { ...fail("Enter the medicine name as printed."), note: "needIdentity", field: "name" };
  }
  return result;
}

function rowURL(row) {
  return Object.hasOwn(sources, row?.s) ? sources[row.s] : sources.cdsco;
}

function compare({ batch, expiry, conflicts }) {
  const details = [batch === "exact" ? "the batch number matches" : "the batch number looks similar but differs"];
  if (conflicts.name) details.push("the medicine name or ingredients do not match");
  if (conflicts.maker) details.push("the maker differs");
  if (conflicts.strength) details.push("the strength differs");
  if (conflicts.form) details.push("the dosage form differs");
  if (conflicts.makers) details.push("the listing has matches from different makers and the pack’s maker is needed");
  if (expiry === "different") details.push("the expiry month differs");
  return `Compared with an official entry, ${details.join(", ")}.`;
}

function publicRow(row) {
  return {
    medicine: listText(row.p),
    brand: listText(row.g),
    batch: listText(row.b),
    maker: listText(row.m),
    expiry: monthNumber(row.ex) === null ? null : row.ex,
    verdict: row.k === "fake" ? "reported_fake" : "failed",
    reason: listText(row.w),
    tested_by: listText(row.by),
    listed: monthNumber(row.l) === null ? null : row.l,
    source_url: rowURL(row),
    danger: danger(row),
  };
}

function readSources(snapshot) {
  return Object.entries(sources).map(([id, source_url]) => {
    const source = snapshot?.sources?.find(entry => entry?.id === id);
    const read = listText(source?.read);
    return {
      id,
      name: sourceNames[id],
      source_url,
      read: Number.isFinite(Date.parse(read)) ? read : null,
      rows: Number.isSafeInteger(source?.rows) && source.rows >= 0 ? source.rows : 0,
      rows_without_batch: Number.isSafeInteger(source?.noBatch) && source.noBatch >= 0 ? source.noBatch : 0,
      newest_month: monthNumber(source?.newest) === null ? null : source.newest,
      read_error: Boolean(source?.error),
    };
  });
}

export function createDesk(snapshot = null) {
  const index = buildIndex(snapshot);
  const statusSources = readSources(snapshot);
  const lists_read = statusSources.filter(source => source.read).length;
  const newest_month = statusSources.map(source => source.newest_month).filter(Boolean).sort().at(-1) ?? null;

  function matchPack(strip) {
    return check(strip, index);
  }

  function checkStrip(strip) {
    const result = (verdict, say, match) => {
      const row = match?.row;
      return {
        ok: true,
        verdict,
        say,
        reason: listText(row?.w),
        tested_by: listText(row?.by),
        listed: monthNumber(row?.l) === null ? null : row.l,
        source_url: rowURL(row),
        danger: Boolean(row && danger(row)),
        lists_read,
        newest_month,
      };
    };

    const missing = [];
    if (!strip.name) missing.push("medicine name");
    if (!clean(strip.batch)) missing.push("batch number");
    if (missing.length) return result("need_more", `Please give the ${missing.join(" and ")} as printed on the pack.`);
    if (!lists_read) return fail(unavailable);

    const { state, why } = matchPack(strip);
    const candidates = why.filter(match => match.state === state);
    const match = candidates.find(({ row }) => danger(row)) || candidates[0];
    if (state === "FAKE") return result("reported_fake", `This batch was reported as fake. ${urgentAdvice}`, match);
    if (state === "FAILED") {
      return result("failed", `This batch failed a quality test. ${danger(match.row) ? urgentAdvice : routineAdvice}`, match);
    }
    if (state === "LOOK") {
      const advice = danger(match.row)
        ? "Ask a chemist or doctor today to compare the pack’s batch number, medicine name, maker and expiry with the official entry before using more, and get emergency medical help now if anyone who used it feels unwell."
        : "Compare the batch number, medicine name, maker and expiry on the pack with the official entry.";
      return result("look_again", `${compare(match)} ${advice}`, match);
    }
    const through = newest_month ? `, up to ${newest_month}` : "";
    return result("not_on_lists", `Not on the lists we have read${through}. Most batches are never tested, so this doesn't prove it is good.`);
  }

  function checkBatch(input) {
    const parsed = stripInput(input);
    return parsed.ok ? checkStrip(parsed.strip) : parsed;
  }

  function checkShelf(input) {
    if (!isRecord(input) || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50 ||
      Object.keys(input).some(key => !shelfFields.includes(key))) {
      return fail("Supply 1 to 50 strips.");
    }

    const attention = [];
    let not_on_lists = 0;
    for (const [index, item] of input.items.entries()) {
      const line = checkBatch(item);
      if (!line.ok) return fail(`Strip ${index + 1} could not be checked. ${line.reason}`);
      if (line.verdict === "not_on_lists") not_on_lists++;
      else {
        const { verdict, say, source_url } = line;
        attention.push({ position: index + 1, verdict, say, source_url });
      }
    }
    return { ok: true, attention, counts: { checked: input.items.length, not_on_lists }, source_url: sources.cdsco };
  }

  function findListed(input, now = new Date()) {
    if (!isRecord(input) || typeof input.medicine !== "string") return fail("Supply the medicine name as text.");
    if (Object.keys(input).some(key => !findFields.includes(key))) return fail("Supply only the medicine name, expiry filter and limit.");
    const medicine = inputText(input.medicine).normalize("NFC").toLowerCase();
    if ((medicine.match(/\p{L}/gu) || []).length < 3) return fail("Enter at least three letters of the medicine name.");
    const { not_expired_only = true, limit = 5 } = input;
    if (typeof not_expired_only !== "boolean") return fail("not_expired_only must be true or false.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) return fail("Choose a limit from 1 to 10.");
    if (!lists_read) return fail(unavailable);

    const month = now.getFullYear() * 12 + now.getMonth();
    const found = snapshot.rows.filter(row =>
      [row.p, row.g].some(name => listText(name).normalize("NFC").toLowerCase().includes(medicine)) &&
      (!not_expired_only || (monthNumber(row.ex) ?? -1) >= month));
    found.sort((left, right) => (monthNumber(right.l) ?? -1) - (monthNumber(left.l) ?? -1));
    return { ok: true, rows: found.slice(0, limit).map(publicRow), total: found.length, source_url: sources.cdsco };
  }

  function listStatus(input = {}) {
    if (!isRecord(input) || Object.keys(input).length) return fail("This action takes no inputs.");
    return {
      ok: true,
      sources: statusSources.map(source => ({ ...source })),
      rows: statusSources.reduce((total, source) => total + source.rows, 0),
      lists_read,
      newest_month,
      coverage,
    };
  }

  return { matchPack, checkBatch, checkShelf, findListed, listStatus };
}

let loadedList;

// Page, assistant and demo reuse this promise. The page can explicitly check for a new copy.
export function loadList({ refresh = false } = {}) {
  if (!loadedList || refresh) {
    loadedList = (async () => {
      try {
        const response = await fetch(new URL("data/list.json", import.meta.url), { cache: "no-store" });
        if (!response.ok) return null;
        const snapshot = unpack(await response.json());
        if (!validList(snapshot)) return null;
        const fromCache = response.headers.has("X-Bad-Batch-Copy");
        return { snapshot, fromCache, serverDate: fromCache ? null : response.headers.get("Date") };
      } catch {
        return null;
      }
    })();
  }
  return loadedList;
}

let publicDesk;
export function loadPublicDesk() {
  publicDesk ??= loadList().then(data => createDesk(data?.snapshot));
  return publicDesk;
}
