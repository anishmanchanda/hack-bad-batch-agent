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
    delayed dispersible chewable dispersing dissolving gastro resistant prolonged immediate modified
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
  const formPatterns = [
    /\b(?:tablets?|tabs?|caplets?)\b/i, /\b(?:capsules?|caps?)\b/i, /\bsyrups?\b/i,
    /\b(?:injections?|inj)\b/i, /\b(?:suspensions?)\b/i, /\bdrops?\b/i,
    /\b(?:creams?|ointments?|gels?)\b/i,
  ];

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
    const prefix = /^(?:(?:m[ \t]*\/[ \t]*s|(?:mfg|manufactured|mfd|marketed)\.?[ \t]+by)\b[ \t.:–—-]*)+/i;
    const address = /[,;\p{Nd}\r\n\u2028\u2029]|\b(?:plot|kh|khasra|survey|village|vill|at|unit|mkt|marketed|tehsil|taluka|distt?|district|address|industrial\s+(?:area|estate))\b/iu;
    const name = String(value ?? "").trimStart().replace(prefix, "").split(address, 1)[0];
    return [...new Set(tokens(name).filter(word => letterCount(word) >= 3 && !makerStop.has(word)))];
  }

  function brandLabel(value) {
    return (String(value ?? "").toLowerCase().normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) || [])
      .filter(word => !productStop.has(word)).join(" ");
  }

  function productMatches(typed, official) {
    if (!typed.length || typed.length !== official.length) return false;
    const missing = typed.filter(word => !official.includes(word));
    const remaining = official.filter(word => !typed.includes(word));
    const corrections = missing.map(word => !word.includes(" ") &&
      remaining.find(other => !other.includes(" ") && oneEdit(word, other)));
    return corrections.every(Boolean) && new Set(corrections).size === missing.length;
  }

  function strengths(value) {
    const micrograms = { g: 1_000_000, mg: 1000, mcg: 1, "µg": 1, ug: 1 };
    return new Set(Array.from(String(value ?? "").matchAll(/(\d+(?:\.\d+)?)\s*(mg|mcg|µg|ug|iu|g)\b|(\d+(?:\.\d+)?)\s*%/gi),
      ([, amount, unit, percent]) => {
        if (percent) return `${Number(percent)}%`;
        const scale = micrograms[unit.toLowerCase()];
        return scale ? `${Number(amount) * scale}mcg` : `${Number(amount)}iu`;
      }));
  }

  function forms(value) {
    return formPatterns.map(pattern => pattern.test(value));
  }

  function batchKeys(value) {
    const codes = String(value ?? "").match(/^(?:b\.?\s*no\.?|batch\s*(?:no\.?|number))\s*:\s*(.+)$/i);
    const annotated = String(value ?? "").match(/^(.+?)\s+\(Two different samples received with same batch number\)$/i);
    const extra = annotated ? [annotated[1]] : codes ? codes[1].split(",") : [];
    return [...new Set([value, ...extra].map(clean).filter(Boolean))];
  }

  function danger(row) {
    if (row?.k === "fake") return true;
    // Remove passed glycol tests before looking for hazards elsewhere in the reason.
    const reason = String(row?.w ?? "")
      .replace(/\b(?:i\.\s*p\.|u\.\s*s\.\s*p\.)/gi, "IP")
      .replace(/\bidentification(?=test\b)/gi, "$& ")
      .replace(
        /\bnegative\s+(?:identity(?:\s+test)?|test|results?)\s+for\s+(?:diethylene|ethylene)\s+glycol\b(?:\s*\((?:deg|eg)(?:\s*\/\s*(?:deg|eg))?\))?(?:\s*(?:&|and)\s*(?:diethylene|ethylene)\s+glycol\b(?:\s*\((?:deg|eg)\)|\s+(?:leg|eg|deg)\b)?)?/gi,
        "",
      )
      .replace(
        /\bdoes not give positive test for diethylene glycol and is found to contain (\d+(?:\.\d+)?)\s*%\s*w\/v ethylene glycol;\s*\(limit nmt (\d+(?:\.\d+)?)\s*%\s*w\/v/gi,
        (note, measured, limit) => Number(measured) <= Number(limit) ? "" : note,
      );
    const hazard = /\b(?:adulterated|spurious|(?:diethylene|ethylene)\s+glycol|deg|sterill?ity|fungus|fungal\s+(?:count|growth|contamination)|yeast|bacterial[\s-]+endotoxins?|pyrogen(?:s|icity)?|m[io]crobial|microbiological|salmonella|heavy[\s-]+metals?|mercury)\b/i;
    if (hazard.test(reason)) return true;
    if (/\b(?:gives (?:gc )?identification test for the presence of methanol|positive results? for the presence of methanol|contains?\s+\d+(?:\.\d+)?%\s*(?:v\/v\s*)?(?:of\s+)?methanol)\b/i.test(reason)) return true;
    if (/\bassay\b[^.;]*\(nil\)\s+and found\b/i.test(reason)) return true;
    if (!/\bidentification\b/i.test(reason)) return false;
    const absent = /\b(?:no|nil|zero)\s+(?:drug\s+)?content\b|\bno\s+(?:drug|active\s+ingredient)\b|\b0(?:\.0+)?(?:\s*%)?\s+content\b|\babsence of\b[^.;]*\bidentification\b[^.;]*\bassay\b/i;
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
      const batches = batchKeys(row.b);
      if (!batches.length) continue;
      const labels = String(row.p ?? "").split(/[()[\]]/).filter(Boolean);
      const products = labels.map(productTerms);
      products.push(productTerms(row.p));
      const entry = {
        row, products, brand: brandLabel(row.g), strengths: strengths(row.p), forms: forms(row.p),
        modified: /\b(?:extended|sustained|delayed|prolonged|modified)[ -]+release\b/i.test(row.p),
        labels: labels.map(brandLabel),
        makers: new Set(makerWords(row.m)), expiry: monthNumber(row.ex),
      };
      for (const [map, keys] of [[byClean, batches], [byLook, new Set(batches.map(look))]]) {
        for (const key of keys) {
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(entry);
        }
      }
    }
    return { byClean, byLook };
  }

  function check(strip, index) {
    const batch = clean(strip?.batch);
    if (!batch || (!String(strip.name ?? "").trim() && !String(strip.maker ?? "").trim())) {
      return { state: "INCOMPLETE", rows: [], why: [] };
    }
    const exact = index.byClean.get(batch) || [];
    const exactSet = new Set(exact);
    const lookalikes = (index.byLook.get(look(batch)) || []).filter(entry => !exactSet.has(entry));
    if (!exact.length && !lookalikes.length) return { state: "NOT_LISTED", rows: [], why: [] };
    const names = productTerms(strip.name);
    const label = brandLabel(strip.name);
    const typedStrengths = strengths(strip.name);
    const typedForms = forms(strip.name);
    const immediate = /\bimmediate[ -]+release\b/i.test(strip.name);
    const makers = makerWords(strip.maker);
    const expiry = monthNumber(strip.expiry);
    const matches = [];
    const confirmedMakers = new Set();
    for (const entry of [...exact, ...lookalikes]) {
      const name = Boolean(label && (entry.labels.includes(label) || entry.brand === label ||
        oneEdit(label, entry.brand) && /^\p{L}+$/u.test(label) && /^\p{L}+$/u.test(entry.brand))) ||
        entry.products.some(product => productMatches(names, product));
      const partial = entry.products.some(product => names.some(word => product.includes(word))) ||
        letterCount(label) >= 3 && entry.labels.some(other => other.startsWith(label + " "));
      const maker = makers.some(word => entry.makers.has(word));
      const makerOnly = maker && (!letterCount(label) || !entry.brand && !entry.labels.some(letterCount));
      const sameBatch = exactSet.has(entry);
      const hasDates = expiry !== null && entry.expiry !== null;
      const conflict = hasDates && Math.abs(expiry - entry.expiry) > 1;
      const wrongMaker = makers.length && entry.makers.size && !maker;
      const wrongStrength = typedStrengths.size && entry.strengths.size &&
        (typedStrengths.size === entry.strengths.size
          ? [...typedStrengths].some(value => !entry.strengths.has(value))
          : [...typedStrengths].every(value => !entry.strengths.has(value)));
      const wrongForm = immediate && entry.modified ||
        typedForms.some(Boolean) && entry.forms.some(Boolean) && !typedForms.some((form, i) => form && entry.forms[i]);
      const decision = strip.decisions?.[rowKey(entry.row)];
      if (decision === "no" || (!decision && !sameBatch && !name && !maker && !partial)) continue;

      let state = "LOOK";
      if (decision === "yes" || sameBatch && !conflict && !wrongMaker && !wrongStrength && !wrongForm &&
          (name || (makerOnly && batch.length > 4))) {
        state = entry.row.k === "fake" ? "FAKE" : "FAILED";
        if (decision !== "yes" && !makers.length && entry.makers.size) confirmedMakers.add(entry);
      }
      matches.push({
        row: entry.row, state, batch: sameBatch ? "exact" : "similar",
        name: name && !wrongStrength && !wrongForm, maker, expiry: hasDates ? (conflict ? "different" : "close") : "missing",
        // Consumers can name the specific disagreement without repeating the matching rules.
        conflicts: { name: !name, maker: Boolean(wrongMaker), strength: Boolean(wrongStrength), form: Boolean(wrongForm) },
      });
    }
    const makersToCompare = [...confirmedMakers];
    if (makersToCompare.some(a => makersToCompare.some(b => ![...a.makers].some(word => b.makers.has(word))))) {
      for (const match of matches) {
        if (makersToCompare.some(entry => entry.row === match.row)) {
          match.state = "LOOK";
          match.conflicts.makers = true;
        }
      }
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
      const previous = check(strip, before);
      const urgent = verdict => rank[verdict.state] >= rank.FAILED && verdict.rows.some(danger);
      if (rank[result.state] > rank[previous.state] || urgent(result) && !urgent(previous)) changed.push({ strip, ...result });
    }
    return changed;
  }

  const api = { clean, look, words, buildIndex, check, changes, monthNumber, rowKey, rank, danger, unpack };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BadBatch = Object.assign(root.BadBatch || {}, api);
})(typeof self === "object" ? self : globalThis);
