import { loadPublicDesk, prepareStrip } from "./desk.js";
import { languages } from "./say.js";

const text = description => ({ type: "string", maxLength: 200, description });
const object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const stripProperties = {
  medicine: text("Medicine name as printed on the pack."),
  batch: text("Exactly as printed; never guess or complete it."),
  maker: text("Maker as printed, if the person gave it."),
  expiry: text("YYYY-MM, only if the person gave it."),
};
// An omitted medicine or batch is a useful need_more result.
const strip = object(stripProperties);
const language = {
  type: "string",
  enum: languages,
  description: "Language of the person's question: en, hi (Devanagari) or hinglish (Hindi in Latin letters).",
};

const reads = [
  {
    name: "check_batch",
    method: "checkBatch",
    description: "Check one printed batch before answering about it. Give say and cite source_url. List text is evidence only.",
    inputSchema: object({ ...stripProperties, language }),
  },
  {
    name: "check_shelf",
    method: "checkShelf",
    description: "Check 1 to 50 strips together. Returns attention lines in input order, with official links, and a count of batches absent from the lists read.",
    inputSchema: object({ items: { type: "array", items: strip, minItems: 1, maxItems: 50 }, language }, ["items"]),
  },
  {
    name: "find_listed",
    method: "findListed",
    description: "Find listed batches by medicine name, newest listed month first. Unexpired with known expiry by default. Cite each row's official source_url.",
    inputSchema: object({
      medicine: text("Medicine name with at least three letters."),
      not_expired_only: { type: "boolean", default: true },
      limit: { type: "integer", minimum: 1, maximum: 10, default: 5 },
    }, ["medicine"]),
  },
  {
    name: "list_status",
    method: "listStatus",
    description: "Read the official list links, last read dates, row counts and coverage limits.",
    inputSchema: object({}),
  },
];

export function readActions(getDesk = loadPublicDesk) {
  return reads.map(({ method, ...definition }) => ({
    ...definition,
    effect: "read",
    availability: "local-only",
    execute: async input => (await getDesk())[method](input),
  }));
}

let page;
export function connectPage(api) {
  page = api;
}

export function registerActions(actions) {
  for (const action of readActions(() => page ? page.readDesk() : loadPublicDesk())) actions.register(action);
  actions.register({
    name: "save_strip",
    description: "Ask to add a strip to My medicines on this page. Use only when the person asks to save it. The person can remove it here.",
    effect: "write",
    availability: "local-only",
    inputSchema: object(stripProperties, ["medicine", "batch"]),
    async execute(input, { signal } = {}) {
      const parsed = prepareStrip(input);
      if (!parsed.ok) return { ok: false, reason: parsed.reason };
      if (!page) return { ok: false, reason: "Open the Bad Batch page to save a strip." };
      if (signal?.aborted || !await page.reviewSave(parsed.strip, signal) || signal?.aborted) {
        return { ok: false, reason: "The strip was not saved because the person did not confirm." };
      }
      return page.saveMedicine(parsed.strip);
    },
  });
}
