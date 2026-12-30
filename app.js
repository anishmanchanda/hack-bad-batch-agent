import { createDesk, listText, loadList, packFieldLimit, prepareStrip, sources as urls } from "./desk.js";
import { connectPage } from "./site-actions.js";

const $ = id => document.getElementById(id);
const { clean, danger, monthNumber, rank, rowKey, parsePack } = BadBatch;
const store = BadBatchStore;
const tabUpdates = typeof BroadcastChannel === "function" ? new BroadcastChannel("bad-batch-agent-strips") : null;
const shelfSize = 1_000_000;
const interval = 12 * 60 * 60 * 1000;
const batchSamples = [
  ["Coldrif", "SR-13"],
  ["Telmisartan", "GLB26001"],
  ["Paracetamol", "AB12345"],
];
const batchVerdicts = {
  failed: ["FAILED", "batchCheckFailed"],
  reported_fake: ["FAKE", "FAKE_short"],
  look_again: ["LOOK", "LOOK_short"],
  not_on_lists: ["NOT_LISTED", "batchCheckNotListed"],
};
const demoPacks = [
  { batch: "SR-13", product: /^coldrif\b/i, listed: "2025-10", emergency: true },
  { batch: "T2506178", product: /^amlodipine\b/i, listed: "2026-11" },
  { batch: "GT25648A", product: /^pantoprazole\b/i, listed: "2026-11" },
];
const tests = [
  [/\bdissolution\b/i, "dissolution"],
  [/\bassay\b|\bcontent\b(?!\s+uniformity)/i, "assay"],
  [/\bsterility\b/i, "sterility"],
  [/\bdescription\b/i, "description"],
  [/\bdisintegration\b/i, "disintegration"],
  [/\buniformity\s+of\s+weight\b|\bweight\s+uniformity\b/i, "weight"],
  [/\bparticulate\s+matter\b/i, "particulate"],
  [/\bph\b/i, "ph"],
  [/\brelated\s+substances?\b/i, "related"],
  [/\bheavy\s+metals?\b/i, "metals"],
];
let lang = "en";
let languageChosen = false;
let list, desk = createDesk();
let strips = [];
const unsaved = new Map();
let selectedID = history.state?.strip || "";
let selectedDemo;
let listNote = "reading";
let listError = false;
let storageError = false;
let newAlerts = false;
let scanNote = "";
let formNote = "";
let alertPermission = "";
let registeredPeriod = false;
let shelfRows;
let shelfError = "";
let shelfRun = 0;
let registration;
let registrationWork;
let refreshWork;
let lastListCheck;
let cameraSession;
let scanRun = 0;
let detectorWork;
let verifiedMonth = -Infinity;
let resultKey;
let lastBatchCheck;
let batchSaveError = false;

function t(key, values = {}) {
  return BadBatchText[lang][key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function button(key, action, className) {
  const element = node("button", t(key), className);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

function note(id, key, values) {
  const element = $(id);
  const next = key ? t(key, values) : "";
  element.hidden = !key;
  if (element.textContent !== next) element.textContent = next;
}

function fmtDate(value, month = false) {
  if (!value) return t("unknown");
  const date = new Date(month ? value + "-01T00:00:00Z" : value);
  if (Number.isNaN(date.getTime())) return t("unknown");
  const options = { timeZone: "UTC", year: "numeric", month: "short" };
  if (!month) options.day = "numeric";
  return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", options).format(date);
}

function count(number) {
  return new Intl.NumberFormat(lang === "hi" ? "hi-IN" : "en-IN").format(number);
}

function external(label, url) {
  const link = node("a", label, "external");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function showList(snapshot) {
  if (!snapshot || list && Date.parse(snapshot.made) <= Date.parse(list.made)) return false;
  list = snapshot;
  recordDate(snapshot.made);
  desk = createDesk(list);
  return true;
}

function recordDate(value) {
  const date = new Date(value);
  if (value && Number.isFinite(date.getTime())) {
    verifiedMonth = Math.max(verifiedMonth, date.getUTCFullYear() * 12 + date.getUTCMonth());
  }
}

function useStrips(saved) {
  const next = [...saved.filter(strip => !unsaved.has(strip.id)), ...unsaved.values()];
  const current = new Map(strips.map(strip => [strip.id, JSON.stringify(strip)]));
  if (next.length === strips.length && next.every(strip => current.get(strip.id) === JSON.stringify(strip))) return false;
  strips = next;
  return true;
}

function upsertStrip(strip) {
  strips = [...strips.filter(value => value.id !== strip.id), strip];
}

function copyNote() {
  return list ? (navigator.onLine ? "savedCopy" : "copyDate") : "copyUnavailable";
}

function verdict(strip) {
  const result = desk.matchPack(strip);
  if (!list && result.state === "NOT_LISTED") return { ...result, state: "" };
  return result;
}

function renderNotes() {
  const readDates = (list?.sources || []).map(source => source.read).filter(Boolean).sort();
  const partial = list?.sources.some(source => source.error || !source.read);
  note("list-note", partial ? "partialCopy" : listNote, { date: fmtDate(readDates[0]) });
  note("storage-note", storageError ? "storageError" : "");
  note("alert-note", newAlerts ? "newAlerts" : "");
  note("scan-note", scanNote);
  note("form-note", formNote);
  $("camera").textContent = t(cameraSession ? "closeCamera" : "openCamera");
  renderCapability();
}

function renderMedicines() {
  const medicinesSection = $("medicines-section");
  const addSection = $("add-section");
  const first = strips.length ? medicinesSection : addSection;
  if (first !== first.parentElement.firstElementChild) {
    first.parentElement.prepend(first);
  }
  const focused = document.activeElement?.dataset.strip;
  const entries = strips.map(strip => ({ strip, ...verdict(strip) }));
  entries.sort((a, b) => (rank[b.state] || 0) - (rank[a.state] || 0) || b.strip.saved - a.strip.saved);
  const container = $("medicines");
  container.replaceChildren();
  container.hidden = !entries.length;
  $("empty").hidden = Boolean(entries.length || storageError);
  const readDates = (list?.sources || []).map(source => source.read || "").sort();
  const readLabel = readDates[0] ? t("listsRead", { date: fmtDate(readDates[0]) }) : t("listsUnread");
  let restore;
  for (const { strip, state } of entries) {
    const item = node("li");
    const open = node("button", undefined, "medicine");
    open.type = "button";
    open.dataset.state = state;
    open.dataset.strip = strip.id;
    if (strip.id === focused) restore = open;
    const batch = t("batchLine", { batch: strip.batch });
    const label = strip.who ? `${batch} · ${t("forPerson", { who: strip.who })}` : batch;
    open.append(
      node("strong", strip.name || strip.maker || t("unknown")),
      node("span", label, "small"),
      node("span", t(state ? state + "_short" : "noListResult"), "state"),
      node("span", unsaved.has(strip.id) ? t("notSaved") : readLabel, "small"),
    );
    open.addEventListener("click", () => openResult(strip.id));
    item.append(open);
    container.append(item);
  }
  restore?.focus({ preventScroll: true });
}

function detail(term, value) {
  const line = node("div");
  line.append(node("dt", t(term)), node("dd", value || t("unknown")));
  return line;
}

async function share(strip, row, context) {
  const values = [
    ["name", strip.name || listText(row.p)], ["batch", listText(row.b) || strip.batch],
    ["maker", strip.maker || listText(row.m)], ["expiry", strip.expiry || row.ex],
    ["reason", listText(row.w)], ["listed", row.l],
  ];
  const message = [...values.map(([key, value]) => `${t(key)}: ${value || t("unknown")}`), urls[row.s]]
    .filter(Boolean).join("\n");
  if (navigator.share) {
    try {
      await navigator.share({ text: message });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  const status = node("p", undefined, "small");
  status.setAttribute("role", "status");
  context.querySelector(".share-feedback")?.remove();
  const feedback = node("div", undefined, "share-feedback");
  feedback.append(status);
  context.append(feedback);
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(message);
      status.textContent = t("copied");
      return;
    } catch {
      // A selectable message is also available when clipboard access is blocked.
    }
  }
  const label = node("label", t("shareManual"));
  const box = node("textarea", message);
  box.value = message;
  box.readOnly = true;
  box.rows = 6;
  label.append(box);
  feedback.append(label);
  box.focus();
  box.select();
  if (document.execCommand?.("copy")) {
    feedback.replaceChildren(status);
    status.textContent = t("copied");
  }
}

function warning(strip, { row, state }, advice) {
  const card = node("article", undefined, "result-card");
  card.dataset.state = state;
  card.append(node("h3", t(state), "state"));
  if (advice) card.append(node("p", t(advice)));
  const details = node("dl", undefined, "details");
  details.append(detail("reason", listText(row.w)));
  card.append(details);
  for (const [pattern, explanation] of tests) {
    if (pattern.test(row.w)) card.append(node("p", t(explanation)));
  }
  const listing = node("dl", undefined, "details");
  listing.append(detail("tested", listText(row.by)), detail("listed", fmtDate(row.l, true)));
  card.append(listing);
  if (urls[row.s]) card.append(external(t("official"), urls[row.s]));
  const actions = node("div", undefined, "actions");
  actions.append(button("share", () => share(strip, row, card)));
  card.append(actions);
  return card;
}

async function decide(strip, row, answer) {
  const key = rowKey(row);
  let saved;
  try {
    if (!unsaved.has(strip.id)) saved = await store.decide(strip.id, key, answer);
    if (saved) tabUpdates?.postMessage({ type: "strips" });
    else if (!unsaved.has(strip.id)) return;
  } catch {
    storageError = true;
  }
  if (!saved) {
    const current = unsaved.get(strip.id) || strips.find(value => value.id === strip.id) || strip;
    saved = { ...current, savedBefore: current.savedBefore ?? !unsaved.has(strip.id), decisions: { ...current.decisions, [key]: answer } };
    unsaved.set(saved.id, saved);
  }
  upsertStrip(saved);
  renderNotes();
  renderMedicines();
  if (selectedID === saved.id) openResult(saved.id);
}

function comparison(strip, match) {
  const card = node("article", undefined, "result-card");
  card.dataset.state = "LOOK";
  card.append(node("h3", t("LOOK"), "state"));
  const columns = node("div", undefined, "comparison");
  columns.append(node("h4", t("yourPack")), node("h4", t("officialPack")));
  const { row } = match;
  const compare = (left, right, agrees) => {
    if (!left || !right) return "noComparison";
    if (!agrees) return "differs";
    return left.toLowerCase() === right.toLowerCase() ? "same" : "similar";
  };
  const name = [...new Set([listText(row.p), listText(row.g)].filter(Boolean))].join(" / ");
  const values = [
    ["batch", strip.batch, listText(row.b), match.batch === "exact" ? "same" : "similar"],
    ["name", strip.name, name, compare(strip.name, name, match.name)],
    ["maker", strip.maker, listText(row.m), compare(strip.maker, row.m, match.maker)],
    ["expiry", strip.expiry && fmtDate(strip.expiry, true), row.ex && fmtDate(row.ex, true),
      match.expiry === "missing" ? "noComparison" : match.expiry === "close" ?
        (strip.expiry === row.ex ? "same" : "oneMonthApart") : "differs"],
  ];
  const details = node("dl");
  for (const [key, our, their, agreement] of values) {
    const ours = node("dd");
    ours.append(node("span", t("yourPack") + " · ", "visually-hidden"), node("span", our || t("unknown")));
    const theirs = node("dd");
    theirs.append(node("span", t("officialPack") + " · ", "visually-hidden"), node("span", their || t("unknown")));
    theirs.append(node("small", t(agreement)));
    details.append(node("dt", t(key)), ours, theirs);
  }
  columns.append(details);
  card.append(columns);
  if (urls[row.s]) card.append(external(t("official"), urls[row.s]));
  card.append(node("p", t("compare")));
  const actions = node("div", undefined, "actions");
  actions.append(button("yes", () => decide(strip, row, "yes")), button("no", () => decide(strip, row, "no"), "secondary"));
  card.append(actions);
  return card;
}

function renderResult() {
  const strip = strips.find(value => value.id === selectedID);
  $("result-section").hidden = !strip;
  const container = $("result");
  const expired = strip?.expiry && monthNumber(strip.expiry) < verifiedMonth;
  const key = JSON.stringify([strip, list?.made, lang, expired, unsaved.has(selectedID)]);
  if (key === resultKey) return;
  resultKey = key;
  const hadFocus = container.contains(document.activeElement);
  container.replaceChildren();
  if (!strip) {
    $("result-summary").textContent = "";
    return;
  }
  const { state, why } = verdict(strip);
  container.append(node("p", `${strip.name || strip.maker} · ${t("batchLine", { batch: strip.batch })}`));
  $("result-summary").textContent = t(state || "noListResult");
  if (unsaved.has(strip.id)) container.append(node("p", t("notSaved"), "notice"));
  const cards = node("div", undefined, "result-cards");
  if (state === "FAILED" || state === "FAKE") {
    const urgent = why.find(match => danger(match.row));
    const advice = urgent ? "dangerStep" : "nextStep";
    const first = urgent || why[0];
    cards.append(warning(strip, first, advice));
    for (const match of why) {
      if (match !== first) cards.append(warning(strip, match));
    }
  } else if (state === "LOOK") {
    for (const match of why) cards.append(comparison(strip, match));
  } else {
    const card = node("div", undefined, "result-card");
    card.append(node("h3", t(state || "noListResult")));
    if (state === "NOT_LISTED") {
      const newest = (list?.sources || []).map(source => source.newest).sort().at(-1);
      const details = node("dl", undefined, "details");
      details.append(detail("newest", fmtDate(newest, true)));
      card.append(node("p", t("notListed")), details);
    }
    cards.append(card);
  }
  container.append(cards);
  const actions = node("div", undefined, "actions");
  actions.append(button("removeMedicine", () => removeStrip(strip.id), "secondary"));
  container.append(actions);
  if (monthNumber(strip.expiry) !== null) {
    container.append(node("p", `${t("expiry")} · ${fmtDate(strip.expiry, true)}`, "small"));
  }
  if (expired && monthNumber(strip.expiry) !== null) {
    container.append(node("p", t("expired"), "notice"));
  }
  if (hadFocus) $("result-title").focus({ preventScroll: true });
  return hadFocus;
}

function openResult(id) {
  if (history.state?.strip !== id) history.pushState({ strip: id }, "");
  selectedID = id;
  renderResult();
  $("result-update").textContent = "";
  $("result-title").focus();
}

function announceResultUpdate(previous) {
  const summary = $("result-summary").textContent;
  if (selectedID && summary && previous !== summary) $("result-update").textContent = summary;
}

function readShelf(text) {
  if (text.length > shelfSize) throw new Error("shelfTooLong");
  const rows = [];
  let fields = [];
  let field = "";
  let quoted = false;
  let headerPossible = true;
  let separator = delimiterAt(0);
  function delimiterAt(start) {
    let inQuotes = false;
    for (let i = start; i < text.length; i++) {
      const char = text[i];
      if (char === '"') inQuotes = !inQuotes;
      if (inQuotes) continue;
      if (char === "\t") return "\t";
      if (char === "\n" || char === "\r") break;
    }
    return ",";
  }
  function finishRow() {
    fields.push(field);
    fields = fields.map(value => value.trim().replace(/[\r\n]+/g, " "));
    if (fields.some(Boolean)) {
      const [name, batch = "", ...maker] = fields;
      const header = headerPossible && /^(?:name|medicine(?: name)?|product(?: name)?|दवा का नाम)$/i.test(name) &&
        /^(?:batch(?:\s*(?:no\.?|number))?|बैच(?: नंबर)?)$/i.test(batch);
      if (!header) {
        const strip = { name, batch, maker: maker.join(separator === "," ? ", " : " ") };
        if (Object.values(strip).some(value => value.length > packFieldLimit)) throw new Error("shelfTooLong");
        rows.push(strip);
      }
      headerPossible = false;
    }
    fields = [];
    field = "";
  }
  for (let i = 0; i < text.length && rows.length <= 500; i++) {
    const char = text[i];
    if (char === '"' && quoted) {
      if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && !field.trim()) {
      quoted = true;
    } else if (!quoted && char === separator) {
      fields.push(field.trim());
      field = "";
    } else if (!quoted && (char === "\r" || char === "\n")) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      finishRow();
      separator = delimiterAt(i + 1);
    } else {
      field += char;
    }
  }
  if (rows.length <= 500) {
    if (quoted) throw new Error("shelfBadQuotes");
    finishRow();
  }
  return rows;
}

function renderShelf() {
  const container = $("shelf-result");
  const live = $("shelf-status");
  const announce = message => {
    if (live.textContent !== message) live.textContent = message;
  };
  container.replaceChildren();
  if (shelfError || shelfRows && !shelfRows.length) {
    const message = t(shelfError || "shelfEmpty");
    container.append(node("p", message));
    announce(message);
    return;
  }
  if (!shelfRows) return;
  if (!list) {
    container.append(node("p", t("copyUnavailable")));
    announce(t("copyUnavailable"));
    return;
  }
  let rest = 0;
  const results = node("ul", undefined, "shelf-list");
  for (const strip of shelfRows.slice(0, 500)) {
    const { state } = desk.matchPack(strip);
    if (state === "NOT_LISTED") {
      rest++;
      continue;
    }
    const item = node("li");
    item.dataset.state = state;
    const description = [strip.name, strip.batch, strip.maker].filter(Boolean).join(" · ");
    item.append(node("p", description), node("p", t(state + "_short"), "state"));
    results.append(item);
  }
  if (results.children.length) container.append(results);
  container.append(node("p", t("shelfRest", { count: count(rest) })));
  if (shelfRows.length > 500) container.append(node("p", t("shelfLimit"), "small"));
  announce([
    t("shelfSummary", { count: count(results.children.length) }),
    t("shelfRest", { count: count(rest) }),
    shelfRows.length > 500 ? t("shelfLimit") : "",
  ].filter(Boolean).join(" "));
}

function renderDemo() {
  const buttons = $("demo-buttons"), timeline = $("timeline");
  buttons.replaceChildren();
  timeline.replaceChildren();
  const examples = demoPacks.flatMap(pack => {
    const row = list?.rows.find(row => row.s === "cdsco" && row.b === pack.batch &&
      row.l === pack.listed && pack.product.test(row.p) && row.mf && row.ex &&
      monthNumber(row.l) - monthNumber(row.mf) >= (pack.emergency ? 5 : 8));
    return row ? [{ row, emergency: pack.emergency }] : [];
  });
  if (!examples.length) {
    timeline.append(node("p", t("demoUnavailable")));
    return;
  }
  if (!examples.some(({ row }) => rowKey(row) === selectedDemo)) selectedDemo = rowKey(examples[0].row);
  for (const { row, emergency } of examples) {
    const id = rowKey(row);
    const title = emergency ? "Coldrif Syrup" : listText(row.g) || listText(row.p).split(/\s+/, 1)[0];
    const choose = node("button", `${title} · ${listText(row.b)}`, "secondary");
    choose.type = "button";
    choose.setAttribute("aria-pressed", String(id === selectedDemo));
    choose.addEventListener("click", () => {
      selectedDemo = id;
      for (const other of buttons.children) other.setAttribute("aria-pressed", String(other === choose));
      drawTimeline(row, emergency);
    });
    buttons.append(choose);
    if (id === selectedDemo) drawTimeline(row, emergency);
  }
}

function drawTimeline(row, emergency) {
  const buy = monthNumber(row.mf) + 2;
  const buyDate = `${Math.floor(buy / 12)}-${String(buy % 12 + 1).padStart(2, "0")}`;
  const entries = [["made", row.mf], ["buy", buyDate], ["listed", row.l], ["expires", row.ex]];
  const timeline = node("ol", undefined, "timeline-list");
  for (const [event, date] of entries) {
    const item = node("li", t(event) + " · ");
    const when = node("time", fmtDate(date, true));
    when.dateTime = date;
    item.append(when);
    timeline.append(item);
  }
  $("timeline").replaceChildren(
    node("h3", [listText(row.g), listText(row.p)].filter(Boolean).join(" · ")),
    ...(emergency ? [node("p", t("demoEmergency"))] : []),
    timeline,
    node("p", t("demoMonths", { count: count(monthNumber(row.l) - buy) })),
  );
}

function renderAbout() {
  const container = $("sources");
  container.replaceChildren();
  for (const [id, url] of Object.entries(urls)) {
    const source = list?.sources.find(value => value.id === id);
    const item = node("li");
    item.append(external(t(id), url));
    if (source) {
      item.append(node("p", t(source.read ? "sourceDetails" : "sourceUnread", {
        count: count(source.rows), date: fmtDate(source.read),
      }), "small"));
      if (source.error) item.append(node("p", t("sourceError"), "small"));
    }
    container.append(item);
  }
}

function renderBatchCheck() {
  if (!lastBatchCheck) return;
  const answer = desk.checkBatch({ ...lastBatchCheck, language: lang });
  const waiting = !answer.ok && listNote === "reading";
  const result = $("batch-check-result");
  const save = $("batch-check-save");
  save.hidden = waiting;
  save.disabled = !prepareStrip(lastBatchCheck).ok;
  note("batch-check-save-note", batchSaveError ? "storageError" : "");
  if (waiting) {
    result.replaceChildren(node("p", t("reading")));
    return;
  }
  if (!answer.ok) {
    const error = node("p", answer.reason, "notice");
    error.lang = "en";
    result.replaceChildren(error);
    return;
  }
  const card = node("div", undefined, "result-card");
  const verdict = batchVerdicts[answer.verdict];
  if (verdict) {
    const [state, label] = verdict;
    card.dataset.state = state;
    card.append(node("strong", t(label), "state"));
  }
  card.append(node("p", answer.say));
  if (answer.reason) card.append(node("p", answer.reason));
  if (answer.source_url) card.append(external(t("official"), answer.source_url));
  result.replaceChildren(card);
}

function checkBatch() {
  lastBatchCheck = { medicine: $("batch-check-name").value, batch: $("batch-check-number").value };
  batchSaveError = false;
  renderBatchCheck();
}

function render() {
  renderBatchCheck();
  renderNotes();
  renderMedicines();
  renderResult();
  renderShelf();
  renderDemo();
  renderAbout();
}

function translate() {
  document.documentElement.lang = lang;
  document.title = t("title");
  for (const element of document.querySelectorAll("[data-text]")) element.textContent = t(element.dataset.text);
  const [before, after] = BadBatchText[lang].intro.split("{deaths}");
  const source = node("a", t("introDeaths"));
  source.href = "https://ndtv.com/health/news/toxic-cough-syrup-deadly-fallout-heres-how-the-health-crisis-unfolded-9416032";
  $("intro").replaceChildren(before, source, after);
  $("language").lang = lang === "en" ? "hi" : "en";
  if ($("expiry").type !== "month") $("expiry").placeholder = t("monthFormat");
}

function canNotify() {
  return Boolean(navigator.serviceWorker && window.Notification && window.isSecureContext);
}

function renderCapability() {
  const supported = canNotify();
  const permission = supported ? Notification.permission : "";
  const canRegister = Boolean(registration?.periodicSync);
  const description = registeredPeriod ? "canWake" : canRegister && permission !== "denied" ? "mayWake" :
    supported ? "openOnly" : "noNotifications";
  const status = alertPermission || (permission === "granted" ? "notificationsOn" :
    permission === "denied" ? "notificationsOff" : "");
  $("warn").hidden = !supported;
  $("warn").disabled = permission === "denied";
  const text = [t(description), status && t(status)].filter(Boolean).join(" ");
  if ($("capability").textContent !== text) $("capability").textContent = text;
}

async function setupPeriod() {
  if (!registration?.periodicSync) return;
  try {
    await registration.periodicSync.register("lists", { minInterval: interval });
    registeredPeriod = true;
  } catch {
    registeredPeriod = false;
  }
  renderCapability();
}

async function warnOnPhone() {
  try {
    const permission = Notification.permission === "default" ?
      await Notification.requestPermission() : Notification.permission;
    alertPermission = permission === "granted" ? "notificationsOn" :
      permission === "denied" ? "notificationsOff" : "notificationsNeed";
    if (permission === "granted") {
      if (!await registrationWork) alertPermission = "notificationsError";
      else await setupPeriod();
    }
  } catch {
    alertPermission = "notificationsError";
  }
  renderCapability();
}

async function notify() {
  if (!canNotify() || Notification.permission !== "granted") return;
  try {
    const ready = await registrationWork;
    if (ready) await ready.showNotification(t("notification"), { tag: "bad-batch-agent-lists" });
  } catch {
    alertPermission = "notificationsError";
    renderCapability();
  }
}

async function refresh() {
  const refresh = lastListCheck !== undefined;
  const waitingForLists = listNote === "reading";
  lastListCheck = Date.now();
  const loaded = await loadList({ refresh });
  if (!loaded) {
    listError = true;
    listNote = copyNote();
    if (waitingForLists) renderBatchCheck();
    renderNotes();
    return;
  }

  const { snapshot, fromCache, serverDate } = loaded;
  let listChanged, stripsChanged;
  const previous = $("result-summary").textContent;
  try {
    const current = await store.applyList(snapshot);
    listChanged = showList(current.list);
    stripsChanged = useStrips(current.strips);
    const warned = store.alerts(current.changes);
    if (warned) {
      newAlerts = true;
      void notify();
    }
    if (listChanged) tabUpdates?.postMessage({ type: "strips", warned });
  } catch {
    listChanged = showList(snapshot);
    storageError = true;
  }
  listError = fromCache || Date.parse(snapshot.made) < Date.parse(list?.made);
  listNote = listError || !navigator.onLine ? copyNote() : "";
  recordDate(serverDate);
  renderNotes();
  if (listChanged || stripsChanged) renderMedicines();
  if (!renderResult()) announceResultUpdate(previous);
  if (listChanged) {
    renderShelf();
    renderDemo();
    renderAbout();
  }
  if (waitingForLists || listChanged) renderBatchCheck();
}

function checkForUpdates(force = false) {
  if (!refreshWork && (force || lastListCheck === undefined || Date.now() - lastListCheck >= interval)) {
    refreshWork = refresh().finally(() => { refreshWork = null; });
  }
  return refreshWork;
}

function setScan(key) {
  scanNote = key;
  renderNotes();
}

async function getDetector() {
  if (!window.BarcodeDetector) return null;
  if (!detectorWork) {
    detectorWork = (async () => {
      try {
        const desired = ["qr_code", "data_matrix", "code_128"];
        const supported = await BarcodeDetector.getSupportedFormats();
        const formats = desired.filter(format => supported.includes(format));
        return formats.length ? new BarcodeDetector({ formats }) : null;
      } catch {
        return null;
      }
    })();
  }
  return detectorWork;
}

async function readCode(source, canvas, maxSide) {
  const width = source.videoWidth || source.naturalWidth || source.width;
  const height = source.videoHeight || source.naturalHeight || source.height;
  if (!width || !height) return { found: false, pack: null };
  const scale = Math.min(1, maxSide / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const detector = await getDetector();
  let found = false;
  if (detector) {
    try {
      const codes = await detector.detect(canvas);
      found = codes.length > 0;
      for (const code of codes) {
        const pack = parsePack(code.rawValue);
        if (pack) return { found, pack };
      }
    } catch {
      // Some formats or camera frames may fail in the native detector.
    }
  }
  if (typeof jsQR === "function") {
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(data, canvas.width, canvas.height);
    if (code) return { found: true, pack: parsePack(code.data) };
  }
  return { found, pack: null };
}

function fillScan(pack) {
  const previous = clean($("batch").value);
  const different = pack.batch && previous && clean(pack.batch) !== previous;
  for (const field of ["name", "batch", "maker", "expiry"]) {
    if (pack[field] || different) $(field).value = pack[field] || "";
  }
  setScan("scanConfirm");
}

function stopCamera() {
  const session = cameraSession;
  if (!session) return;
  cameraSession = undefined;
  clearTimeout(session.timer);
  for (const track of session.stream?.getTracks() || []) track.stop();
  $("video").srcObject = null;
  $("video").hidden = true;
  renderNotes();
}

async function toggleCamera() {
  ++scanRun;
  if (cameraSession) {
    stopCamera();
    setScan("");
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    setScan("cameraRefused");
    return;
  }
  const session = {};
  cameraSession = session;
  setScan("scanAim");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }, audio: false,
    });
    if (cameraSession !== session) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    session.stream = stream;
    const video = $("video");
    video.srcObject = stream;
    video.hidden = false;
    await video.play();
    if (cameraSession !== session) return;
    const canvas = node("canvas");
    const started = performance.now();
    const tick = async () => {
      if (cameraSession !== session) return;
      try {
        const result = await readCode(video, canvas, 850);
        if (cameraSession !== session) return;
        if (result.found || performance.now() - started > 18000) {
          stopCamera();
          if (result.pack) fillScan(result.pack);
          else setScan(result.found ? "scanNoDetails" : "scanNoCode");
          return;
        }
        session.timer = setTimeout(tick, 300);
      } catch {
        if (cameraSession !== session) return;
        stopCamera();
        setScan("scanNoCode");
      }
    };
    void tick();
  } catch {
    if (cameraSession !== session) return;
    stopCamera();
    setScan("cameraRefused");
  }
}

async function scanPhoto(file) {
  const run = ++scanRun;
  stopCamera();
  setScan("scanWait");
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const { pack, found } = await readCode(picture, node("canvas"), 1600);
    if (run !== scanRun) return;
    if (pack) fillScan(pack);
    else setScan(found ? "scanNoDetails" : "scanNoCode");
  } catch {
    if (run === scanRun) setScan("scanNoCode");
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function saveMedicine(pack, { allowUnsaved = false } = {}) {
  await pageReady;
  const id = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  const strip = { who: "", ...pack, id, saved: Date.now() };
  try {
    await store.save(strip);
    storageError = false;
    tabUpdates?.postMessage({ type: "strips" });
  } catch {
    storageError = true;
    if (!allowUnsaved) {
      renderNotes();
      return { ok: false, reason: t("storageError") };
    }
    unsaved.set(id, strip);
  }
  upsertStrip(strip);
  renderMedicines();
  renderNotes();
  return { ok: true, id };
}

async function removeStrip(id) {
  try {
    // A local-only check can be removed even when the database is unavailable.
    const local = unsaved.get(id);
    if (!local || local.savedBefore) {
      await store.remove(id);
      storageError = false;
      tabUpdates?.postMessage({ type: "strips" });
    }
    unsaved.delete(id);
    strips = strips.filter(strip => strip.id !== id);
    if (selectedID === id) {
      selectedID = "";
      history.replaceState(null, "");
      renderResult();
      $("add").focus();
    }
    renderMedicines();
  } catch {
    storageError = true;
  }
  renderNotes();
}

function reviewSave(strip, signal) {
  if ($("save-strip-review") || signal?.aborted) return Promise.resolve(false);
  const dialog = node("dialog", undefined, "assistant-review");
  dialog.id = "save-strip-review";
  dialog.setAttribute("aria-labelledby", "save-strip-title");
  const title = node("h2", t("reviewSave"));
  title.id = "save-strip-title";
  title.tabIndex = -1;
  title.autofocus = true;
  const fields = node("dl", undefined, "details");
  for (const field of ["name", "batch", "maker", "expiry"]) {
    if (strip[field]) fields.append(detail(field, strip[field]));
  }
  dialog.append(title, node("p", t("reviewDestination")), fields);
  dialog.append(
    button("confirmSave", () => dialog.close("save")),
    button("declineSave", () => dialog.close("decline"), "secondary"),
  );
  return new Promise(resolve => {
    const abort = () => dialog.close("decline");
    dialog.addEventListener("close", () => {
      signal?.removeEventListener("abort", abort);
      dialog.remove();
      resolve(dialog.returnValue === "save");
    }, { once: true });
    signal?.addEventListener("abort", abort, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function reviewAndSaveMedicine(strip, signal) {
  if (await reviewSave(strip, signal) && !signal?.aborted) return saveMedicine(strip);
}

async function saveCheckedBatch() {
  const checked = lastBatchCheck;
  const parsed = prepareStrip(checked);
  if (!parsed.ok) return;
  const result = await reviewAndSaveMedicine(parsed.strip);
  if (result?.ok) openResult(result.id);
  else if (result && lastBatchCheck === checked) {
    batchSaveError = true;
    note("batch-check-save-note", "storageError");
  }
}

async function saveStrip(event) {
  event.preventDefault();
  if ($("save").disabled) return;
  const parsed = prepareStrip({
    medicine: $("name").value, batch: $("batch").value, maker: $("maker").value,
    expiry: $("expiry").value, who: $("who").value,
  }, { pageForm: true });
  if (!parsed.ok) {
    formNote = parsed.note;
    renderNotes();
    $(parsed.field).focus();
    return;
  }
  stopCamera();
  ++scanRun;
  formNote = "saving";
  $("save").disabled = true;
  renderNotes();
  const result = await saveMedicine(parsed.strip, { allowUnsaved: true });
  if (result.ok) {
    formNote = "";
    scanNote = "";
    $("strip-form").reset();
    openResult(result.id);
  } else {
    formNote = "storageError";
  }
  $("save").disabled = false;
  renderNotes();
}

function checkShelf(text) {
  try {
    shelfRows = readShelf(text);
    shelfError = "";
  } catch (error) {
    shelfError = error.message;
  }
}

async function readUpdates(warned = false) {
  try {
    const current = await store.read();
    const previous = $("result-summary").textContent;
    const listChanged = showList(current.list);
    const stripsChanged = useStrips(current.strips);
    newAlerts ||= warned;
    if (listChanged) {
      listNote = copyNote();
      render();
    } else {
      renderNotes();
      if (stripsChanged) {
        renderMedicines();
        renderResult();
      }
    }
    announceResultUpdate(previous);
  } catch {
    storageError = true;
    renderNotes();
  }
}

$("language").addEventListener("click", () => {
  languageChosen = true;
  lang = lang === "en" ? "hi" : "en";
  translate();
  render();
  store.language(lang).catch(() => { storageError = true; renderNotes(); });
});
$("batch-check-form").addEventListener("submit", event => {
  event.preventDefault();
  checkBatch();
});
for (const [medicine, batch] of batchSamples) {
  const sample = node("button", `${medicine} · ${batch}`, "secondary");
  sample.type = "button";
  sample.addEventListener("click", () => {
    $("batch-check-name").value = medicine;
    $("batch-check-number").value = batch;
    checkBatch();
  });
  $("batch-check-samples").append(sample);
}
$("batch-check-save").addEventListener("click", saveCheckedBatch);
$("add").addEventListener("click", () => $("add-title").focus());
$("warn").addEventListener("click", warnOnPhone);
$("camera").addEventListener("click", toggleCamera);
$("photo").addEventListener("change", event => {
  const file = event.target.files[0];
  if (file) void scanPhoto(file);
  event.target.value = "";
});
$("strip-form").addEventListener("submit", saveStrip);
for (const field of ["name", "batch", "maker", "who"]) {
  $(field).addEventListener("paste", event => {
    const text = event.clipboardData?.getData("text");
    if (!/[\r\n]/.test(text || "")) return;
    event.preventDefault();
    if (field === "batch" && /[\r\n]/.test(text.trim())) {
      formNote = "multilineBatch";
      renderNotes();
      return;
    }
    const input = $(field);
    input.setRangeText(text.trim().replace(/[\r\n]+/g, " "), input.selectionStart, input.selectionEnd, "end");
  });
}
$("check-shelf").addEventListener("click", () => {
  ++shelfRun;
  checkShelf($("shelf").value);
  renderShelf();
});
$("csv").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const run = ++shelfRun;
  try {
    if (file.size > shelfSize) shelfError = "shelfTooLong";
    else {
      const text = await file.text();
      if (run !== shelfRun) return;
      checkShelf(text);
    }
  } catch {
    if (run !== shelfRun) return;
    shelfError = "shelfFileError";
  }
  renderShelf();
});

if (navigator.serviceWorker) {
  const wasControlled = Boolean(navigator.serviceWorker.controller);
  registrationWork = navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(async () => {
    registration = await navigator.serviceWorker.ready;
    renderCapability();
    void setupPeriod();
    return registration;
  }).catch(() => {
    if (canNotify()) alertPermission = "notificationsError";
    renderCapability();
    return null;
  });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const draft = ["name", "batch", "maker", "expiry", "who", "shelf", "batch-check-name", "batch-check-number"]
      .some(field => $(field).value);
    if (wasControlled && !draft && !unsaved.size && !shelfRows && !$("save").disabled && !cameraSession && !$("save-strip-review")) {
      location.reload();
      return;
    }
    if (refreshWork) void refreshWork.then(() => checkForUpdates(true));
    else void checkForUpdates(true);
  });
  navigator.serviceWorker.addEventListener("message", event => {
    if (event.data?.type === "lists") return readUpdates(event.data.warned);
  });
}
tabUpdates?.addEventListener("message", event => {
  if (event.data?.type === "strips") return readUpdates(event.data.warned);
});
window.addEventListener("popstate", event => {
  const previous = selectedID;
  selectedID = event.state?.strip || "";
  renderResult();
  if (selectedID) $("result-title").focus();
  else {
    const button = Array.from($("medicines").children, item => item.firstElementChild || item.children[0])
      .find(item => item.dataset.strip === previous);
    (button || $("add-title")).focus();
  }
});
window.addEventListener("pageshow", event => {
  if (event.persisted) void readUpdates().then(checkForUpdates);
});
window.addEventListener("online", () => void checkForUpdates(true));
window.addEventListener("offline", () => {
  listNote = list ? "copyDate" : "copyUnavailable";
  renderNotes();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && cameraSession) {
    stopCamera();
    setScan("");
  } else if (!document.hidden) {
    if (tabUpdates) void checkForUpdates();
    else void readUpdates().then(checkForUpdates);
  }
});
setInterval(() => {
  if (!document.hidden || listError) void checkForUpdates(true);
}, interval);

async function start() {
  translate();
  render();
  try {
    const saved = await store.read();
    useStrips(saved.strips);
    if (!languageChosen && saved.language === "hi") lang = saved.language;
    showList(saved.list);
    if (list) listNote = copyNote();
    translate();
    render();
  } catch {
    storageError = true;
    renderNotes();
  }
  void checkForUpdates();
}

export const page = {
  async readDesk() {
    await pageReady;
    await refreshWork;
    return desk;
  },
  reviewAndSaveMedicine,
};

connectPage(page);
const pageReady = start();
