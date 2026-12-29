"use strict";

const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { test } = require("node:test");
const { createContext, SourceTextModule } = require("node:vm");

const caller = "http://localhost:8080";
const publisher = "http://127.0.0.1:8081";
const bridgePath = "/bridge/action-bridge.html";

async function loadPage(path, origin, globals) {
  const context = createContext({
    URL, URLSearchParams, AbortSignal, MessageChannel, crypto, setTimeout, clearTimeout,
    setInterval, clearInterval, ...globals,
  });
  const modules = new Map();
  const localRead = url => {
    assert.equal(url.origin, origin);
    return readFile(new URL("." + url.pathname, `file://${process.cwd()}/`), "utf8");
  };
  async function moduleAt(url) {
    if (!modules.has(url.href)) {
      modules.set(url.href, localRead(url).then(source => new SourceTextModule(source, {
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

async function runShop({ site = publisher + "/bad_batch", offline = false, overrideBridge } = {}) {
  const pagePath = "/examples/chemist/index.html";
  const location = new URL(pagePath + "?site=" + encodeURIComponent(site), caller);
  const box = { verifiedConnects: 0, requested: [] };
  const button = element(), status = element(), stock = element();
  const fields = { "check-stock": button, "stock-status": status, stock };
  const shopWindow = element(), bridgeWindow = element();

  async function fetchLocal(address, options) {
    const url = new URL(address);
    assert.equal(url.origin, publisher);
    box.requested.push(url.pathname);
    if (offline) throw new Error("Connection refused");
    const body = await readFile(new URL("." + url.pathname, `file://${process.cwd()}/`), "utf8");
    if (url.pathname === "/agent-manifest.json") {
      assert.equal(options.credentials, "omit");
      const manifest = JSON.parse(body);
      if (overrideBridge) manifest.actions.bridge = overrideBridge;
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
  await loadPage(pagePath, caller, { location, document, window: shopWindow, fetch: fetchLocal });
  await button.listeners.get("click")();
  await box.bridge;
  return { status: status.textContent, rows: stock.children, ...box };
}

test("the chemist page checks all eight packs through the publisher's bridge and checks both origins", { timeout: 5000 }, async () => {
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

  const wrongBridge = await runShop({ overrideBridge: caller + bridgePath });
  assert.deepEqual(wrongBridge.requested, ["/agent-manifest.json"]);
  assert.equal(wrongBridge.verifiedConnects, 0);
  assert.match(wrongBridge.status, /Could not reach Bad Batch/);
});

test("the chemist page reports an unreachable site without assigning verdicts", async () => {
  const result = await runShop({ offline: true });
  assert.match(result.status, /Could not reach Bad Batch/);
  assert.equal(result.rows.length, 8);
  assert.ok(result.rows.every(row => row.dataset.verdict === undefined));
});
