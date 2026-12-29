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
      return { strips, list: list && root.BadBatch.unpack(list), language };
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
    return Boolean(list && !Object.hasOwn(list, "cols") && Number.isFinite(Date.parse(list.made)) &&
      Array.isArray(list.sources) && Array.isArray(list.rows));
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
      const previous = saved && root.BadBatch.unpack(saved);
      if (previous && Date.parse(previous.made) >= Date.parse(list.made)) {
        return { list: previous, changes: [], language, strips };
      }
      const changes = previous || strips.length ? root.BadBatch.changes(strips, previous, list) : [];
      await requestResult(settings.put(list, "list"));
      return { list, changes, language, strips };
    });
  }

  function alerts(changes) {
    return changes.some(change => change.state === "FAILED" || change.state === "FAKE");
  }

  root.BadBatchStore = { read, save, remove, decide, language, valid, applyList, alerts };
})(typeof self === "object" ? self : globalThis);
