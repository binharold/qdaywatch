// In-place migration of an existing Starknet account to the hybrid ECDSA + Falcon-512 account.
// Adapted from starknet-pq-account signer/pq_account_kit.mjs (MIT License,
// Copyright (c) 2026 starknet-pq-account contributors). EXPERIMENTAL, UNAUDITED, TESTNET ONLY.
import { Signer, ec, hash, num, shortString } from "starknet";
import { signHash, signatureFelts } from "./falcon.js";
import { MIGRATABLE_CLASS, SHAKE_VERIFIERS, VERIFIER_CLASS } from "./config.js";

export const REGISTER_DOMAIN = "starknet-pq-register-v1";
const hex = (x) => num.toHex(x);

/** Message of the key-possession proof, same as `registration_hash` in migratable.cairo. */
export function registrationHash(ecdsaPublicKey, falconFelts) {
  return hash.computePoseidonHashOnElements([shortString.encodeShortString(REGISTER_DOMAIN), ecdsaPublicKey, ...falconFelts]);
}

/** [r, s, falcon x60]: STARK-curve ECDSA and Falcon-512 (SHAKE-256) over the same hash. */
export function hybridSignature(msgHash, keys, { withFalcon = true } = {}) {
  const e = ec.starkCurve.sign(hex(msgHash), keys.ecdsaPrivateKey);
  const sig = [hex(e.r), hex(e.s)];
  if (!withFalcon) return sig;
  const falcon = signatureFelts(signHash(BigInt(msgHash), keys.falconSecretKey), keys.falconPublicKey);
  return [...sig, ...falcon.map(hex)];
}

/** starknet.js signer that produces the hybrid signature (or, for the attack demo, ECDSA only). */
export class HybridSigner extends Signer {
  constructor(keys, opts = {}) { super(keys.ecdsaPrivateKey); this.keys = keys; this.opts = opts; }
  async signRaw(msgHash) { return hybridSignature(msgHash, this.keys, this.opts); }
}

/** Serialized MigrationData / migrate() arguments, with the proof signed by both new keys. */
export function migrationArgs(keys, verifierClass = VERIFIER_CLASS) {
  const proof = hybridSignature(registrationHash(keys.ecdsaPublicKey, keys.falconFelts), keys);
  return [keys.ecdsaPublicKey, hex(keys.falconFelts.length), ...keys.falconFelts, verifierClass, hex(proof.length), ...proof];
}

/**
 * The calls the wallet signs with the account's CURRENT key, in starknet.js Call form.
 * Argent / Ready: one self-call upgrade(class, data); Argent library-calls perform_upgrade
 * (0.4+) or execute_after_upgrade (0.3.x). Braavos and OpenZeppelin: [upgrade, migrate].
 */
export function migrationCalls(info, keys, { acceptDroppedProtections = false } = {}) {
  if (!info.migratable) throw new Error(`This account cannot be upgraded here: ${info.reason}`);
  if (info.drops.length && !acceptDroppedProtections) throw new Error(`The upgrade removes: ${info.drops.join("; ")}.`);
  const args = migrationArgs(keys);
  if (info.kind === "argent") {
    return [{ contractAddress: info.address, entrypoint: "upgrade", calldata: [MIGRATABLE_CLASS, hex(args.length), ...args] }];
  }
  return [
    { contractAddress: info.address, entrypoint: "upgrade", calldata: [MIGRATABLE_CLASS] },
    { contractAddress: info.address, entrypoint: "migrate", calldata: args },
  ];
}

/** starknet.js calls -> the wallet API's { contract_address, entry_point, calldata } form. */
export const toWalletCalls = (calls) =>
  calls.map((c) => ({ contract_address: hex(c.contractAddress), entry_point: c.entrypoint, calldata: c.calldata.map(hex) }));

// ---------------------------------------------------------------- account inspection

const ARGENT_NAMES = ["ArgentAccount", "ArgentAccountXverse", "OkxAccount"];

export function abiFunctions(abi) {
  const list = typeof abi === "string" ? JSON.parse(abi) : abi || [];
  const fns = new Map();
  for (const e of list) {
    const items = e.type === "interface" ? e.items : [e];
    for (const it of items || []) if (it.type === "function") fns.set(it.name, (it.inputs || []).map((i) => i.name));
  }
  return fns;
}

export const view = async (provider, address, entrypoint, calldata = []) =>
  (await provider.callContract({ contractAddress: address, entrypoint, calldata }, "latest")).map((x) => BigInt(x));

const MIGRATION_SLOTS = ["ecdsa_public_key", "falcon_public_key", "Migratable_verifier_class_hash"].map((n) => [n, hash.starknetKeccak(n)]);
async function usedMigrationSlots(provider, address) {
  const used = [];
  for (const [name, slot] of MIGRATION_SLOTS) {
    const r = await provider.getStorageAt(address, hex(slot), "latest");
    if (BigInt(typeof r === "object" ? r.value : r) !== 0n) used.push(name);
  }
  return used;
}
const shortStr = (x) => { try { return shortString.decodeShortString(hex(x)); } catch { return hex(x); } };

/** Wallet family of a class, from its ABI. */
async function classifyClass(provider, classHash, address) {
  const cls = await provider.getClassByHash(classHash);
  if (!cls.sierra_program) return { kind: "cairo0", label: "Legacy Cairo 0 account" };
  const f = abiFunctions(cls.abi);
  const up = f.get("upgrade");
  if (f.has("is_falcon_registered")) return { kind: "pq-hybrid", label: "Hybrid ECDSA + Falcon-512 account" };
  if (f.has("get_name") && (f.has("perform_upgrade") || f.has("execute_after_upgrade")) &&
    ["new_implementation,data", "new_implementation,calldata"].includes(up?.join())) {
    const name = shortStr((await view(provider, address, "get_name"))[0]);
    const v = await view(provider, address, "get_version");
    const version = v.slice(0, 3).map(Number).join(".");
    const kind = ARGENT_NAMES.includes(name) ? "argent" : "argent-other";
    const label = name === "ArgentAccount" ? `Ready (Argent) ${version}` : `${name} ${version}`;
    return { kind, label, version };
  }
  if (f.has("get_signers") && f.has("get_multisig_threshold") && up?.join() === "upgrade_to") {
    const version = shortStr((await view(provider, address, "get_version"))[0]).replace(/(^|\.)0+(?=\d)/g, "$1"); // "001.002.000" -> "1.2.0"
    return { kind: "braavos", label: `Braavos ${version}`, version };
  }
  if (up?.join() === "new_class_hash" && (f.has("get_public_key") || f.has("getPublicKey"))) {
    return { kind: "openzeppelin", label: "OpenZeppelin account" };
  }
  if (f.has("get_public_key") || f.has("getPublicKey")) return { kind: "fixed-key", label: "Account without a self-upgrade function" };
  return { kind: "other", label: "Unrecognised contract" };
}

const atLeast = (v, min) => {
  const a = v.split(".").map(Number), b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
  return true;
};

/**
 * Which wallet the account is and whether it can be upgraded here.
 * needs: extra signatures the upgrade transaction requires besides the owner key.
 * drops: protections the user set up that the hybrid account does not keep.
 */
export async function inspectAccount(provider, address) {
  let classHash;
  try {
    classHash = hex(await provider.getClassHashAt(address, "latest"));
  } catch (e) {
    if (/not found|20\b/i.test(String(e.message || e))) {
      return { address, classHash: null, kind: "undeployed", label: "Not deployed on Sepolia", migratable: false, needs: [], drops: [],
        reason: "No account is deployed at this address on Sepolia. Send one transaction from the wallet first, so it deploys." };
    }
    throw e;
  }
  const c = await classifyClass(provider, classHash, address);
  const info = { address, classHash, kind: c.kind, label: c.label, version: c.version, migratable: false, needs: [], drops: [], reason: "" };
  switch (c.kind) {
    case "pq-hybrid":
      info.reason = "it is already a hybrid ECDSA + Falcon-512 account";
      break;
    case "argent": {
      if (!atLeast(c.version, "0.3.0")) { info.reason = `Argent ${c.version} has no upgrade callback`; break; }
      const owners = (await view(provider, address, "get_owners_guids").catch(() => [1n]))[0];
      if (owners > 1n) { info.reason = "it has several owners"; break; }
      const ownerType = await view(provider, address, "get_owner_type").catch(() => [0n]);
      if (ownerType[0] !== 0n) { info.reason = "its owner is not a Stark-curve key (passkey or Ethereum signer)"; break; }
      const guardians = await view(provider, address, "get_guardians_guids")
        .then((r) => r[0])
        .catch(() => view(provider, address, "get_guardian").then((r) => (r[0] === 0n ? 0n : 1n)));
      if (guardians !== 0n) {
        info.needs.push("guardian co-signature");
        info.drops.push("Argent guardian (account recovery and escape)");
      }
      info.migratable = true;
      break;
    }
    case "braavos": {
      const s = await view(provider, address, "get_signers"); // [n, stark..., m, secp256r1..., k, webauthn...]
      const nStark = Number(s[0]), nSecp = Number(s[1 + nStark]), nWebauthn = Number(s[2 + nStark + nSecp]);
      const threshold = (await view(provider, address, "get_multisig_threshold"))[0];
      if (!Number.isInteger(nStark) || !Number.isInteger(nSecp) || !Number.isInteger(nWebauthn) || nStark < 0 || nSecp < 0 || nWebauthn < 0) info.reason = "could not read its signer list";
      else if (nStark !== 1) info.reason = `it has ${nStark} Stark-curve signers`;
      else if (nSecp + nWebauthn > 0) info.reason = "it has a hardware or passkey signer, which would be dropped";
      else if (threshold !== 0n) info.reason = "it is a multisig";
      else {
        info.migratable = true;
        const limit = await view(provider, address, "get_withdrawal_limit_low").catch(() => [0n]);
        if (limit[0] !== 0n) info.drops.push("Braavos daily withdrawal limit");
      }
      break;
    }
    case "openzeppelin":
      info.migratable = true;
      break;
    case "cairo0":
      info.reason = "it is a Cairo 0 account; upgrade it in the wallet first";
      break;
    default:
      info.reason = "this page does not recognise the account class";
  }
  if (info.migratable) {
    const used = await usedMigrationSlots(provider, address);
    if (used.length) {
      info.migratable = false;
      info.reason = `storage the upgrade writes is already in use (${used.join(", ")})`;
    }
  }
  return info;
}

/**
 * Reads a hybrid account and compares it with the given keys. Used after the upgrade and when
 * the user comes back with the words.
 */
export async function readHybridAccount(provider, address, keys) {
  const classHash = hex(await provider.getClassHashAt(address, "latest"));
  const f = abiFunctions((await provider.getClassByHash(classHash)).abi);
  if (!f.has("is_falcon_registered")) return { classHash, hybrid: false };
  const registered = (await view(provider, address, "is_falcon_registered"))[0] !== 0n;
  const ecdsa = hex((await view(provider, address, "get_ecdsa_public_key"))[0]);
  const falcon = (await view(provider, address, "get_falcon_public_key")).slice(1).map(hex);
  const verifier = f.has("get_verifier_class_hash") ? hex((await view(provider, address, "get_verifier_class_hash"))[0]) : null;
  const verifierName = verifier && Object.entries(SHAKE_VERIFIERS).find(([h]) => BigInt(h) === BigInt(verifier))?.[1];
  const out = { classHash, hybrid: true, registered, ecdsa, falcon, verifier, verifierName: verifierName || null };
  if (keys) {
    out.ecdsaMatches = BigInt(ecdsa) === BigInt(keys.ecdsaPublicKey);
    out.falconMatches = falcon.length === keys.falconFelts.length && falcon.every((x, i) => BigInt(x) === BigInt(keys.falconFelts[i]));
  }
  return out;
}
