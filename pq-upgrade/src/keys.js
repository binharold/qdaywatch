// One BIP39 mnemonic -> a STARK-curve ECDSA key + a Falcon-512 key ("Starknet PQ key backup",
// profile v0.1, ECDSA profile "pq"). Same derivation as starknet-pq-account signer/pq_keys.mjs
// (MIT License, Copyright (c) 2026 starknet-pq-account contributors), so the words also restore
// the keys in that project's tools:
//   ECDSA:  BIP32 from the BIP39 seed, m/44'/9004'/0'/0/0, then grindKey
//   Falcon: HKDF-SHA512(seed, salt "starknet-pq-backup-v0.1", info "falcon-512/noble/account/0", 48 bytes)
//           as the seed of @noble/post-quantum 0.6.1 falcon512.keygen
// TESTNET DEMO ONLY. The words are fresh: this page never asks for a wallet's existing words.
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { HDKey } from "@scure/bip32";
import { getStarkKey, grindKey } from "@scure/starknet";
import { hkdf } from "@noble/hashes/hkdf";
import { sha512 } from "@noble/hashes/sha2";
import { falcon512, publicKeyFelts } from "./falcon.js";

export const PROFILE = "starknet-pq-backup-v0.1";
const utf8 = (s) => new TextEncoder().encode(s);
const toHex = (x) => "0x" + BigInt(x).toString(16);

/** 24 fresh words from 256 bits of crypto.getRandomValues entropy. */
export function newMnemonic() {
  return generateMnemonic(wordlist, 256);
}

/** Lower-cases and collapses whitespace; returns null if the words are not a valid English BIP39 mnemonic. */
export function normalizeMnemonic(text) {
  const words = String(text || "").trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  return validateMnemonic(words, wordlist) ? words : null;
}

export function deriveKeys(mnemonic, index = 0) {
  if (!validateMnemonic(mnemonic, wordlist)) throw new Error("These are not valid recovery words.");
  const seed = mnemonicToSeedSync(mnemonic);
  const node = HDKey.fromMasterSeed(seed).derive(`m/44'/9004'/0'/0/${index}`);
  const g = grindKey(node.privateKey);
  const ecdsaPrivateKey = g.startsWith("0x") ? g : "0x" + g;
  const ecdsaPublicKey = toHex(getStarkKey(ecdsaPrivateKey));
  const falconSeed = hkdf(sha512, seed, utf8(PROFILE), utf8(`falcon-512/noble/account/${index}`), 48);
  const { publicKey: falconPublicKey, secretKey: falconSecretKey } = falcon512.keygen(falconSeed);
  seed.fill(0);
  return {
    ecdsaPrivateKey,
    ecdsaPublicKey,
    falconPublicKey,
    falconSecretKey,
    falconFelts: publicKeyFelts(falconPublicKey).map(toHex),
  };
}
