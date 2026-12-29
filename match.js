(function (root) {
  "use strict";

  const companyWords = `
    pharma pharmaceutical pharmaceuticals pharmaceutics pharmazeutika healthcare health care
    laboratory laboratories lab labs life lifescience lifesciences science sciences bio biotech
    biotec biotechnology bioscience biosciences remedies remedy drugs drug formulation formulations
    industry industries india pvt private limited ltd llp inc incorporated co company corporation corp
    manufacturer manufacturers manufacture manufacturing manufactured mfg mfd marketed marketing
    enterprises enterprise international dist distt district under investigation unknown mentioned
    stated applicable available
  `;
  const places = `
    andhra arunachal assam bihar chhattisgarh chattisgarh goa gujarat haryana himachal jharkhand
    karnataka kerala madhya maharashtra manipur meghalaya mizoram nagaland odisha orissa punjab rajasthan
    sikkim tamil nadu telangana tripura uttar uttarakhand uttaranchal bengal pradesh delhi jammu kashmir
    ladakh chandigarh puducherry pondicherry andaman nicobar lakshadweep dadra nagar haveli daman diu
    baddi solan haridwar roorkee dehradun paonta sahib sirmour sirmaur nalagarh ahmedabad mehsana indore
    mumbai bombay ambala panchkula hyderabad secunderabad bengaluru bangalore chennai madras kolkata
    calcutta pune vadodara baroda vapi ankleshwar surat rajkot gandhinagar mohali derabassi dera bassi
    ludhiana kala amb parwanoo una kathua samba kashipur rudrapur pantnagar bhagwanpur
    faridabad gurgaon gurugram noida ghaziabad meerut kanpur lucknow agra patna ranchi cuttack
    guwahati nashik nasik aurangabad sambhajinagar palghar thane vasai tarapur satara silvassa
    visakhapatnam vijayawada vijaypur verna ponda kannur kochi cochin ernakulam madurai
    coimbatore hosur mysore mysuru mangalore malur anantapur medak sangareddy rangareddy
    palanpur himatnagar nadiad karjan jejuri kumarhatti namthang namchi samardung
    pithampur dewas mehatpur mehtapur nahan
  `;
  const addressWords = `
    plot kh khasra survey village vill at unit mkt marketed dist distt district tehsil taluka
    area industrial estate phase sector block floor building shed road near post po pin pincode
  `;
  const makerStop = new Set(`${companyWords} ${places} ${addressWords} and the for of by from`.trim().split(/\s+/));
  const productStop = new Set(`
    tablet tablets capsule capsules injection injections syrup syrups suspension
    suspensions solution solutions powder powders drops cream creams ointment
    ointments gel gels oral topical extended release sustained coated uncoated
    delayed dispersible chewable dispersing dissolving gastro resistant prolonged
    cap caps tab tabs inj dry elixir lotion lotions liquid bolus suppository suppositories
    caplet caplets spray sprays aerosol sachet sachets emulsion emulsions
    eye ear nasal ophthalmic otic rectal vaginal intravenous intramuscular
    sterile strength milligram milligrams milliliter milliliters millilitre millilitres
    microgram micrograms gram grams unit units mg gm g mcg ug ml l iu ip bp usp nf ep
    sodium potassium calcium magnesium hydrochloride hydrochlorid hydrochlor hcl hci
    acid salts salt bromide hydrobromide chloride sulphate sulfate phosphate diphosphate
    citrate maleate tartrate bitartrate succinate fumarate besylate besilate mesylate mesilate
    acetate lactate gluconate carbonate bicarbonate nitrate mononitrate oxalate stearate
    monohydrochloride dihydrochloride disulphate disulfate hydrogen
    tosylate pamoate disodium monosodium hydrate monohydrate dihydrate trihydrate anhydrous
    medicine medicines pack forte and the for with plus as of eq vet
    ${companyWords} ${addressWords}
  `.trim().split(/\s+/));

  const similar = { O: "0", I: "1", L: "1", S: "5", B: "8", Z: "2" };
  const rank = { INCOMPLETE: 0, NOT_LISTED: 0, LOOK: 1, FAILED: 2, FAKE: 3 };

  function clean(value) {
    return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function look(value) {
    return clean(value).replace(/[OILSBZ]/g, letter => similar[letter]);
  }

  function tokens(value) {
    return String(value ?? "").toLowerCase().normalize("NFC").match(/[\p{L}\p{M}]+/gu) || [];
  }

  function letterCount(word) {
    return (word?.match(/\p{L}/gu) || []).length;
  }

  function words(value) {
    return [...new Set(tokens(value).filter(word => letterCount(word) >= 4 && !productStop.has(word)))];
  }

  function productTerms(value) {
    const terms = words(value);
    const [first = "", second = ""] = tokens(value);
    // These compounds are medicines in their own right. Match the whole compound.
    const mineral = /^(?:sodium (?:chloride|bicarbonate)|potassium chloride|magnesium sulphate|calcium (?:carbonate|phosphate))$/;
    const compound = `${first} ${second}`.replace("magnesium sulfate", "magnesium sulphate");
    if (mineral.test(compound)) terms.push(compound);
    else if (first === "calcium" && (!second || /^(?:and|with|vitamin|vit|mg)$/.test(second))) terms.push(first);
    return terms;
  }

  function makerWords(value) {
    const prefix = /^(?:(?:m[ \t]*\/[ \t]*s|(?:mfg|manufactured|mfd)\.?[ \t]+by)\b[ \t.:–—-]*)+/i;
    const address = /[,;\p{Nd}\r\n\u2028\u2029]|\b(?:plot|kh|khasra|survey|village|vill|at|unit|mkt|marketed|tehsil|taluka|distt?|district|address|industrial\s+(?:area|estate))\b/iu;
    const name = String(value ?? "").trimStart().replace(prefix, "").split(address, 1)[0];
    return [...new Set(tokens(name).filter(word => letterCount(word) >= 3 && !makerStop.has(word)))];
  }

  function shortBrands(row) {
    // Some lists put the brand first in the product field or put it in parentheses.
    const parenthetical = /\(\s*([a-z]{3})[\s-]*\d+\s*\)/i;
    const candidates = [tokens(row.g)[0], tokens(row.p)[0], parenthetical.exec(row.p)?.[1]?.toLowerCase()];
    return candidates.filter(word => letterCount(word) === 3 && !productStop.has(word));
  }

  function danger(row) {
    if (row?.k === "fake") return true;
    // Remove passed glycol tests before looking for hazards elsewhere in the reason.
    const reason = String(row?.w ?? "").replace(
      /(\bnegative\b[^.;\r\n]{0,80}?)\b(?:diethylene|ethylene)\s+glycol\b(?:\s*\((?:deg|eg)(?:\s*\/\s*(?:deg|eg))?\))?(?:\s*(?:&|and|,)\s*(?:diethylene|ethylene)\s+glycol\b(?:\s*\((?:deg|eg)\)|\s+(?:leg|eg|deg)\b)?)?/gi,
      "$1",
    );
    const hazard = /\b(?:adulterated|spurious|(?:diethylene|ethylene)\s+glycol|deg|sterill?ity|fungus|fungal\s+(?:count|growth|contamination)|yeast|bacterial[\s-]+endotoxins?|pyrogen(?:s|icity)?|microbial|microbiological|heavy[\s-]+metals?|mercury)\b/i;
    if (hazard.test(reason)) return true;
    if (!/\bidentification\b/i.test(reason)) return false;
    const absent = /\b(?:no|nil|zero)\s+(?:drug\s+)?content\b|\bno\s+(?:drug|active\s+ingredient)\b|\b0(?:\.0+)?(?:\s*%)?\s+content\b/i;
    const emptyAssay = /\b(?:content|assay)\b[^.;]{0,80}\b(?:nil|zero|absent|not\s+detected)\b|\b(?:content|assay)\b[^.;]{0,80}(?:[:=(?]|\b(?:is|was|found))\s*0(?:\.0+)?(?:\s*%)?(?=$|[\s),;]|\.(?!\d))/i;
    return absent.test(reason) || emptyAssay.test(reason);
  }

  function oneEdit(a, b) {
    if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
    if (a.length > b.length) [a, b] = [b, a];
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + (a.length === b.length ? 1 : 0)) === b.slice(i + 1);
  }

  function monthNumber(value) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(value);
    return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
  }

  function rowKey(row) {
    return JSON.stringify([row.s, row.k, row.b, row.p, row.g, row.m, row.mf, row.ex, row.w, row.by, row.l]);
  }

  function unpackPrefixes(entries) {
    let previous = [];
    return entries.map(entry => {
      const packed = /^(\d+):([\s\S]*)$/.exec(entry);
      if (!packed || Number(packed[1]) > previous.length) throw new Error("Invalid string table prefix");
      previous = previous.slice(0, Number(packed[1])).concat(Array.from(packed[2]));
      return previous.join("");
    });
  }

  function unpack(list) {
    if (!Array.isArray(list?.rows)) throw new Error("Invalid batch list rows");
    if (!Object.hasOwn(list, "cols")) {
      if (list.rows.some(row => row === null || typeof row !== "object" || Array.isArray(row))) {
        throw new Error("Invalid batch list row");
      }
      return list;
    }

    const { cols, makers, reasons, strings, rows, ...metadata } = list;
    const columns = ["p", "g", "b", "m", "mf", "ex", "w", "by", "l", "s", "k"];
    const stringColumns = ["by", "mf", "ex", "l", "s", "k"];
    const tables = strings === undefined ? { m: makers, w: reasons } :
      { m: makers, w: reasons, ...Object.fromEntries(stringColumns.map(col => [col, strings?.[col]])) };
    if (!Array.isArray(cols) || cols.length !== columns.length || !columns.every(col => cols.includes(col)) ||
        !Object.values(tables).every(table => Array.isArray(table) && table.every(value => typeof value === "string"))) {
      throw new Error("Invalid batch list columns or string tables");
    }
    if (strings !== undefined) {
      tables.m = unpackPrefixes(makers);
      tables.w = unpackPrefixes(reasons);
    }
    const unpacked = rows.map(row => {
      if (!Array.isArray(row) || row.length !== cols.length) throw new Error("Invalid batch list row");
      return Object.fromEntries(cols.map((col, i) => {
        const value = row[i];
        const table = tables[col];
        if (table ? !Number.isInteger(value) || value < 0 || value >= table.length : typeof value !== "string") {
          throw new Error(`Invalid batch list value in ${col}`);
        }
        return [col, table ? table[value] : value];
      }));
    });
    return { ...metadata, rows: unpacked };
  }

  function buildIndex(list) {
    const byClean = new Map();
    const byLook = new Map();
    const rows = Array.isArray(list) ? list : list?.rows || [];
    for (const row of rows) {
      const batch = clean(row.b);
      if (!batch) continue;
      const entry = {
        row, batch, names: [...new Set([...productTerms(row.p), ...productTerms(row.g)])], shortBrands: shortBrands(row),
        makers: new Set(makerWords(row.m)), expiry: monthNumber(row.ex),
      };
      for (const [map, key] of [[byClean, batch], [byLook, look(batch)]]) {
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(entry);
      }
    }
    return { byClean, byLook };
  }

  function check(strip, index) {
    const batch = clean(strip?.batch);
    if (!batch || (!String(strip.name ?? "").trim() && !String(strip.maker ?? "").trim())) {
      return { state: "INCOMPLETE", rows: [], why: [] };
    }
    const names = productTerms(strip.name);
    const typedTokens = tokens(strip.name);
    const typedShort = letterCount(typedTokens[0]) === 3 && !productStop.has(typedTokens[0]);
    const makers = makerWords(strip.maker);
    const expiry = monthNumber(strip.expiry);
    const normalized = look(batch);
    const exact = index.byClean.get(batch) || [];
    const lookalikes = (index.byLook.get(normalized) || []).filter(entry => entry.batch !== batch);
    const matches = [];
    for (const entry of [...exact, ...lookalikes]) {
      const shortBrand = entry.shortBrands.some(word => typedTokens.includes(word));
      const name = shortBrand || names.some(word => entry.names.includes(word)) ||
        names.length > 0 && names.every(word => !word.includes(" ") &&
          entry.names.some(other => !other.includes(" ") && oneEdit(word, other)));
      const maker = makers.some(word => entry.makers.has(word));
      // A maker can confirm a pack when the product name is missing or generic.
      const makerOnly = maker && !((names.length || typedShort) && (entry.names.length || entry.shortBrands.length));
      const sameBatch = entry.batch === batch;
      const hasDates = expiry !== null && entry.expiry !== null;
      const conflict = hasDates && Math.abs(expiry - entry.expiry) > 1;
      const decision = strip.decisions?.[rowKey(entry.row)];
      if (decision === "no" || (!decision && !sameBatch && !name && !maker)) continue;

      let state = "LOOK";
      if (decision === "yes") {
        state = "FAILED";
      } else if (sameBatch && !conflict && (name || (makerOnly && batch.length > 4))) {
        state = entry.row.k === "fake" ? "FAKE" : "FAILED";
      }
      matches.push({
        row: entry.row, state, batch: sameBatch ? "exact" : "similar",
        name, maker, expiry: hasDates ? (conflict ? "different" : "close") : "missing",
      });
    }
    matches.sort((a, b) => rank[b.state] - rank[a.state]);
    const state = matches[0]?.state || "NOT_LISTED";
    const why = matches.filter(match => match.state === state || rank[match.state] >= rank.FAILED);
    return { state, rows: why.map(match => match.row), why };
  }

  function changes(strips, oldList, newList) {
    const before = buildIndex(oldList);
    const after = buildIndex(newList);
    const changed = [];
    for (const strip of strips) {
      const result = check(strip, after);
      if (rank[result.state] > rank[check(strip, before).state]) changed.push({ strip, ...result });
    }
    return changed;
  }

  const api = { clean, look, words, buildIndex, check, changes, monthNumber, rowKey, rank, danger, unpack };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BadBatch = Object.assign(root.BadBatch || {}, api);
})(typeof self === "object" ? self : globalThis);
