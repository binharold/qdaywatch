// Offline checks (no network): `npm test`.
// Expected keys are read from Starknet Sepolia, not from this code: they are what the public demo
// account 0x343e3df5…c0db of starknet-pq-account stores on-chain for its published demo words.
import assert from "node:assert/strict";
import { ec, num } from "starknet";
import { falcon512, hashToMessage, signHash, signatureFelts } from "../src/falcon.js";
import { deriveKeys, newMnemonic, normalizeMnemonic } from "../src/keys.js";
import { hybridSignature, inspectAccount, migrationCalls, registrationHash, toWalletCalls } from "../src/kit.js";
import { MAINNET, MIGRATABLE_CLASS, SEPOLIA, VERIFIER_CLASS } from "../src/config.js";
import { connectWallet, stillSepolia } from "../src/wallets.js";

const DEMO_WORDS = "clip west volume icon sibling act dirt easily magnet fuel rigid robust lunar pause deer crisp reunion slogan wrist choice wisdom scene blossom salt";
const CHAIN_ECDSA = "0xc115d67954e8b77d77c86c069e3522752e6633a27ae957895dcf8db381d9a6";
const CHAIN_FALCON_FIRST = "0x1002af6cdc13cd3e6d71012625ee5490109a3ab401f140e5919ec48794b99b6";
const CHAIN_FALCON_LAST = "0xa3a8d65d111c64422a476719f8d";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok ", name); };
const ta = async (name, fn) => { await fn(); n++; console.log("ok ", name); };

const keys = deriveKeys(DEMO_WORDS);
t("demo words give the on-chain ECDSA key", () => assert.equal(keys.ecdsaPublicKey, CHAIN_ECDSA));
t("demo words give the on-chain Falcon-512 key (29 felts)", () => {
  assert.equal(keys.falconFelts.length, 29);
  assert.equal(keys.falconFelts[0], CHAIN_FALCON_FIRST);
  assert.equal(keys.falconFelts[28], CHAIN_FALCON_LAST);
});
t("derivation is deterministic", () => assert.deepEqual(deriveKeys(DEMO_WORDS).falconFelts, keys.falconFelts));
t("mnemonic normalisation", () => {
  assert.equal(normalizeMnemonic("  " + DEMO_WORDS.toUpperCase().replace(/ /g, "\n  ") + " "), DEMO_WORDS);
  assert.equal(normalizeMnemonic(DEMO_WORDS.replace("clip", "clap")), null);
  assert.equal(normalizeMnemonic(""), null);
});
t("fresh mnemonics are 24 valid words and differ", () => {
  const a = newMnemonic(), b = newMnemonic();
  assert.equal(a.split(" ").length, 24);
  assert.ok(normalizeMnemonic(a));
  assert.notEqual(a, b);
});

const h = 0x1234abcdn;
t("Falcon signature verifies with noble and maps to 60 felts", () => {
  const sig = signHash(h, keys.falconSecretKey);
  assert.ok(falcon512.verify(sig, hashToMessage(h), keys.falconPublicKey));
  const felts = signatureFelts(sig, keys.falconPublicKey);
  assert.equal(felts.length, 60);
  assert.ok(felts.every((f) => f >= 0n && f < 2n ** 251n));
});
t("hybrid signature: [r, s] verifies on the STARK curve, then 60 Falcon felts", () => {
  const sig = hybridSignature(h, keys);
  assert.equal(sig.length, 62);
  assert.ok(ec.starkCurve.verify(new ec.starkCurve.Signature(BigInt(sig[0]), BigInt(sig[1])), num.toHex(h), ec.starkCurve.getPublicKey(keys.ecdsaPrivateKey)));
  assert.equal(hybridSignature(h, keys, { withFalcon: false }).length, 2);
});
t("registration hash is fixed for fixed keys", () => {
  assert.equal(registrationHash(keys.ecdsaPublicKey, keys.falconFelts), registrationHash(CHAIN_ECDSA, keys.falconFelts));
  assert.notEqual(registrationHash(keys.ecdsaPublicKey, keys.falconFelts), registrationHash("0x1", keys.falconFelts));
});

const base = { address: "0x123", migratable: true, needs: [], drops: [], reason: "" };
t("Argent: one self-call upgrade(class, MigrationData)", () => {
  const [c, ...rest] = migrationCalls({ ...base, kind: "argent" }, keys);
  assert.equal(rest.length, 0);
  assert.equal(c.entrypoint, "upgrade");
  assert.equal(BigInt(c.calldata[0]), BigInt(MIGRATABLE_CLASS));
  // data = [ecdsa, 29, falcon x29, verifier, 62, proof x62] = 95 felts, after [class, len]
  assert.equal(Number(c.calldata[1]), 95);
  assert.equal(c.calldata.length, 97);
  assert.equal(BigInt(c.calldata[2]), BigInt(keys.ecdsaPublicKey));
  assert.equal(BigInt(c.calldata[2 + 1 + 1 + 29]), BigInt(VERIFIER_CLASS));
});
t("Braavos / OpenZeppelin: [upgrade(class), migrate(...)]", () => {
  for (const kind of ["braavos", "openzeppelin"]) {
    const calls = migrationCalls({ ...base, kind }, keys);
    assert.deepEqual(calls.map((c) => c.entrypoint), ["upgrade", "migrate"]);
    assert.deepEqual(calls[0].calldata.map(BigInt), [BigInt(MIGRATABLE_CLASS)]);
    assert.equal(calls[1].calldata.length, 95);
  }
});
t("refuses unmigratable accounts and unaccepted dropped protections", () => {
  assert.throws(() => migrationCalls({ ...base, kind: "braavos", migratable: false, reason: "multisig" }, keys), /multisig/);
  assert.throws(() => migrationCalls({ ...base, kind: "argent", drops: ["guardian"] }, keys), /guardian/);
  assert.equal(migrationCalls({ ...base, kind: "argent", drops: ["guardian"] }, keys, { acceptDroppedProtections: true }).length, 1);
});
t("wallet API call form uses hex strings", () => {
  const w = toWalletCalls(migrationCalls({ ...base, kind: "braavos" }, keys));
  assert.deepEqual(Object.keys(w[0]), ["contract_address", "entry_point", "calldata"]);
  assert.ok(w.every((c) => c.calldata.every((x) => /^0x[0-9a-f]+$/.test(x))));
});

await ta("connectWallet re-reads account address after switching from Mainnet to Sepolia", async () => {
  let chain = MAINNET;
  const wallet = {
    prepare: async () => {},
    request: async ({ type }) => {
      if (type === "wallet_requestAccounts") return [chain === MAINNET ? "0x1111" : "0x2222"];
      if (type === "wallet_requestChainId") return chain;
      if (type === "wallet_switchStarknetChain") { chain = SEPOLIA; return true; }
      throw new Error(`unexpected ${type}`);
    },
  };
  const res = await connectWallet(wallet);
  assert.equal(res.onSepolia, true);
  assert.equal(res.address, "0x2222");
});

await ta("connectWallet and stillSepolia accept SN_SEPOLIA short-string chain ID", async () => {
  const wallet = {
    prepare: async () => {},
    request: async ({ type }) => {
      if (type === "wallet_requestAccounts") return ["0xabc"];
      if (type === "wallet_requestChainId") return "SN_SEPOLIA";
      throw new Error(`unexpected ${type}`);
    },
  };
  const res = await connectWallet(wallet);
  assert.equal(res.onSepolia, true);
  assert.equal(await stillSepolia(wallet, "0x0abc"), true);
});

await ta("inspectAccount rejects truncated Braavos get_signers response", async () => {
  const fakeProvider = {
    getClassHashAt: async () => "0x999",
    getClassByHash: async () => ({
      sierra_program: ["0x1"],
      abi: [
        { type: "function", name: "get_signers", inputs: [] },
        { type: "function", name: "get_multisig_threshold", inputs: [] },
        { type: "function", name: "upgrade", inputs: [{ name: "upgrade_to" }] },
      ],
    }),
    callContract: async ({ entrypoint }) => {
      if (entrypoint === "get_version") return ["0x3030312e3030322e303030"];
      if (entrypoint === "get_signers") return ["0x1", "0xdeadbeef"]; // truncated: missing secp256r1 & webauthn counts
      if (entrypoint === "get_multisig_threshold") return ["0x0"];
      return ["0x0"];
    },
  };
  const info = await inspectAccount(fakeProvider, "0x123");
  assert.equal(info.migratable, false);
  assert.match(info.reason, /signer list/i);
});

console.log(`\n${n} checks passed`);
