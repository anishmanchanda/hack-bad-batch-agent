import { createDesk, listText, loadList, prepareStrip, sources as urls } from "./desk.js";
import { connectPage } from "./site-actions.js";


const $ = id => document.getElementById(id);
const { clean, danger, monthNumber, rank, rowKey, parsePack } = BadBatch;
const store = BadBatchStore;
const interval = 12 * 60 * 60 * 1000;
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
let list, desk = createDesk();
let strips = [];
let selectedID = "";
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
let registration;
let registrationWork;
let refreshWork;
let lastListCheck = 0;
let cameraSession;
let scanRun = 0;
let detectorWork;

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
  if (element.textContent !== next) element.textContent = next;
  element.hidden = !key;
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
  if (snapshot?.made === list?.made) return;
  list = snapshot;
  desk = createDesk(list);
}

function verdict(strip) {
  const result = desk.matchPack(strip);
  if (!list && result.state === "NOT_LISTED") return { ...result, state: "" };
  return result;
}

function renderNotes() {
  note("list-note", listNote, { date: fmtDate(list?.made) });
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
  const entries = strips.map(strip => ({ strip, ...verdict(strip) }));
  entries.sort((a, b) => (rank[b.state] || 0) - (rank[a.state] || 0) || b.strip.saved - a.strip.saved);
  const container = $("medicines");
  container.replaceChildren();
  container.hidden = !entries.length;
  $("empty").hidden = Boolean(entries.length || storageError);
  const readDates = (list?.sources || []).map(source => source.read).filter(Boolean).sort();
  for (const { strip, state } of entries) {
    const item = node("li");
    const open = node("button", undefined, "medicine");
    open.type = "button";
    open.dataset.state = state;
    const batch = t("batchLine", { batch: strip.batch });
    const label = strip.who ? `${batch} · ${t("forPerson", { who: strip.who })}` : batch;
    open.append(
      node("strong", strip.name || strip.maker || t("unknown")),
      node("span", label, "small"),
      node("span", t(state ? state + "_short" : "noListResult"), "state"),
      node("span", readDates.length ? t("listsRead", { date: fmtDate(readDates[0]) }) : t("listsUnread"), "small"),
    );
    open.addEventListener("click", () => openResult(strip.id));
    item.append(open);
    container.append(item);
  }
}

function detail(term, value) {
  const line = node("div");
  line.append(node("dt", t(term)), node("dd", value || t("unknown")));
  return line;
}

async function share(strip, row, context) {
  const values = [
    ["name", strip.name || listText(row.p)], ["batch", strip.batch],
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

function warning(strip, { row, state }) {
  const card = node("article", undefined, "result-card");
  card.dataset.state = state;
  card.append(node("h3", t(state), "state"), node("p", t(danger(row) ? "dangerStep" : "nextStep")));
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
  try {
    const saved = await store.decide(strip.id, rowKey(row), answer);
    if (!saved) return;
    strips = strips.map(value => value.id === saved.id ? saved : value);
    renderMedicines();
    openResult(saved.id);
  } catch {
    storageError = true;
    renderNotes();
  }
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
    const theirs = node("dd", their || t("unknown"));
    theirs.append(node("small", t(agreement)));
    details.append(node("dt", t(key)), node("dd", our || t("unknown")), theirs);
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
  container.replaceChildren();
  if (!strip) return;
  const { state, why } = verdict(strip);
  container.append(node("p", `${strip.name || strip.maker} · ${t("batchLine", { batch: strip.batch })}`));
  const cards = node("div", undefined, "result-cards");
  if (state === "FAILED" || state === "FAKE") {
    for (const match of why) cards.append(warning(strip, match));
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
  const now = new Date();
  const expiry = monthNumber(strip.expiry);
  if (expiry !== null && expiry < now.getFullYear() * 12 + now.getMonth()) {
    container.append(node("p", t("expired"), "notice"));
  }
}

function openResult(id) {
  selectedID = id;
  renderResult();
  $("result-title").focus();
}

function readShelf(text) {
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
    fields.push(field.trim());
    if (fields.some(Boolean)) {
      const [name, batch = "", ...maker] = fields;
      const header = headerPossible && /^(?:name|medicine(?: name)?|product(?: name)?|दवा का नाम)$/i.test(name) &&
        /^(?:batch(?:\s*(?:no\.?|number))?|बैच(?: नंबर)?)$/i.test(batch);
      if (!header) rows.push({ name, batch, maker: maker.join(separator === "," ? ", " : " ") });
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
  if (rows.length <= 500) finishRow();
  return rows;
}

function renderShelf() {
  const container = $("shelf-result");
  container.replaceChildren();
  if (shelfError || shelfRows && !shelfRows.length) {
    container.append(node("p", t(shelfError || "shelfEmpty")));
    return;
  }
  if (!shelfRows) return;
  if (!list) {
    container.append(node("p", t("copyUnavailable")));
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

function render() {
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
  const refresh = lastListCheck > 0;
  lastListCheck = Date.now();
  const loaded = await loadList({ refresh });
  if (!loaded) {
    listError = true;
    listNote = list ? (navigator.onLine ? "savedCopy" : "copyDate") : "copyUnavailable";
    renderNotes();
    return;
  }

  const { snapshot, fromCache } = loaded;
  try {
    const current = await store.applyList(snapshot);
    showList(current.list);
    strips = current.strips;
    if (store.alerts(current.changes)) {
      newAlerts = true;
      void notify();
    }
  } catch {
    showList(snapshot);
    storageError = true;
  }
  listError = fromCache;
  listNote = fromCache || !navigator.onLine ? "copyDate" : "";
  render();
}

function checkForUpdates(force = false) {
  if (!refreshWork && (force || Date.now() - lastListCheck >= interval)) {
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
  for (const field of ["name", "batch", "maker", "expiry"]) {
    if (pack[field]) $(field).value = pack[field];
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

async function saveMedicine(pack) {
  await pageReady;
  try {
    const id = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    const strip = { who: "", ...pack, id, saved: Date.now() };
    await store.save(strip);
    strips.push(strip);
    storageError = false;
    renderMedicines();
    renderNotes();
    return { ok: true, id };
  } catch {
    storageError = true;
    renderNotes();
    return { ok: false, reason: t("storageError") };
  }
}

async function removeStrip(id) {
  try {
    await store.remove(id);
    strips = strips.filter(strip => strip.id !== id);
    if (selectedID === id) {
      selectedID = "";
      renderResult();
      $("add").focus();
    }
    storageError = false;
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

async function saveStrip(event) {
  event.preventDefault();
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
  const result = await saveMedicine(parsed.strip);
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

$("language").addEventListener("click", () => {
  lang = lang === "en" ? "hi" : "en";
  translate();
  render();
  store.language(lang).catch(() => { storageError = true; renderNotes(); });
});
$("add").addEventListener("click", () => $("add-title").focus());
$("warn").addEventListener("click", warnOnPhone);
$("camera").addEventListener("click", toggleCamera);
$("photo").addEventListener("change", event => {
  const file = event.target.files[0];
  if (file) void scanPhoto(file);
  event.target.value = "";
});
$("strip-form").addEventListener("submit", saveStrip);
$("check-shelf").addEventListener("click", () => {
  shelfError = "";
  shelfRows = readShelf($("shelf").value);
  renderShelf();
});
$("csv").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    shelfError = "";
    shelfRows = readShelf(await file.text());
  } catch {
    shelfError = "shelfFileError";
  }
  renderShelf();
});

if (navigator.serviceWorker) {
  registrationWork = navigator.serviceWorker.register("sw.js").then(async () => {
    registration = await navigator.serviceWorker.ready;
    renderCapability();
    void setupPeriod();
    return registration;
  }).catch(() => {
    if (canNotify()) alertPermission = "notificationsError";
    renderCapability();
    return null;
  });
  navigator.serviceWorker.addEventListener("message", async event => {
    if (event.data?.type !== "lists") return;
    try {
      const current = await store.read();
      if (!list || Date.parse(current.list?.made) >= Date.parse(list.made)) showList(current.list);
      strips = current.strips;
      newAlerts ||= event.data.warned;
      render();
    } catch {
      storageError = true;
      renderNotes();
    }
  });
}
window.addEventListener("online", () => void checkForUpdates(true));
window.addEventListener("offline", () => {
  listNote = list ? "copyDate" : "copyUnavailable";
  renderNotes();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && cameraSession) {
    stopCamera();
    setScan("");
  } else if (!document.hidden) void checkForUpdates();
});
setInterval(() => {
  if (!document.hidden || listError) void checkForUpdates(true);
}, interval);

async function start() {
  translate();
  render();
  try {
    const saved = await store.read();
    strips = saved.strips;
    if (saved.language === "hi" || saved.language === "en") lang = saved.language;
    showList(saved.list);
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
  saveMedicine,
  reviewSave,
};

connectPage(page);
const pageReady = start();
