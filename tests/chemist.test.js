"use strict";

const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { test } = require("node:test");
const { createContext, SourceTextModule } = require("node:vm");

const caller = "http://localhost:8080";
const publisher = "http://127.0.0.1:8081";
const bridgePath = "/bridge/action-bridge.html";
const fallback = "Loading the stock list. If nothing appears, reload this page.";
const retrying = "Bad Batch did not load. Trying again…";
const unavailable = "Bad Batch did not load. Press Check stock to try again.";
const unshared = "Could not reach Bad Batch’s shared stock check at this address.";

async function loadPage(path, origin, globals, beforeModuleRead) {
  const context = createContext({
    URL, URLSearchParams, AbortSignal, MessageChannel, crypto, setTimeout, clearTimeout,
    setInterval, clearInterval, ...globals,
  });
  const modules = new Map();
  const localRead = async (url, beforeRead) => {
    assert.equal(url.origin, origin);
    beforeRead?.(url);
    return readFile(new URL("." + url.pathname, `file://${process.cwd()}/`), "utf8");
  };
  async function moduleAt(url) {
    if (!modules.has(url.href)) {
      modules.set(url.href, localRead(url, beforeModuleRead).then(source => new SourceTextModule(source, {
        context, identifier: url.href,
        initializeImportMeta(meta) { meta.url = url.href; },
        async importModuleDynamically(specifier, owner) {
          const module = await moduleAt(new URL(specifier, owner.identifier));
          if (module.status === "unlinked") await module.link(linker);
          if (module.status === "linked") await module.evaluate();
          return module;
        },
      })));
    }
    return modules.get(url.href);
  }
  const linker = (specifier, owner) => moduleAt(new URL(specifier, owner.identifier));
  const html = await localRead(new URL(path, origin));
  const [, script] = html.match(/<script type="module" src="([^"]+)"/);
  const module = await moduleAt(new URL(script, new URL(path, origin)));
  await module.link(linker);
  await module.evaluate();
}

function element() {
  return {
    children: [], dataset: {}, listeners: new Map(),
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(type, callback) { this.listeners.set(type, callback); },
    removeEventListener(type) { this.listeners.delete(type); },
    remove() {},
  };
}

async function openShop({
  site = publisher + "/bad_batch", offline = false, editManifest, manifestStatuses = [], failModule,
} = {}) {
  const pagePath = "/examples/chemist/index.html";
  const location = new URL(pagePath + "?site=" + encodeURIComponent(site), caller);
  const box = { verifiedConnects: 0, requested: [], moduleLoads: [], waits: [], statuses: [fallback] };
  const button = element(), stock = element();
  const status = {
    get textContent() { return box.statuses.at(-1); },
    set textContent(text) { box.statuses.push(text); },
  };
  const fields = { "check-stock": button, "stock-status": status, stock };
  const shopWindow = element(), bridgeWindow = element();
  let manifestAttempts = 0;

  async function fetchLocal(address, options) {
    const url = new URL(address);
    assert.equal(url.origin, publisher);
    box.requested.push(url.pathname);
    if (offline) throw new Error("Connection refused");
    if (url.pathname === "/agent-manifest.json") {
      assert.equal(options.credentials, "omit");
      const status = manifestStatuses[manifestAttempts++] ?? 200;
      if (status !== 200) return new Response(null, { status });
    }
    const body = await readFile(new URL("." + url.pathname, `file://${process.cwd()}/`), "utf8");
    if (url.pathname === "/agent-manifest.json") {
      const manifest = JSON.parse(body);
      editManifest?.(manifest);
      return Response.json(manifest);
    }
    return new Response(body);
  }

  const frame = element();
  frame.contentWindow = {
    postMessage(data, target, ports) {
      assert.ok(box.publisherReady, "A ready message from a different origin started the handshake");
      assert.equal(target, publisher);
      box.verifiedConnects++;
      const receive = bridgeWindow.listeners.get("message");
      // An opaque caller is refused even with the correct source window and protocol.
      const blocked = new MessageChannel();
      receive({ data, source: bridgeWindow.parent, origin: "null", ports: [blocked.port2] });
      blocked.port1.close();
      blocked.port2.close();
      receive({ data, source: bridgeWindow.parent, origin: caller, ports });
    },
  };
  bridgeWindow.parent = {
    postMessage(data, target) {
      assert.equal(target, "*"); // The only broadcast is the bridge's ready signal.
      queueMicrotask(() => {
        const receive = shopWindow.listeners.get("message");
        const event = { data, source: frame.contentWindow };
        receive?.({ ...event, origin: "https://unrelated.example" });
        assert.equal(box.verifiedConnects, 0);
        box.publisherReady = true;
        receive?.({ ...event, origin: publisher });
      });
    },
  };

  const document = {
    getElementById: id => fields[id],
    createElement: tag => tag === "iframe" ? frame : { ...element(), tag },
    body: {
      append(node) {
        assert.equal(node, frame);
        assert.equal(frame.src, publisher + bridgePath);
        box.bridge = loadPage(bridgePath, publisher, {
          fetch: fetchLocal,
          window: bridgeWindow,
          location: new URL(frame.src),
          document: { body: element() },
        });
      },
    },
  };
  await loadPage(pagePath, caller, {
    location, document, window: shopWindow, fetch: fetchLocal,
    setTimeout(callback, delay) {
      if (delay === 700 || delay === 1500) {
        box.waits.push(delay);
        return setTimeout(callback, 0);
      }
      return setTimeout(callback, delay);
    },
  }, url => {
    if (!url.pathname.startsWith("/runtime/")) return;
    const path = url.pathname + url.search;
    box.moduleLoads.push(path);
    if (failModule?.(path)) throw new Error(`Failed to load ${path}`);
  });
  assert.equal(status.textContent, "");
  assert.equal(stock.children.length, 8);
  assert.deepEqual(box.moduleLoads, []);

  return async () => {
    await button.listeners.get("click")();
    await box.bridge;
    return { status: status.textContent, rows: stock.children, disabled: button.disabled, ...box };
  };
}

async function runShop(options) {
  const check = await openShop(options);
  return check();
}

test("the chemist page checks all eight packs through the publisher's bridge and checks both origins", { timeout: 5000 }, async () => {
  const html = await readFile("examples/chemist/index.html", "utf8");
  assert.ok(html.includes(`<p id="stock-status" role="status">${fallback}</p>`));
  const result = await runShop();
  assert.equal(result.verifiedConnects, 1);
  assert.deepEqual(result.requested, ["/agent-manifest.json", "/bridge/agent-manifest.json", "/data/list.json"]);
  assert.deepEqual(result.rows.map(row => row.dataset.verdict), [
    "failed", "failed", "failed", "look_again",
    "not_on_lists", "not_on_lists", "not_on_lists", "not_on_lists",
  ]);
  assert.match(result.status, /8 checked.*Take 3 off the shelf.*Review 1.*4 were absent/);
  for (const row of result.rows.slice(0, 4)) {
    const link = row.children.find(child => child.tag === "a");
    assert.equal(link.href, "https://cdscoonline.gov.in/CDSCO/viewPublicNSQDrug");
  }
});

test("the chemist page rejects a nonlocal HTTP override and a bridge on a different origin", async () => {
  const invalid = await runShop({ site: "http://example.test/bad_batch" });
  assert.deepEqual(invalid.requested, []);
  assert.match(invalid.status, /HTTPS or localhost/);

  const wrongBridge = await runShop({ editManifest(manifest) { manifest.actions.bridge = caller + bridgePath; } });
  assert.deepEqual(wrongBridge.requested, ["/agent-manifest.json"]);
  assert.equal(wrongBridge.verifiedConnects, 0);
  assert.equal(wrongBridge.status, unshared);
});

test("the chemist page reports an unreachable site without assigning verdicts", async () => {
  const result = await runShop({ offline: true });
  assert.equal(result.status, unavailable);
  assert.deepEqual(result.waits, [700, 1500]);
  assert.deepEqual(result.requested, Array(3).fill("/agent-manifest.json"));
  assert.equal(result.rows.length, 8);
  assert.ok(result.rows.every(row => row.dataset.verdict === undefined));
});

test("the chemist page retries a failed runtime import at a new URL", async () => {
  const result = await runShop({ failModule: path => path === "/runtime/remote.js" });
  assert.deepEqual(result.moduleLoads.slice(0, 2), ["/runtime/remote.js", "/runtime/remote.js?retry=1"]);
  assert.deepEqual(result.waits, [700]);
  assert.ok(result.statuses.includes(retrying));
  assert.match(result.status, /^8 checked\./);
});

test("the chemist page checks stock after two manifest 503 responses", async () => {
  const result = await runShop({ manifestStatuses: [503, 503, 200] });
  assert.deepEqual(result.requested, [
    "/agent-manifest.json", "/agent-manifest.json", "/agent-manifest.json",
    "/bridge/agent-manifest.json", "/data/list.json",
  ]);
  assert.deepEqual(result.waits, [700, 1500]);
  assert.equal(result.verifiedConnects, 1);
  assert.match(result.status, /^8 checked\./);
});

test("the chemist page can check again after exhausting runtime import retries", async () => {
  const transport = "/runtime/action-transport.js";
  let attempts = 0;
  const check = await openShop({ failModule: path => path.startsWith(transport) && ++attempts <= 3 });
  const failed = await check();
  assert.equal(failed.status, unavailable);
  assert.equal(failed.disabled, false);
  assert.deepEqual(failed.waits, [700, 1500]);
  assert.deepEqual(failed.requested, []);
  assert.deepEqual(failed.moduleLoads.filter(path => path.startsWith(transport)), [
    transport, `${transport}?retry=1`, `${transport}?retry=2`,
  ]);

  const recovered = await check();
  assert.ok(recovered.moduleLoads.includes(`${transport}?retry=3`));
  assert.deepEqual(recovered.waits, [700, 1500]);
  assert.match(recovered.status, /^8 checked\./);
});

test("the chemist page does not retry a manifest 404", async () => {
  const result = await runShop({ manifestStatuses: [404] });
  assert.deepEqual(result.requested, ["/agent-manifest.json"]);
  assert.deepEqual(result.waits, []);
  assert.equal(result.status, unshared);
});

test("the chemist page does not retry a manifest for the wrong network or without check_shelf", async () => {
  for (const editManifest of [
    manifest => { manifest.networks[0].name = "another_network"; },
    manifest => { manifest.actions.agentTools = ["check_batch"]; },
  ]) {
    const result = await runShop({ editManifest });
    assert.deepEqual(result.requested, ["/agent-manifest.json"]);
    assert.deepEqual(result.waits, []);
    assert.equal(result.status, unshared);
  }
});
