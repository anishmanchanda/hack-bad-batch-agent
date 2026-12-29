// Localize the embedded controls without changing the vendored runtime or translating chat content.
const hindi = new Map(Object.entries({
  "Bad Batch Assistant": "बैड बैच सहायक",
  "API key required": "एपीआई कुंजी चाहिए",
  "LLM configured — awaiting verification": "एआई सेट है, पुष्टि बाकी है",
  "⚙ Developer": "⚙ डेवलपर",
  "Show the technical execution trace": "तकनीकी गतिविधि देखें",
  "Send": "भेजें",
  "Update": "निर्देश भेजें",
  "New chat": "नई बातचीत",
  "Type a request…": "अपना सवाल लिखें…",
  "Add guidance while the agents work…": "सहायक के काम के दौरान और जानकारी दें…",
  "Clear conversation history": "बातचीत का इतिहास मिटाएँ",
  "Agents working for you": "आपकी मदद कर रहे एजेंट",
  "Ready when you are.": "आपका सवाल पूछने के लिए तैयार हैं।",
  "Saved setup": "सेव की गई सेटिंग",
  "Don't have an API key?": "एपीआई कुंजी नहीं है?",
  "An API key is a private code from an AI provider. It lets this page use that provider for you; it is not your password.": "एपीआई कुंजी एआई प्रदाता से मिलने वाला निजी कोड है। इससे यह पेज आपके लिए उस प्रदाता का इस्तेमाल कर सकता है। इसे अपने पासवर्ड से अलग रखें।",
  "What is an API key and how do I get one?": "एपीआई कुंजी क्या है और यह कैसे मिलेगी?",
  "Choose a provider below and create a key. Its recommended settings will be filled in for you.": "नीचे कोई प्रदाता चुनें और कुंजी बनाएँ। उसकी सुझाई गई सेटिंग अपने आप भर जाएँगी।",
  "Free tiers have usage limits and may vary by region. Other providers may require billing.": "मुफ़्त इस्तेमाल की सीमा अलग-अलग क्षेत्रों में बदल सकती है। कुछ प्रदाताओं के लिए भुगतान की जानकारी देनी पड़ सकती है।",
  "Free tier": "मुफ़्त विकल्प",
  "Billing may be required": "भुगतान की जानकारी की ज़रूरत हो सकती है",
  "API key": "एपीआई कुंजी",
  "Paste your API key": "अपनी एपीआई कुंजी पेस्ट करें",
  "Manage this key on OpenRouter": "OpenRouter पर यह कुंजी सँभालें",
  "Manage this key on Otari": "Otari पर यह कुंजी सँभालें",
  "See what it spends, set a spending limit, or revoke it.": "खर्च देखें, उसकी सीमा तय करें या कुंजी रद्द करें।",
  "See what it spends, or revoke it.": "खर्च देखें या कुंजी रद्द करें।",
  "Save and start": "सेव करके शुरू करें",
  "or": "या",
  "Connect with Otari (US)": "Otari (US) से जुड़ें",
  "Connect with Otari (EU)": "Otari (EU) से जुड़ें",
  "Connect with OpenRouter": "OpenRouter से जुड़ें",
  "Connect with Otari: pick the region your Otari account is in, sign in to otari.ai and approve a key for this site, with nothing to copy. You choose its spending limit and when it expires.": "अपने Otari खाते का क्षेत्र चुनें, otari.ai में साइन इन करें और इस वेबसाइट के लिए कुंजी की अनुमति दें। आप खर्च की सीमा और कुंजी की समाप्ति तय कर सकते हैं।",
  "Connect with OpenRouter: sign in and approve a key for this site, with nothing to copy. It uses a free model, which has a daily limit.": "OpenRouter में साइन इन करें और इस वेबसाइट के लिए कुंजी की अनुमति दें। मुफ़्त मॉडल के इस्तेमाल की दैनिक सीमा है।",
  "Advanced settings (optional)": "अतिरिक्त सेटिंग (वैकल्पिक)",
  "Setup name (optional)": "सेटिंग का नाम (वैकल्पिक)",
  "Local model, Google AI Studio, Groq": "स्थानीय मॉडल, Google AI Studio, Groq",
  "New setup": "नई सेटिंग",
  "To start, connect an AI provider. In ⚙ AI model settings, select Connect with Otari (US or EU) or Connect with OpenRouter. Or choose a provider, create a key on its site, paste it into the API key field and select Save and start. Your key is saved in this browser.": "शुरू करने के लिए एआई मॉडल सेटिंग खोलें और Otari (US या EU) या OpenRouter से जुड़ें। आप किसी प्रदाता की वेबसाइट पर कुंजी बनाकर उसे एपीआई कुंजी वाले खाने में डाल सकते हैं और सेव करके शुरू कर सकते हैं। कुंजी इसी ब्राउज़र में सेव होती है।",
  "To start, add an AI provider key. In ⚙ AI model settings, choose a provider, create a key on its site, and paste it into the API key field. Then select Save and start. Your key is saved in this browser.": "शुरू करने के लिए एआई मॉडल सेटिंग में प्रदाता चुनें। उसकी वेबसाइट पर कुंजी बनाकर उसे एपीआई कुंजी वाले खाने में डालें और सेव करके शुरू करें। कुंजी इसी ब्राउज़र में सेव होती है।",
  "Model (optional)": "मॉडल (वैकल्पिक)",
  "Enter a model your provider supports": "अपने प्रदाता का कोई उपलब्ध मॉडल लिखें",
  "Uses this site's model": "इस वेबसाइट का मॉडल इस्तेमाल होगा",
  "Provider URL (optional)": "प्रदाता का यूआरएल (वैकल्पिक)",
  "Uses the configured default": "पहले से चुना पता इस्तेमाल होगा",
  "Save setup": "सेटिंग सेव करें",
  "Delete setup": "सेटिंग हटाएँ",
  "API key is required. Paste your key above to continue.": "आगे बढ़ने के लिए अपनी एपीआई कुंजी ऊपर पेस्ट करें।",
  "Your browser sends your key directly to the Provider URL above.": "ब्राउज़र आपकी कुंजी सीधे ऊपर दिए गए प्रदाता के पते पर भेजता है।",
  "Review the strip details before saving. List checks run immediately.": "स्ट्रिप सेव करने से पहले आप उसकी जानकारी देखकर पुष्टि करते हैं। सूचियों की जाँच सीधे होती है।",
  "5 website actions connected": "वेबसाइट की 5 सुविधाएँ जुड़ी हैं",
  "Actions: check batch, check shelf, find listed, list status, save strip.": "सुविधाएँ: बैच जाँचें, कई स्ट्रिप जाँचें, सूची में ढूँढें, स्रोत देखें, स्ट्रिप सेव करें।",
}));

const english = new Map([...hindi].map(([key, value]) => [value, key]));
const attributes = ["placeholder", "title"];
const runtimeReviewNote = "You confirm actions that cannot be undone before they run. Other actions run right away.";
const reviewNote = "Review the strip details before saving. List checks run immediately.";

export function localizeAssistant(root) {
  const areas = root.querySelectorAll(
    '[data-ns-slot="header"], [data-ns-slot="settings"], .ns-inputbar, .ns-action-status, .ns-agents h3');
  const observer = new MutationObserver(update);

  function update() {
    observer.disconnect();
    const language = document.documentElement.lang;
    const dictionary = language === "hi" ? hindi : english;
    for (const area of areas) {
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        if (text.parentElement?.matches("option") && text.parentElement.value) continue;
        const original = text.data.trim();
        const label = original === runtimeReviewNote ? reviewNote : original;
        const translated = dictionary.get(label) ?? label;
        if (translated !== original) text.data = text.data.replace(original, translated);
      }
      for (const element of area.querySelectorAll("[placeholder], [title]")) {
        for (const attribute of attributes) {
          const translated = dictionary.get(element.getAttribute(attribute));
          if (translated) element.setAttribute(attribute, translated);
        }
      }
      observer.observe(area, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes,
      });
    }
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  update();
}
