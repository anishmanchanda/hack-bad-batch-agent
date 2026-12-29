import { localizeAssistant } from "./assistant-language.js";
import { page } from "./app.js";
import { readActions } from "./site-actions.js";

const example = { medicine: "Telma Beta 50", batch: "GLB26001" };
const { execute: checkBatch } = readActions(page.readDesk).find(action => action.name === "check_batch");

function setText(element, key) {
  element.dataset.text = key;
  element.textContent = BadBatchText[document.documentElement.lang][key];
}

async function showExample(announce = false) {
  const button = document.getElementById("try-call");
  const status = document.getElementById("call-status");
  button.disabled = true;
  status.hidden = true;
  try {
    const answer = await checkBatch(example);
    document.getElementById("call-response").textContent = JSON.stringify(answer, null, 2);
    if (announce) {
      setText(status, "callUpdated");
      status.hidden = false;
    }
  } finally {
    button.disabled = false;
  }
}

export function needsKey(engine) {
  return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === "demo");
}

async function startAssistant() {
  const status = document.getElementById("assistant-status");
  const base = new URL("./", import.meta.url);
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", {
      originUrl: base.href,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href,
    });
    const greeting = document.querySelector("#ns-msgs .ns-msg.bot");
    // The runtime replaces the greeting after it connects a key.
    if (greeting) setText(greeting, needsKey(engine) ? "assistantSetup" : "assistantGreeting");
    localizeAssistant(document.getElementById("agent-app"));
    status.hidden = true;
  } catch {
    setText(status, "assistantUnavailable");
  }
}

document.getElementById("try-call").addEventListener("click", () => void showExample(true));
void showExample();
void startAssistant();
