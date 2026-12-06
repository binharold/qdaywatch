// Read-only JSON-RPC relay for the scanner.
// Why it exists: the browser can call public Starknet nodes directly, but those nodes
// rate-limit. This relay tries several nodes server-side and lets you add a private,
// keyed node through the STARKNET_RPC_URL environment variable without exposing the key.

const PUBLIC_NODES = [
  "https://starknet-rpc.publicnode.com",
  "https://api.zan.top/public/starknet-mainnet",
  "https://starknet.api.onfinality.io/public",
];

// Only the read calls the scanner makes. Anything else is refused, so this is not an open relay.
const ALLOWED = new Set([
  "starknet_getClassHashAt",
  "starknet_getClass",
  "starknet_getNonce",
  "starknet_call",
  "starknet_blockNumber",
]);

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const refusing = (msg) => /too many|rate.?limit|api key|quota|upgrade/i.test(msg || "");

export default async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const text = await req.text();
  if (text.length > 4096) return json({ error: "request too large" }, 413);

  let call;
  try {
    call = JSON.parse(text);
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  if (!call || Array.isArray(call) || !ALLOWED.has(call.method) || !Array.isArray(call.params)) {
    return json({ error: "method not allowed" }, 403);
  }

  const nodes = [process.env.STARKNET_RPC_URL, ...PUBLIC_NODES].filter(Boolean);
  const body = JSON.stringify({ jsonrpc: "2.0", id: call.id ?? 1, method: call.method, params: call.params });

  for (const node of nodes) {
    try {
      const res = await fetch(node, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const answer = await res.json();
      if (answer.error && refusing(answer.error.message)) continue; // the node is refusing, not the chain
      return json(answer);
    } catch {
      // network error or timeout: try the next node
    }
  }
  return json({ error: "no Starknet node answered" }, 502);
};

export const config = { path: "/api/rpc" };
