const messages = {
  en: {
    failed: "This batch failed a quality test.",
    routineAdvice: "Show the pack to your chemist or doctor and ask for another batch before changing your treatment.",
    urgentAdvice: "Do not use any more of this pack and ask your chemist or doctor for a replacement today, with emergency medical help now if anyone who used it feels unwell.",
    reportedFake: "This batch was reported as fake.",
    nameConflict: (listed, advice, fake) => `This batch number is on the ${fake ? "fake" : "failed"} list for “${listed}”. If your pack says that, it is the ${fake ? "fake" : "failed"} batch: ${advice} If your pack is a different medicine, this entry is not about it.`,
    comparison({ batch, expiry, conflicts }) {
      const details = [batch === "exact" ? "the batch number matches" : "the batch number looks similar but differs"];
      if (conflicts.name) details.push("the medicine name or ingredients do not match");
      if (conflicts.maker) details.push("the maker differs");
      if (conflicts.strength) details.push("the strength differs");
      if (conflicts.form) details.push("the dosage form differs");
      if (conflicts.makers) details.push("the listing has matches from different makers and the pack’s maker is needed");
      if (expiry === "different") details.push("the expiry month differs");
      return `Compared with an official entry, ${details.join(", ")}.`;
    },
    lookAgain({ match, listed, batch, maker, urgent }) {
      const advice = urgent
        ? "Ask a chemist or doctor today to compare the pack’s batch number, medicine name, maker and expiry with the official entry before using more, and get emergency medical help now if anyone who used it feels unwell."
        : "Compare the batch number, medicine name, maker and expiry on the pack with the official entry.";
      return `${this.comparison(match)} The listed entry is “${listed}”, batch ${batch}${maker ? `, maker ${maker}` : ""}. ${advice}`;
    },
    notOnLists: month => `Not on the lists we have read${month ? `, up to ${month}` : ""}. Most batches are never tested, so this doesn't prove it is good.`,
    needMore: missing => `Please give the ${missing.join(" and ")} as printed on the pack.`,
    fields: { medicine: "medicine name", batch: "batch number" },
    fallback: "another medicine",
  },
  hi: {
    failed: "यह बैच सरकारी गुणवत्ता जाँच में फेल हुआ है।",
    routineAdvice: "पैकेट अपने केमिस्ट या डॉक्टर को दिखाएँ और इलाज बदलने से पहले दूसरा बैच माँगें।",
    urgentAdvice: "इस पैकेट की दवा और इस्तेमाल न करें। आज ही केमिस्ट या डॉक्टर से दूसरी माँगें। जिसने यह ली हो और तबीयत ठीक न लगे, तो तुरंत इमरजेंसी मदद लें।",
    reportedFake: "इस बैच की नकली होने की रिपोर्ट है।",
    nameConflict: (listed, advice, fake) => `यह बैच नंबर ${fake ? "नकली" : "फेल"} सूची में “${listed}” के लिए दर्ज है। अगर आपके पैकेट पर यही नाम है, तो यह वही ${fake ? "नकली" : "फेल"} बैच है: ${advice} अगर दवा अलग है, तो यह जानकारी आपके पैकेट के बारे में नहीं है।`,
    lookAgain({ listed, batch, maker, urgent }) {
      const advice = "पैकेट पर छपा बैच नंबर, दवा का नाम, कंपनी और एक्सपायरी इससे मिलाएँ।";
      const extra = urgent ? " मिलाने से पहले यह दवा न लें, और तबीयत ठीक न लगे तो तुरंत इमरजेंसी मदद लें।" : "";
      return `सूची में इससे मिलती-जुलती एक प्रविष्टि है: “${listed}”, बैच ${batch}${maker ? `, कंपनी ${maker}` : ""}। ${advice}${extra}`;
    },
    notOnLists: month => `यह बैच हमारी पढ़ी हुई सूचियों में नहीं है${month ? ` (${month} तक)` : ""}। ज़्यादातर बैचों की जाँच कभी होती ही नहीं, इसलिए इससे यह साबित नहीं होता कि दवा ठीक है।`,
    needMore: missing => `पैकेट पर छपा ${missing.join(" और ")} बताएँ।`,
    fields: { medicine: "दवा का नाम", batch: "बैच नंबर" },
    fallback: "दूसरी दवा",
  },
  hinglish: {
    failed: "Yeh batch sarkari quality test mein fail hua hai.",
    routineAdvice: "Pack apne chemist ya doctor ko dikhayein aur ilaaj badalne se pehle doosra batch maangein.",
    urgentAdvice: "Is pack ki dawai aur istemal na karein. Aaj hi chemist ya doctor se doosri maangein. Jisne yeh li ho aur tabiyat theek na lage, to turant emergency madad lein.",
    reportedFake: "Is batch ke nakli hone ki report hai.",
    nameConflict: (listed, advice, fake) => `Yeh batch number ${fake ? "nakli" : "fail"} list mein “${listed}” ke liye darj hai. Agar aapke pack par yahi naam hai, to yeh wahi ${fake ? "nakli" : "fail"} batch hai: ${advice} Agar dawai alag hai, to yeh jaankari aapke pack ke baare mein nahi hai.`,
    lookAgain({ listed, batch, maker, urgent }) {
      const advice = "Pack par chhapa batch number, dawai ka naam, company aur expiry isse milayein.";
      const extra = urgent ? " Milane se pehle yeh dawai na lein, aur tabiyat theek na lage to turant emergency madad lein." : "";
      return `List mein isse milti-julti ek entry hai: “${listed}”, batch ${batch}${maker ? `, company ${maker}` : ""}. ${advice}${extra}`;
    },
    notOnLists: month => `Yeh batch hamari padhi hui lists mein nahi hai${month ? ` (${month} tak)` : ""}. Zyadatar batches ki jaanch kabhi hoti hi nahi, isliye isse yeh saabit nahi hota ki dawai theek hai.`,
    needMore: missing => `Pack par chhapa ${missing.join(" aur ")} batayein.`,
    fields: { medicine: "dawai ka naam", batch: "batch number" },
    fallback: "doosri dawai",
  },
};

export const languages = Object.freeze(Object.keys(messages));

function spokenListText(value, listText) {
  if (typeof value !== "string") return "";
  // Preserve word boundaries for the directive check, including across line breaks.
  const line = value.replace(/[\s\u0085]+/gu, " ");
  if (!listText(line)) return "";
  const text = listText(line.replace(/\p{Quotation_Mark}/gu, "")).replace(/\s+/gu, " ");
  const chars = [...text];
  const prefix = chars.slice(0, 91).join("");
  const bounded = chars.length <= 90 ? text : prefix.slice(0, Math.max(0, prefix.lastIndexOf(" ")));
  return /[\p{L}\p{N}]/u.test(bounded) ? bounded : "";
}

export function sayFor(verdict, language, { match, urgent, missing, month, listText }) {
  const words = messages[language];
  const advice = urgent ? words.urgentAdvice : words.routineAdvice;
  if (verdict === "failed") return `${words.failed} ${advice}`;
  if (verdict === "reported_fake") return `${words.reportedFake} ${words.urgentAdvice}`;
  if (verdict === "need_more") return words.needMore(missing.map(field => words.fields[field]));
  if (verdict === "not_on_lists") return words.notOnLists(month);

  const { row, conflicts, expiry } = match;
  const listedText = value => spokenListText(value, listText) || words.fallback;
  const listed = listedText(row.p);
  const nameOnly = conflicts.name && Object.entries(conflicts).every(([field, conflict]) => field === "name" || !conflict);
  if (match.batch === "exact" && nameOnly && expiry !== "different") {
    return words.nameConflict(listed, advice, row.k === "fake");
  }
  const batch = listedText(row.b);
  const maker = typeof row.m === "string" && row.m.trim() ? listedText(row.m) : "";
  return words.lookAgain({ match, listed, batch, maker, urgent });
}
