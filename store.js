(function (root) {
  "use strict";

  let database;
  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function connect() {
    if (!database) {
      const request = indexedDB.open("bad-batch-agent", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("strips", { keyPath: "id" });
        request.result.createObjectStore("settings");
      };
      database = requestResult(request).catch(error => {
        database = null;
        throw error;
      });
    }
    return database;
  }

  async function transaction(names, mode, run) {
    const db = await connect();
    const tx = db.transaction(names, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error("Storage transaction stopped"));
    });
    const work = run(tx);
    const [value] = await Promise.all([work, done]);
    return value;
  }

  function read() {
    return transaction(["strips", "settings"], "readonly", async tx => {
      const settings = tx.objectStore("settings");
      const [strips, list, language] = await Promise.all([
        requestResult(tx.objectStore("strips").getAll()),
        requestResult(settings.get("list")),
        requestResult(settings.get("language")),
      ]);
      return { strips, list: savedList(list), language };
    });
  }

  function save(strip) {
    return transaction(["strips"], "readwrite", tx => requestResult(tx.objectStore("strips").put(strip)));
  }

  function remove(id) {
    return transaction(["strips"], "readwrite", tx => requestResult(tx.objectStore("strips").delete(id)));
  }

  function decide(id, key, answer) {
    return transaction(["strips"], "readwrite", async tx => {
      const strips = tx.objectStore("strips");
      const strip = await requestResult(strips.get(id));
      if (!strip) return;
      strip.decisions = { ...strip.decisions, [key]: answer };
      await requestResult(strips.put(strip));
      return strip;
    });
  }

  function language(value) {
    return transaction(["settings"], "readwrite", tx => requestResult(tx.objectStore("settings").put(value, "language")));
  }

  function valid(list) {
    if (!list || Object.hasOwn(list, "cols") || !Number.isFinite(Date.parse(list.made)) ||
        !Array.isArray(list.sources) || list.sources.length !== 3 || !Array.isArray(list.rows) || !list.rows.length) return false;
    const sources = new Map(list.sources.map(source => [source?.id, source]));
    const counts = new Map([["cdsco", 0], ["spurious", 0], ["maharashtra", 0]]);
    for (const row of list.rows) {
      if (!row || !counts.has(row.s) || row.k !== (row.s === "spurious" ? "fake" : "nsq") ||
          !["p", "g", "b", "m", "mf", "ex", "w", "by", "l"].every(key => typeof row[key] === "string") ||
          !row.b.trim() || !row.p.trim()) return false;
      counts.set(row.s, counts.get(row.s) + 1);
    }
    return [...counts].every(([id, count]) => {
      const source = sources.get(id);
      return source?.rows === count && (Number.isFinite(Date.parse(source.read)) || source.read === "" && count === 0);
    });
  }

  function savedList(data) {
    try {
      const list = data && root.BadBatch.unpack(data);
      if (valid(list)) return list;
    } catch {
      // Keep the saved strips readable if their cached list is damaged.
    }
  }

  function applyList(list) {
    if (!valid(list)) throw new Error("Invalid batch list");
    return transaction(["strips", "settings"], "readwrite", async tx => {
      const settings = tx.objectStore("settings");
      const [saved, language, strips] = await Promise.all([
        requestResult(settings.get("list")),
        requestResult(settings.get("language")),
        requestResult(tx.objectStore("strips").getAll()),
      ]);
      const previous = savedList(saved);
      if (previous && Date.parse(previous.made) >= Date.parse(list.made)) {
        return { list: previous, changes: [], language, strips };
      }
      const changes = strips.length ? root.BadBatch.changes(strips, previous, list) : [];
      await requestResult(settings.put(list, "list"));
      return { list, changes, language, strips };
    });
  }

  function alerts(changes) {
    return changes.some(change => change.state === "FAILED" || change.state === "FAKE");
  }

  root.BadBatchStore = { read, save, remove, decide, language, valid, applyList, alerts };
})(typeof self === "object" ? self : globalThis);
