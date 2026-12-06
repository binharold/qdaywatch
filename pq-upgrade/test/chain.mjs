// Read-only checks against Starknet Sepolia. Sends nothing and spends nothing.
//   node test/chain.mjs            (behind a proxy: NODE_USE_ENV_PROXY=1 node test/chain.mjs)
// 1. The public demo words of starknet-pq-account give the keys stored on its public demo account.
// 2. Real, not yet upgraded Ready (Argent), Braavos and OpenZeppelin accounts: inspectAccount, then
//    the upgrade transaction simulated without a signature must not revert.
// 3. A transfer from the public demo account, signed by this code with ECDSA + Falcon, passes
//    __validate__ in simulation; the same transfer signed with ECDSA only is rejected.
import { Account, CallData, cairo, num } from "starknet";
import { deriveKeys, newMnemonic } from "../src/keys.js";
import { HybridSigner, inspectAccount, migrationCalls, readHybridAccount } from "../src/kit.js";
import { rawRpc, sepoliaProvider, simulateUnsigned } from "../src/rpc.js";
import { STRK } from "../src/config.js";

const DEMO_WORDS = "clip west volume icon sibling act dirt easily magnet fuel rigid robust lunar pause deer crisp reunion slogan wrist choice wisdom scene blossom salt";
const DEMO_ACCOUNT = "0x343e3df576edca452f2cc6ac5247fc38a3641912f545e25468e3b7e7de1c0db";

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };

const { provider, url } = await sepoliaProvider();
console.log("node:", url);

// 1 ---------------------------------------------------------------------------------------------
const demoKeys = deriveKeys(DEMO_WORDS);
const demo = await readHybridAccount(provider, DEMO_ACCOUNT, demoKeys);
check(demo.hybrid && demo.registered, `public demo account is a registered hybrid account (${demo.classHash})`);
check(demo.ecdsaMatches, "ECDSA key derived from the demo words matches the chain");
check(demo.falconMatches, "Falcon-512 key derived from the demo words matches the chain");
console.log("      verifier:", demo.verifier, demo.verifierName);

// 2 ---------------------------------------------------------------------------------------------
const want = new Set((process.env.KINDS || "argent,braavos,openzeppelin").split(","));
const found = new Map();
const seen = new Set();
const latest = await provider.getBlockNumber();
for (let b = latest; b > latest - 400 && found.size < want.size; b--) {
  const block = await rawRpc(url, "starknet_getBlockWithTxs", [{ block_number: b }]);
  for (const tx of block.transactions) {
    if (tx.type !== "INVOKE" || !tx.sender_address || seen.has(tx.sender_address)) continue;
    seen.add(tx.sender_address);
    let info;
    try { info = await inspectAccount(provider, tx.sender_address); } catch { continue; }
    if (want.has(info.kind) && !found.has(info.kind) && info.migratable && info.drops.length === 0) {
      found.set(info.kind, info);
      console.log(`      found ${info.label} at ${info.address} (block ${b})`);
    }
    if (found.size === want.size) break;
  }
}
check(found.size === want.size, `found an upgradable account of each kind: ${[...found.keys()].join(", ")}`);

const freshKeys = deriveKeys(newMnemonic());
for (const [kind, info] of found) {
  const calls = migrationCalls(info, freshKeys);
  const sim = await simulateUnsigned(info.address, calls);
  check(sim.ok, `${info.label}: upgrade simulates without revert (${calls.length} call(s), L2 gas ${sim.l2Gas})${sim.reason ? "\n      " + sim.reason.slice(0, 600) : ""}`);
}

// A wrong proof must revert the whole upgrade (keys signed by someone else).
if (found.size) {
  const [, info] = [...found][0];
  const other = deriveKeys(newMnemonic());
  const calls = migrationCalls(info, { ...freshKeys, falconFelts: other.falconFelts });
  const sim = await simulateUnsigned(info.address, calls);
  check(!sim.ok, `${info.label}: upgrade with a proof that does not match the keys reverts`);
}

// 3 ---------------------------------------------------------------------------------------------
const transfer = { contractAddress: STRK, entrypoint: "transfer", calldata: CallData.compile({ recipient: DEMO_ACCOUNT, amount: cairo.uint256(1n) }) };
async function simulateSigned(withFalcon) {
  const acc = new Account({ provider, address: DEMO_ACCOUNT, signer: new HybridSigner(demoKeys, { withFalcon }) });
  const b = await provider.getBlockWithTxHashes("latest");
  const resourceBounds = {
    l1_gas: { max_amount: 0n, max_price_per_unit: BigInt(b.l1_gas_price.price_in_fri) * 2n },
    l1_data_gas: { max_amount: 5000n, max_price_per_unit: BigInt(b.l1_data_gas_price.price_in_fri) * 2n },
    l2_gas: { max_amount: 120_000_000n, max_price_per_unit: (BigInt(b.l2_gas_price.price_in_fri) * 3n) / 2n },
  };
  const { simulated_transactions: [sim] } = await acc.simulateTransaction([{ type: "INVOKE", payload: [transfer] }], { skipValidate: false, resourceBounds, tip: 0n });
  return sim;
}
try {
  const sim = await simulateSigned(true);
  const trace = sim.transaction_trace;
  const reason = trace.validate_invocation?.revert_reason || trace.execute_invocation?.revert_reason;
  check(!reason, `hybrid-signed transfer passes __validate__ and executes (L2 gas bound with overhead ${sim.resourceBounds?.l2_gas?.max_amount ?? "?"})${reason ? "\n      " + reason.slice(0, 400) : ""}`);
} catch (e) {
  check(false, "hybrid-signed transfer simulation: " + String(e.message || e).slice(0, 600));
}
try {
  const sim = await simulateSigned(false);
  const r = sim.transaction_trace.validate_invocation?.revert_reason;
  check(Boolean(r), "ECDSA-only transfer is rejected in __validate__" + (r ? "" : " (it was accepted!)"));
} catch (e) {
  check(/validat|signature|invalid/i.test(String(e.message || e)), "ECDSA-only transfer is rejected: " + String(e.message || e).split("\n").pop().slice(0, 200));
}

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
