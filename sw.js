"use strict";

importScripts("match.js", "store.js", "text.js");

const PREFIX = "agentic-bad-batch-";
const SHELL = PREFIX + "shell-v3";
const LIST = PREFIX + "list-v1";
const SHELL_FILES = [
  "./index.html",
  "./style.css",
  "./text.js",
  "./match.js",
  "./scan.js",
  "./store.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./vendor/jsQR.js",
  "./desk.js",
  "./say.js",
  "./examples/chemist/index.html",
  "./examples/chemist/shop.js",
  "./site.js",
  "./assistant-language.js",
  "./site-actions.js",
  "./agent-manifest.json",
  "./bad_batch.network.json",
  "./links.json",
  "./agent-mcp.json",
  "./.well-known/nsdeploy.json",
  "./.well-known/nsdeploy-agent.json",
  "./bridge/action-bridge.html",
  "./bridge/agent-manifest.json",
  "./bridge/bridge-actions.js",
  "./runtime/action-bridge.js",
  "./runtime/action-transport.js",
  "./runtime/actions.js",
  "./runtime/byok.js",
  "./runtime/cruse-render.js",
  "./runtime/cruse.js",
  "./runtime/discovered-actions.js",
  "./runtime/engine.js",
  "./runtime/enter-key.js",
  "./runtime/execution-stream.js",
  "./runtime/form-actions.js",
  "./runtime/generated/agent-runner.bundle.js",
  "./runtime/generated/graph.gen.mjs",
  "./runtime/generated/sly_data.gen.mjs",
  "./runtime/generated/validation.gen.mjs",
  "./runtime/hocon.js",
  "./runtime/in-use-line.js",
  "./runtime/index.js",
  "./runtime/kernel.js",
  "./runtime/langchain-runner.mjs",
  "./runtime/llm.js",
  "./runtime/mcp.js",
  "./runtime/model.js",
  "./runtime/openrouter-connect.js",
  "./runtime/otari-connect.js",
  "./runtime/provider-error.js",
  "./runtime/provider-http-error.js",
  "./runtime/remote.js",
  "./runtime/runner.js",
  "./runtime/sandbox-worker.js",
  "./runtime/sandbox.js",
  "./runtime/trace.js",
  "./runtime/trusted-types.js",
  "./runtime/turn-control.js",
  "./runtime/turn-status.js",
  "./runtime/ui.js",
  "./runtime/web-crypto.js",
];
const listURL = new URL("data/list.json", self.registration.scope).href;
const shellURLs = new Set(SHELL_FILES.map(path => new URL(path, self.registration.scope).href));
const indexURL = new URL("index.html", self.registration.scope);
let listWork;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(SHELL_FILES.map(path => new Request(path, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== SHELL && key !== LIST) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function readList() {
  const cache = await caches.open(LIST).catch(() => null);
  const copy = await cache?.match(listURL).catch(() => undefined);
  let cached;
  if (copy) {
    try {
      cached = BadBatch.unpack(await copy.clone().json());
      if (!BadBatchStore.valid(cached)) cached = undefined;
    } catch {
      // A damaged cached list cannot be used as a fallback.
    }
  }
  try {
    const response = await fetch(listURL, { cache: "no-store" });
    if (!response.ok) throw new Error("List unavailable");
    const snapshot = BadBatch.unpack(await response.clone().json());
    if (!BadBatchStore.valid(snapshot) || cached && Date.parse(snapshot.made) < Date.parse(cached.made)) {
      throw new Error("List unavailable");
    }
    await cache?.put(listURL, response.clone()).catch(() => {});
    return response;
  } catch {
    if (!cached) return Response.error();
    const headers = new Headers(copy.headers);
    headers.set("X-Bad-Batch-Copy", "yes");
    return new Response(copy.body, { headers, status: 200 });
  }
}

async function listResponse() {
  if (!listWork) listWork = readList().finally(() => { listWork = undefined; });
  return (await listWork).clone();
}

async function shellResponse(request, key) {
  const cache = await caches.open(SHELL).catch(() => null);
  try {
    const response = await fetch(request, { cache: "no-cache" });
    if (response.ok) {
      await cache?.put(key, response.clone()).catch(() => {});
      return response;
    }
    return await cache?.match(key).catch(() => undefined) || response;
  } catch {
    return await cache?.match(key).catch(() => undefined) || Response.error();
  }
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.url === listURL) {
    event.respondWith(listResponse());
    return;
  }
  const home = request.mode === "navigate" &&
    (url.pathname === indexURL.pathname || url.pathname === new URL(self.registration.scope).pathname);
  // The shop's query string sets its partner address, while its HTML is static.
  const example = request.mode === "navigate" &&
    url.pathname === new URL("examples/chemist/index.html", self.registration.scope).pathname;
  const key = home ? indexURL.href : example ? url.origin + url.pathname : url.href;
  if (home || shellURLs.has(key)) event.respondWith(shellResponse(request, key));
});

self.addEventListener("periodicsync", event => {
  if (event.tag !== "lists") return;
  event.waitUntil((async () => {
    const response = await listResponse();
    if (!response.ok) return;
    const { changes, language } = await BadBatchStore.applyList(BadBatch.unpack(await response.json()));
    const warned = BadBatchStore.alerts(changes);
    if (warned && self.Notification?.permission === "granted") {
      const text = BadBatchText[language] || BadBatchText.en;
      await self.registration.showNotification(text.notification, { tag: "bad-batch-agent-lists" }).catch(() => {});
    }
    const windows = await self.clients.matchAll({ type: "window" });
    for (const window of windows) window.postMessage({ type: "lists", warned });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = windows.find(window => window.url.startsWith(self.registration.scope));
    if (app) await app.focus();
    else await self.clients.openWindow(self.registration.scope);
  })());
});
