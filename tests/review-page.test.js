"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");
const match = require("../match.js");
const sources = ["cdsco", "spurious", "maharashtra"].map((id, i) => ({
  id, read: "2026-12-20T00:00:00Z", rows: i === 0 ? 1 : 0,
}));
const row = {
  b: "SR-13", p: "Coldrif Syrup", g: "", m: "Sresan", mf: "", ex: "2027-04",
  w: "Adulterated", by: "Lab", l: "2025-10", s: "cdsco", k: "nsq",
};
const snapshot = { made: "2026-12-20T00:00:00Z", sources, rows: [row] };
const saved = { id: "pack", name: "Coldrif", batch: "SR-13", expiry: "2027-04", saved: 1 };

function page(overrides = {}) {
  const tags = new Map();
  function element(tag) {
    return {
      tag, children: [], dataset: {}, value: "", textContent: "", hidden: false, events: {},
      addEventListener(type, handler) { this.events[type] = handler; },
      replaceChildren(...items) { this.children = items; this.renders = (this.renders || 0) + 1; },
      append(...items) { this.children.push(...items); },
      setAttribute() {}, focus() { document.activeElement = this; }, reset() {},
      contains(node) { return this === node || this.children.some(child => child.contains?.(node)); },
      set innerHTML(value) { assert.fail("Page content must use DOM nodes: " + value); },
    };
  }
  const document = {
    ...element(), documentElement: {}, body: element("body"),
    createElement(tag) {
      const node = element(tag);
      if (tag === "dialog") {
        node.showModal = () => { node.open = true; };
        node.close = value => {
          node.returnValue = value;
          node.open = false;
          node.events.close();
        };
        node.remove = () => {
          this.body.children = this.body.children.filter(child => child !== node);
        };
      }
      return node;
    },
    querySelectorAll: () => [],
    getElementById(id) {
      if (id === "save-strip-review") return document.body.children.find(child => child.id === id) ?? null;
      if (!tags.has(id)) tags.set(id, element());
      return tags.get(id);
    },
  };
  for (const id of ["add-section", "medicines-section"]) {
    document.getElementById(id).parentElement = {
      firstElementChild: document.getElementById("add-section"),
      prepend(first) { this.firstElementChild = first; },
    };
  }
  const window = element();
  const history = {
    state: null, pushes: 0,
    pushState(state) { this.state = state; this.pushes++; },
    replaceState(state) { this.state = state; },
  };
  const context = vm.createContext({
    navigator: { onLine: true }, window, document, history,
    BadBatch: match, Response, Headers, URL, crypto: { randomUUID: () => "pack" },
    setInterval: () => {}, snapshot, saved, row, ...overrides,
  });
  const run = code => vm.runInContext(code, context);
  run(fs.readFileSync("store.js", "utf8"));
  run(fs.readFileSync("say.js", "utf8").replace(/^export /gm, ""));
  const deskSource = fs.readFileSync("desk.js", "utf8")
    .replace(/^import .*;\n/gm, "")
    .replace(/^export /gm, "")
    .replace("matchModule.default || globalThis.BadBatch", "globalThis.BadBatch")
    .replace("import.meta.url", '"https://example.test/app/desk.js"');
  run(`const deskModule = (() => {
    ${deskSource}
    return { createDesk, listText, loadList, packFieldLimit, prepareStrip, sources };
  })();`);
  if (overrides.BadBatchStore) context.BadBatchStore = { language: async () => {}, ...overrides.BadBatchStore };
  run(fs.readFileSync("text.js", "utf8"));
  const appSource = fs.readFileSync("app.js", "utf8")
    .replace(/^import .*;\n/gm, "")
    .replace(/export const page = [\s\S]+$/, "");
  run(`const { createDesk, listText, loadList, packFieldLimit, prepareStrip, sources: urls } = deskModule;
    const pageReady = Promise.resolve();
    ${appSource}`);
  return { run, get: document.getElementById, context, history, window, document };
}

test("the first section has a submit form and a status region", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.match(html, /<main>\s*<section id="batch-check"/);
  const form = html.match(/<form id="batch-check-form"[^>]*>([\s\S]*?)<\/form>/)[1];
  assert.match(form, /<input id="batch-check-name" type="text"/);
  assert.match(form, /<input id="batch-check-number" type="text"/);
  assert.match(form, /<button type="submit"/);
  assert.match(html, /id="batch-check-result" role="status"/);
});

test("each sample fills both fields and checks the shipped list locally", () => {
  const publicSnapshot = match.unpack(JSON.parse(fs.readFileSync("data/list.json", "utf8")));
  const { run, get } = page({ publicSnapshot, fetch: () => assert.fail("Checking must use the loaded list") });
  run("showList(publicSnapshot)");
  const samples = get("batch-check-samples").children;
  const expected = [
    ["Coldrif", "SR-13", "FAILED", "Failed a government test"],
    ["Telmisartan", "GLB26001", "LOOK", "Look again"],
    ["Paracetamol", "AB12345", "NOT_LISTED", "Not on the lists we read"],
  ];
  assert.equal(samples.length, expected.length);
  for (const [i, [medicine, batch, state, label]] of expected.entries()) {
    assert.equal(samples[i].textContent, `${medicine} · ${batch}`);
    samples[i].events.click();
    assert.equal(get("batch-check-name").value, medicine);
    assert.equal(get("batch-check-number").value, batch);
    const [card] = get("batch-check-result").children;
    assert.equal(card.dataset.state, state);
    assert.equal(card.children[0].tag, "strong");
    assert.equal(card.children[0].textContent, label);
    const answer = run('desk.checkBatch({ ...lastBatchCheck, language: "en" })');
    assert.equal(card.children[1].textContent, answer.say);
    if (answer.reason) assert.equal(card.children[2].textContent, answer.reason);
    assert.equal(card.children.at(-1).href, answer.source_url);
  }
});

test("changing language redraws the last check and the linked story", () => {
  const { run, get } = page({ BadBatchStore: {} });
  run("showList(snapshot); translate()");
  const intro = get("intro");
  assert.equal(intro.children[1].textContent, "19 child deaths");
  assert.equal(intro.children[1].href, "https://ndtv.com/health/news/toxic-cough-syrup-deadly-fallout-heres-how-the-health-crisis-unfolded-9416032");
  get("batch-check-samples").children[0].events.click();
  get("batch-check-name").value = "Another medicine";
  get("language").events.click();
  const [card] = get("batch-check-result").children;
  assert.equal(card.children[0].textContent, "सरकारी जाँच में फेल");
  assert.match(card.children[1].textContent, /^यह बैच सरकारी गुणवत्ता जाँच में फेल हुआ है।/u);
  assert.equal(card.children[1].textContent, run('desk.checkBatch({ medicine: "Coldrif", batch: "SR-13", language: "hi" }).say'));
  assert.equal(intro.children[1].textContent, "19 बच्चों की मौत");
  assert.equal(get("batch-check-name").value, "Another medicine");
});

test("the form submit event used by Enter checks typed values and reports missing input", () => {
  const { run, get } = page();
  run("showList(snapshot)");
  const submit = get("batch-check-form").events.submit;
  let prevented = false;
  submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(get("batch-check-result").children[0].children[0].textContent,
    "Please give the medicine name and batch number as printed on the pack.");
  assert.equal(get("batch-check-save").disabled, true);
  get("batch-check-name").value = "Coldrif";
  get("batch-check-number").value = "SR-13";
  submit({ preventDefault() {} });
  assert.equal(get("batch-check-result").children[0].dataset.state, "FAILED");
  assert.equal(get("batch-check-save").disabled, false);
});

test("the Hindi page displays the desk's English error when the list is unavailable", async () => {
  const { run, get } = page({ fetch: async () => new Response("", { status: 404 }) });
  run('lang = "hi"');
  get("batch-check-samples").children[0].events.click();
  await run("refresh()");
  const [error] = get("batch-check-result").children;
  assert.equal(error.textContent, "The official lists could not be read.");
  assert.equal(error.lang, "en");
});

test("keeping a checked strip opens the existing review and saves only on confirmation", async () => {
  const writes = [];
  const { run, get } = page({ BadBatchStore: { save: async strip => writes.push(strip) } });
  run("showList(snapshot)");
  get("batch-check-samples").children[0].events.click();
  get("batch-check-number").value = "UNSUBMITTED";
  const save = get("batch-check-save").events.click;
  const declined = save();
  let dialog = get("save-strip-review");
  assert.equal(dialog.open, true);
  assert.deepEqual(dialog.children[2].children.map(field => field.children[1].textContent), ["Coldrif", "SR-13"]);
  dialog.children.at(-1).events.click();
  await declined;
  assert.deepEqual(writes, []);
  assert.equal(get("save-strip-review"), null);
  const confirmed = save();
  dialog = get("save-strip-review");
  dialog.children.at(-2).events.click();
  await confirmed;
  assert.deepEqual(writes.map(({ name, batch }) => [name, batch]), [["Coldrif", "SR-13"]]);
});

test("the checker renders list evidence as text nodes", () => {
  const { run, get } = page();
  run(`showList(snapshot);
    desk.checkBatch = () => ({
      ok: true, verdict: "reported_fake", say: "This batch was reported as fake.",
      reason: "<img src=x onerror=alert(1)>", source_url: urls.spurious,
    });`);
  get("batch-check-samples").children[0].events.click();
  const [card] = get("batch-check-result").children;
  assert.equal(card.dataset.state, "FAKE");
  assert.equal(card.children[0].textContent, "Reported as fake");
  assert.equal(card.children[2].tag, "p");
  assert.equal(card.children[2].textContent, "<img src=x onerror=alert(1)>");
  assert.deepEqual(card.children[2].children, []);
});

test("a denied or full store still checks the strip and keeps it visible on refresh", async () => {
  const { run, get } = page({
    BadBatchStore: {
      save: async () => { throw new Error("QuotaExceededError"); },
      valid: () => true, alerts: () => false,
      applyList: async () => ({ list: snapshot, strips: [], changes: [] }),
    },
    fetch: async () => Response.json(snapshot),
  });
  get("name").value = "Coldrif";
  get("batch").value = "SR-13";
  await run("showList(snapshot); saveStrip({ preventDefault() {} })");
  assert.equal(run("verdict(strips[0]).state"), "FAILED");
  assert.equal(get("result-section").hidden, false);
  await run("refresh()");
  const paragraphs = get("result").children.slice(0, 3).map(node => node.textContent).join(" ");
  assert.match(paragraphs, /not saved|this tab/i);
  assert.equal(run("strips.length"), 1);
});

test("no list stays unknown and valid previous data survives a missing or cut-off fetch", async () => {
  const { run, get, context } = page({ fetch: async () => new Response("", { status: 404 }) });
  await run("strips = [saved]; openResult(saved.id); refresh()");
  assert.equal(run("verdict(saved).state"), "");
  assert.match(get("list-note").textContent, /could not be read/i);
  context.fetch = async () => new Response('{"rows":[');
  await run("showList(snapshot); refresh()");
  assert.equal(run("verdict(saved).state"), "FAILED");
  assert.match(get("list-note").textContent, /last copy/i);
});

test("validate source counts and row shape before accepting a snapshot", () => {
  const { run } = page();
  assert.equal(run("store.valid(snapshot)"), true);
  assert.equal(run("store.valid({ ...snapshot, rows: [] })"), false);
  assert.equal(run("store.valid({ ...snapshot, rows: [], sources: snapshot.sources.map(source => ({ ...source, rows: 0 })) })"), false);
  assert.equal(run("store.valid({ ...snapshot, sources: [null] })"), false);
  assert.equal(run("store.valid({ ...snapshot, rows: [{ b: 2, s: 'cdsco' }] })"), false);
});

test("freshness distinguishes rejected rollback, cached fallback and unread sources", async () => {
  const { run, get, context } = page({
    fetch: async () => Response.json({ ...snapshot, made: "2026-12-19T00:00:00Z" }),
    BadBatchStore: {
      valid: () => true, alerts: () => false,
      applyList: async () => ({ list: snapshot, strips: [], changes: [] }),
    },
  });
  await run("showList(snapshot); refresh()");
  assert.match(get("list-note").textContent, /last copy/i);
  context.fetch = async () => Response.json(snapshot, { headers: { "X-Bad-Batch-Copy": "yes" } });
  await run("refresh()");
  assert.match(get("list-note").textContent, /last copy/i);
  context.fetch = async () => Response.json(snapshot);
  await run("refresh()");
  assert.equal(get("list-note").hidden, true);
  run(`showList({ ...snapshot, made: "2026-12-21T00:00:00Z",
    sources: [{ ...snapshot.sources[0], read: "", error: "Timeout" }, ...snapshot.sources.slice(1)] }); renderNotes()`);
  assert.match(get("list-note").textContent, /some/i);
});

test("checking expiry uses a verified date and keeps the expiry visible when time is unknown", () => {
  class WrongClock extends Date {
    constructor(...args) { super(...(args.length ? args : ["2099-01-01T00:00:00Z"])); }
  }
  const { run, get } = page({ Date: WrongClock });
  run("showList(snapshot); strips = [saved]; openResult(saved.id)");
  assert.doesNotMatch(get("result").children.map(node => node.textContent).join(" "), /has expired/);
  assert.match(get("result").children.map(node => node.textContent).join(" "), /Apr 2027/);
});

test("unchanged refreshes preserve focus and avoid repeated live updates with 200 saved strips", async () => {
  const many = Array.from({ length: 200 }, (_, n) => ({ ...saved, id: String(n) }));
  const { run, get } = page({
    many, fetch: async () => Response.json(snapshot),
    BadBatchStore: {
      valid: () => true, alerts: () => false,
      applyList: async () => ({ list: snapshot, strips: structuredClone(many), changes: [] }),
    },
  });
  run("showList(snapshot); strips = many; renderMedicines(); openResult('12')");
  const medicines = get("medicines").renders;
  const result = get("result").renders;
  await run("refresh()");
  assert.equal(get("medicines").children.length, 200);
  assert.equal(get("medicines").renders, medicines);
  assert.equal(get("result").renders, result);
  get("language").events.click();
  assert.equal(get("result-section").hidden, false);
  assert.match(get("result").children[0].textContent, /बैच/);
});

test("Back closes the result and Forward reopens it", () => {
  const { run, get, history, window, document } = page();
  run("showList(snapshot); strips = [saved]; renderMedicines(); openResult('pack')");
  assert.equal(history.pushes, 1);
  const state = history.state;
  history.state = null;
  window.events.popstate({ state: null });
  assert.equal(get("result-section").hidden, true);
  assert.equal(document.activeElement, get("medicines").children[0].children[0]);
  history.state = state;
  window.events.popstate({ state });
  assert.equal(get("result-section").hidden, false);
});

test("shelf paste handles quoted lines, tabs and rejects an unfinished row", () => {
  const { run } = page();
  const parsed = run('readShelf("Name,Batch,Maker\\r\\nColdrif,SR-13,\\"Sresan\\r\\nPharmaceuticals\\"\\r\\nTelma AM\\t18250527\\tGlenmark")');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].maker, "Sresan Pharmaceuticals");
  assert.equal(parsed[1].batch, "18250527");
  assert.throws(() => run('readShelf("\\"broken,SR-13\\nTelma AM,18250527")'), /shelf/i);
  assert.equal(run('readShelf("Coldrif,SR-13\\n".repeat(502)).length'), 501);
});

test("a slow CSV read cannot overwrite a later shelf paste", async () => {
  const { get, run } = page();
  let finish;
  const file = { size: 100, text: () => new Promise(resolve => { finish = resolve; }) };
  const older = get("csv").events.change({ target: { files: [file] } });
  get("shelf").value = "Coldrif,SR-13";
  get("check-shelf").events.click();
  finish("Telma AM,18250527");
  await older;
  assert.equal(run("shelfRows[0].batch"), "SR-13");
});

test("overlong strip and shelf fields are rejected without truncating batch codes", async () => {
  const { run, get } = page();
  get("name").value = "Coldrif";
  get("batch").value = "A".repeat(100000) + "SR-13";
  await run("saveStrip({ preventDefault() {} })");
  assert.match(get("form-note").textContent, /too long/i);
  assert.throws(() => run('readShelf("X".repeat(2_000_000))'), /shelf/i);
});

test("scanning a second batch clears stale details from the first pack", () => {
  const { run, get } = page();
  get("batch").value = "OLD";
  get("name").value = "Telma AM";
  get("maker").value = "Glenmark";
  get("expiry").value = "2028-09";
  run('fillScan({ batch: "SR-13" })');
  assert.equal(get("batch").value, "SR-13");
  for (const id of ["name", "maker", "expiry"]) assert.equal(get(id).value, "");
});

test("single-field paste preserves word boundaries and refuses multiple batch lines", () => {
  const { get } = page();
  get("name").setRangeText = text => { get("name").value = text; };
  const paste = (id, text) => get(id).events.paste({
    clipboardData: { getData: () => text }, preventDefault() {},
  });
  paste("name", "Telmisartan\r\nand Amlodipine");
  assert.equal(get("name").value, "Telmisartan and Amlodipine");
  paste("batch", "SR-13\n18250527");
  assert.equal(get("batch").value, "");
  assert.match(get("form-note").textContent, /single line/);
});

test("a save or decision in one tab is read by another tab without a network fetch", async () => {
  let receive;
  const { run, get } = page({
    BroadcastChannel: class {
      addEventListener(type, handler) { receive = handler; }
      postMessage() {}
    },
    BadBatchStore: { read: async () => ({ strips: [saved], list: snapshot }) },
  });
  run("renderMedicines()");
  assert.equal(typeof receive, "function");
  await receive({ data: { type: "strips" } });
  assert.equal(get("medicines").children.length, 1);
});

test("the chemist message uses the official batch after a user confirms a lookalike", async () => {
  let sent;
  const { run } = page({ navigator: { share: async message => { sent = message.text; } } });
  await run('share({ ...saved, batch: "5R-13" }, row)');
  assert.match(sent, /Batch number: SR-13/);
});

function worker(options) {
  const listeners = {};
  const scope = "https://example.test/app/";
  const context = vm.createContext({
    self: {
      location: new URL(scope), registration: { scope },
      addEventListener(type, handler) { listeners[type] = handler; },
    },
    BadBatch: match, importScripts() {}, URL, Request, Headers, Response, ...options,
  });
  vm.runInContext(fs.readFileSync("sw.js", "utf8"), context);
  return {
    list: () => vm.runInContext("listResponse()", context),
    fetch(path, mode) {
      let result;
      listeners.fetch({
        request: { url: scope + path, method: "GET", mode },
        respondWith(value) { result = value; },
      });
      return result;
    },
  };
}

test("a list cache failure cannot hide an available network list", async () => {
  const sw = worker({
    BadBatchStore: { valid: () => true },
    caches: { open: async () => { throw new Error("disabled"); } },
    fetch: async () => Response.json(snapshot),
  });
  assert.equal((await sw.list()).ok, true);
});

test("an older network snapshot cannot overwrite or masquerade as the current cached list", async () => {
  let copy = Response.json(snapshot);
  const sw = worker({
    BadBatchStore: { valid: () => true },
    caches: { open: async () => ({ match: async () => copy.clone(), put: async (_, response) => { copy = response; } }) },
    fetch: async () => Response.json({ ...snapshot, made: "2026-12-19T00:00:00Z" }),
  });
  const response = await sw.list();
  assert.equal(response.headers.get("X-Bad-Batch-Copy"), "yes");
  assert.equal((await response.json()).made, snapshot.made);
  assert.equal((await copy.json()).made, snapshot.made);
});

test("service worker leaves unrelated navigation alone", () => {
  const sw = worker({ caches: { open: async () => ({ match: async () => new Response("app page") }) } });
  assert.equal(sw.fetch("deck.html", "navigate"), undefined);
});

test("shell navigation and assets pick up an online update and fall back offline", async () => {
  let online = true;
  const copy = new Map([
    ["https://example.test/app/index.html", "old HTML"],
    ["https://example.test/app/app.js", "old script"],
  ]);
  const key = request => typeof request === "string" ? request : request.url;
  const sw = worker({
    caches: { open: async () => ({
      match: async request => new Response(copy.get(key(request))),
      put: async (request, response) => copy.set(key(request), await response.text()),
    }) },
    fetch: async request => {
      if (!online) throw new Error("offline");
      return new Response(request.url.endsWith("app.js") ? "new script" : "new HTML");
    },
  });
  assert.equal(await (await sw.fetch("", "navigate")).text(), "new HTML");
  assert.equal(await (await sw.fetch("app.js", "same-origin")).text(), "new script");
  online = false;
  assert.equal(await (await sw.fetch("", "navigate")).text(), "new HTML");
  assert.equal(await (await sw.fetch("app.js", "same-origin")).text(), "new script");
});

test("an existing controlled page reloads when a new worker takes control", async () => {
  let reloads = 0, change;
  page({
    navigator: {
      onLine: true,
      serviceWorker: {
        controller: {}, ready: Promise.resolve({}),
        register: async () => ({}),
        addEventListener(type, callback) { if (type === "controllerchange") change = callback; },
      },
    },
    location: { reload() { reloads++; } },
  });
  await change();
  assert.equal(reloads, 1);
});

test("results expose one verdict and the add action precedes a long strip list", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.match(html, /id="result-title"[^>]*aria-describedby="result-summary"/);
  assert.doesNotMatch(html, /id="result"[^>]*aria-live/);
  assert.doesNotMatch(html, /id="shelf-result"[^>]*aria-live/);
  assert.ok(html.indexOf('id="add"') < html.indexOf('id="medicines"'));
});

test("comparison has a two-column fallback and dark action borders use the visible control color", () => {
  const css = fs.readFileSync("style.css", "utf8");
  assert.match(css, /\.comparison dl[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);\s*grid-template-columns: subgrid/);
  assert.match(css, /--action-border: var\(--line-strong\)/);
  assert.match(css, /border: 1px solid var\(--action-border\)/);
});

test("one pack with a confirmed hazard receives one set of advice and the reasons stay visible", () => {
  const { run } = page();
  const advice = run(`showList({ ...snapshot, rows: [row, { ...row, w: "Sterility failure" }, { ...row, w: "Assay below limits" }] });
    strips = [saved]; openResult('pack');
    $('result').children[1].children.map(card => card.children.filter(child => child.textContent).map(child => child.textContent).join(" ")).join(" ")`);
  assert.equal((advice.match(/Don't use any more/g) || []).length, 1);
  assert.doesNotMatch(advice, /Don't stop your treatment/);
});
