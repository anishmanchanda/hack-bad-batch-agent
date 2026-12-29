(function (root) {
  "use strict";

  const months = "january february march april may june july august september october november december".split(" ");
  const variable = { "10": "batch", "21": null };
  const fixed = { "01": 14, "11": 6, "15": 6, "17": 6 };
  const fields = { "11": "mfg", "17": "expiry" };
  const labels = [
    ["ignore", "mfg\\.?\\s*(?:licen[cs]e|lic)\\.?(?:\\s*(?:no\\.?|number))?"],
    ["batch", "(?:batch|lot(?!-))(?:\\s*(?:number|no\\.?))?|b\\s*\\.\\s*no\\.?"],
    ["expiry", "(?:exp(?:iry|iration)?\\.?)(?:\\s*date)?"],
    ["maker", "manufacturer(?:\\s*name)?|manufactured\\s+by"],
    ["mfg", "(?:mfd|mfg|manufactur(?:ed|ing))\\.?(?:\\s*(?:date|on))?"],
    ["name", "(?:brand\\s+name|product(?:\\s+name)?)"],
  ];

  function date(value, gs1 = false) {
    let year, month, day;
    let parts;
    if (gs1 && !/^\d{6}$/.test(value)) return "";
    if (/^\d{6}$/.test(value)) {
      year = `20${value.slice(0, 2)}`;
      month = value.slice(2, 4);
      day = value.slice(4, 6);
    } else if ((parts = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(value))) {
      [, year, month, day] = parts;
    } else if ((parts = /^(?:(\d{1,2})\s*[/.-]\s*)?(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(value))) {
      [, day, month, year] = parts;
    } else if ((parts = /^([a-z]{3,9})[\s/.-]+(\d{4})$/i.exec(value))) {
      month = months.findIndex(name => [name, name.slice(0, 3)].includes(parts[1].toLowerCase())) + 1;
      year = parts[2];
    }
    if (!Number(year) || Number(month) < 1 || Number(month) > 12 || !month) return "";
    if (day && Number(day) > new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()) return "";
    return `${year}-${String(month).padStart(2, "0")}`;
  }

  function gs1Value(pack, ai, value) {
    if (ai === "10" && value && value.length <= 20) pack.batch = value;
    if (fields[ai]) pack[fields[ai]] = date(value, true);
  }

  function parseGS1(text, pack) {
    const bracketed = [...text.matchAll(/\((\d{2,4})\)([^()\x1d]*)/g)];
    if (bracketed.length) {
      for (const [, ai, value] of bracketed) gs1Value(pack, ai, value.trim());
      return;
    }

    const raw = text.replace(/^\][dQC][123]/, "").replace(/^\x1d/, "");
    if (!/^(?:01\d{14}|10[^\x1d]+\x1d|11\d{6}|17\d{6})/.test(raw)) return;
    const parsed = {};
    let position = 0;
    while (position < raw.length) {
      if (raw[position] === "\x1d") {
        position++;
        continue;
      }
      const ai = raw.slice(position, position + 2);
      position += 2;
      if (Object.hasOwn(fixed, ai)) {
        const value = raw.slice(position, position + fixed[ai]);
        if (value.length !== fixed[ai] || !/^\d+$/.test(value)) return;
        gs1Value(parsed, ai, value);
        position += fixed[ai];
      } else if (Object.hasOwn(variable, ai)) {
        const next = raw.indexOf("\x1d", position);
        const end = next === -1 ? raw.length : next;
        gs1Value(parsed, ai, raw.slice(position, end));
        position = end;
      } else {
        return;
      }
    }
    Object.assign(pack, parsed);
  }

  function parsePack(value) {
    const text = String(value ?? "").trim();
    if (!text || /^(?:(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+|[\w.-]+\.[a-z]{2,}(?:\/\S*)?)$/i.test(text)) return null;

    const pack = { batch: "", name: "", maker: "", expiry: "", mfg: "" };
    parseGS1(text, pack);
    const pattern = new RegExp(`(?<![a-z0-9])(?:${labels.map(([key, expression]) =>
      `(?<${key}>${expression})`).join("|")})(?![a-z0-9])\\s*[:=#.–—-]*\\s*`, "gi");
    const found = [...text.matchAll(pattern)];
    for (let i = 0; i < found.length; i++) {
      const match = found[i];
      const key = labels.find(([name]) => match.groups[name] !== undefined)[0];
      if (key === "ignore" || pack[key]) continue;
      let part = text.slice(match.index + match[0].length, found[i + 1]?.index)
        .trim().replace(/^[,;|\x1d]+|[,;|\x1d]+$/g, "").trim();
      part = part.replace(/\s+/g, " ");
      if (key === "mfg" || key === "expiry") part = date(part);
      if (part) pack[key] = part;
    }
    return Object.values(pack).some(Boolean) ? pack : null;
  }

  const api = { parsePack };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BadBatch = Object.assign(root.BadBatch || {}, api);
})(typeof self === "object" ? self : globalThis);
