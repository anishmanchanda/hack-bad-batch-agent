const NETWORK_ADDRESS = "https://anishmanchanda.github.io/hack-bad-batch-agent/bad_batch";
const stock = [
  { medicine: "Coldrif Syrup", batch: "SR-13" },
  { medicine: "Amlodipine Tablets", batch: "T2506178" },
  { medicine: "Pantin", batch: "GT25648A" },
  { medicine: "Telmisartan", batch: "18250527" },
  { medicine: "Paracetamol", batch: "EXAMPLE-CHEM-01" },
  { medicine: "Cetirizine", batch: "EXAMPLE-CHEM-02" },
  { medicine: "Omeprazole", batch: "EXAMPLE-CHEM-03" },
  { medicine: "Ibuprofen", batch: "EXAMPLE-CHEM-04" },
];
const instructions = {
  failed: "Take off the shelf",
  reported_fake: "Take off the shelf",
  look_again: "Set aside and verify the pack",
  need_more: "Check the printed details",
};
class LoadError extends Error {}
let moduleRetry = 0;

function networkAddress() {
  const address = new URL(new URLSearchParams(location.search).get("site") ?? NETWORK_ADDRESS);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(address.hostname);
  if ((address.protocol !== "https:" && !(address.protocol === "http:" && loopback)) ||
      address.username || address.password || address.search || address.hash || !address.pathname.split("/").some(Boolean)) {
    throw new Error("The site address must be an HTTPS network address or a localhost network address.");
  }
  address.pathname = address.pathname.replace(/\/+$/, "");
  return address.href;
}

async function checkRemoteShelf(address) {
  const suffix = moduleRetry ? `?retry=${moduleRetry}` : "";
  let remote, transport;
  try {
    remote = await import(`../../runtime/remote.js${suffix}`);
    transport = await import(`../../runtime/action-transport.js${suffix}`);
  } catch (cause) {
    // Browsers remember failed imports by URL, including across button presses.
    moduleRetry++;
    throw new LoadError("Shop runtime unavailable", { cause });
  }
  const { RemoteRegistry } = remote;
  const { ActionBridgeClient, sameOriginAsset } = transport;
  const { folder, name } = RemoteRegistry.peerOf(address, location.origin);
  // The caller discovers the publisher and its bridge from the network address.
  const timeout = AbortSignal.timeout(20_000);
  const response = await fetch(`${folder}/agent-manifest.json`, { credentials: "omit", signal: timeout }).catch(cause => {
    throw new LoadError("Manifest unavailable", { cause });
  });
  if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
    throw new LoadError(`Manifest unavailable (${response.status})`);
  }
  if (!response.ok) throw new Error("Manifest unavailable");
  const manifest = await response.json();
  if (!manifest.networks?.some(network => network.name === name) ||
      manifest.actions?.version !== 1 || typeof manifest.actions.bridge !== "string" ||
      !manifest.actions.agentTools?.includes("check_shelf")) {
    throw new Error("This network does not publish check_shelf.");
  }
  const client = new ActionBridgeClient(sameOriginAsset(folder, manifest.actions.bridge), manifest.brand);
  const close = () => client.dispose();
  timeout.throwIfAborted();
  timeout.addEventListener("abort", close, { once: true });
  try {
    await client.connect();
    const catalog = await client.request("catalog");
    if (!catalog.some(action => action.name === "check_shelf" && action.effect === "read" && action.availability === "bridge")) {
      throw new Error("This origin cannot call check_shelf.");
    }
    return await client.request("execute", {
      name: "check_shelf", args: { items: stock }, requestId: crypto.randomUUID(),
    });
  } finally {
    timeout.removeEventListener("abort", close);
    close();
  }
}

const button = document.getElementById("check-stock");
const status = document.getElementById("stock-status");
const list = document.getElementById("stock");

async function checkRemoteShelfWithRetries(address) {
  for (const delay of [700, 1500]) {
    try {
      return await checkRemoteShelf(address);
    } catch (error) {
      if (!(error instanceof LoadError)) throw error;
      status.textContent = "Bad Batch did not load. Trying again…";
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return checkRemoteShelf(address);
}

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function render(answer) {
  const attention = new Map(answer?.attention.map(line => [line.position, line]));
  list.replaceChildren(...stock.map(({ medicine, batch }, index) => {
    const item = node("li", "");
    item.append(node("strong", `${medicine} · ${batch}`));
    if (!answer) return item;
    const result = attention.get(index + 1);
    item.dataset.verdict = result?.verdict ?? "not_on_lists";
    if (!result) {
      item.append(node("p", "Not on the lists read."));
      return item;
    }
    item.append(node("p", instructions[result.verdict] ?? "Review this pack"), node("p", result.say));
    const source = new URL(result.source_url);
    if (source.protocol === "https:") {
      const link = node("a", "Official list");
      link.href = source.href;
      item.append(link);
    }
    return item;
  }));
}

button.addEventListener("click", async () => {
  let address;
  try {
    address = networkAddress();
  } catch {
    status.textContent = "Use an HTTPS or localhost network address for site.";
    return;
  }
  button.disabled = true;
  render();
  status.textContent = "Checking stock with Bad Batch…";
  try {
    const answer = await checkRemoteShelfWithRetries(address);
    if (!answer.ok) {
      status.textContent = "Bad Batch could not check the stock against the official lists.";
      return;
    }
    render(answer);
    const removed = answer.attention.filter(line => ["failed", "reported_fake"].includes(line.verdict)).length;
    const review = answer.attention.length - removed;
    status.textContent = `${answer.counts.checked} checked. Take ${removed} off the shelf. Review ${review}. ` +
      `${answer.counts.not_on_lists} were absent from the lists read. Most batches are never tested.`;
  } catch (error) {
    status.textContent = error instanceof LoadError
      ? "Bad Batch did not load. Press Check stock to try again."
      : "Could not reach Bad Batch’s shared stock check at this address.";
  } finally {
    button.disabled = false;
  }
});

render();
status.textContent = "";
