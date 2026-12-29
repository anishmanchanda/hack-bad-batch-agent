"use strict";

importScripts("match.js", "store.js", "text.js");

const PREFIX = "agentic-bad-batch-";
const SHELL = PREFIX + "shell-v1";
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
const homeURL = new URL("index.html", self.registration.scope).href;
const listURL = new URL("data/list.json", self.registration.scope).href;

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

async function listResponse() {
  const cache = await caches.open(LIST);
  try {
    const response = await fetch(listURL, { cache: "no-store" });
    if (!response.ok || !BadBatchStore.valid(BadBatch.unpack(await response.clone().json()))) {
      throw new Error("List unavailable");
    }
    await cache.put(listURL, response.clone());
    return response;
  } catch {
    const copy = await cache.match(listURL);
    if (!copy) return Response.error();
    const headers = new Headers(copy.headers);
    headers.set("X-Bad-Batch-Copy", "yes");
    return new Response(copy.body, { headers, status: 200 });
  }
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  if (request.url === listURL) {
    event.respondWith(listResponse());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(SHELL);
    if (request.mode === "navigate" && (url.origin + url.pathname === self.registration.scope ||
      url.origin + url.pathname === homeURL)) return await cache.match(homeURL) || fetch(request);
    return await cache.match(request) || fetch(request);
  })());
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
      await self.registration.showNotification(text.notification, { tag: "bad-batch-agent-lists" });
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
