// Sepolia RPC access: a starknet.js provider on the first node that answers with the Sepolia
// chain id, plus raw JSON-RPC for the unsigned pre-flight simulation.
import { RpcProvider, num, transaction } from "starknet";
import { RPCS, SEPOLIA } from "./config.js";

let picked = null;
const timeoutSignal = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);

/** Returns { provider, url } for a node that says it is Sepolia. Throws if none does. */
export async function sepoliaProvider() {
  if (picked) return picked;
  let last;
  for (const url of RPCS) {
    try {
      const provider = new RpcProvider({ nodeUrl: url });
      const chain = await Promise.race([
        provider.getChainId(),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000)),
      ]);
      if (BigInt(chain) !== BigInt(SEPOLIA)) { last = new Error(`${url} is not a Sepolia node`); continue; }
      picked = { provider, url };
      return picked;
    } catch (e) { last = e; }
  }
  throw new Error("No Sepolia node answered. Public nodes get busy; try again in a minute." + (last ? ` (${last.message})` : ""));
}

let rid = 0;
export async function rawRpc(url, method, params) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rid, method, params }),
    signal: timeoutSignal(8000),
  });
  if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message + (j.error.data ? `: ${typeof j.error.data === "string" ? j.error.data : JSON.stringify(j.error.data)}` : ""));
  return j.result;
}

/**
 * Runs `calls` from `address` without a signature (SKIP_VALIDATE, SKIP_FEE_CHARGE): proves the
 * upgrade would execute, including the on-chain check of the key-possession proof, before the
 * wallet is asked to sign anything. Returns { ok, reason, l2Gas }.
 */
export async function simulateUnsigned(address, calls) {
  const { provider, url } = await sepoliaProvider();
  const nonce = await provider.getNonceForAddress(address, "latest");
  const tx = {
    type: "INVOKE",
    version: "0x3",
    sender_address: num.toHex(address),
    calldata: transaction.getExecuteCalldata(calls, "1").map((x) => num.toHex(x)),
    signature: [],
    nonce: num.toHex(nonce),
    resource_bounds: {
      l1_gas: { max_amount: "0x0", max_price_per_unit: "0x0" },
      l1_data_gas: { max_amount: "0x10000", max_price_per_unit: "0x0" },
      l2_gas: { max_amount: num.toHex(1_000_000_000n), max_price_per_unit: "0x0" },
    },
    tip: "0x0",
    paymaster_data: [],
    account_deployment_data: [],
    nonce_data_availability_mode: "L1",
    fee_data_availability_mode: "L1",
  };
  const [sim] = await rawRpc(url, "starknet_simulateTransactions", ["latest", [tx], ["SKIP_VALIDATE", "SKIP_FEE_CHARGE"]]);
  if (!sim) throw new Error("Empty simulation response");
  const trace = sim.transaction_trace || {};
  const reason = trace.execute_invocation?.revert_reason;
  const l2Gas = sim.fee_estimation?.l2_gas_consumed ? BigInt(sim.fee_estimation.l2_gas_consumed) : null;
  return { ok: !reason, reason: reason || null, l2Gas, fee: sim.fee_estimation || null };
}
