// Starknet browser wallets (Ready / Argent X, Braavos, others) without a wallet-picker library:
// injected `window.starknet_*` objects and Wallet Standard wallets with the "starknet:walletApi"
// feature, the two discovery paths get-starknet uses. Both expose the same request() API
// (wallet_requestAccounts, wallet_requestChainId, wallet_switchStarknetChain,
// wallet_addInvokeTransaction).
import { SEPOLIA } from "./config.js";

const INJECTED_KEYS = ["id", "name", "icon", "request", "on", "off"];
const isInjected = (w) => typeof w === "object" && w !== null && INJECTED_KEYS.every((k) => k in w) && typeof w.request === "function";
const safeIcon = (icon) => {
  const src = typeof icon === "string" ? icon : icon && (icon.dark || icon.light);
  return typeof src === "string" && src.startsWith("data:image/") ? src : null;
};

/** Lists wallets the browser exposes. Waits briefly, since extensions can inject late. */
export async function discoverWallets(waitMs = 400) {
  const standard = [];
  const register = (...wallets) => {
    for (const w of wallets) if (w && w.features && w.features["starknet:walletApi"]) standard.push(w);
    return () => {};
  };
  const api = Object.freeze({ register });
  const onRegister = (e) => { try { e.detail(api); } catch {} };
  window.addEventListener("wallet-standard:register-wallet", onRegister);
  try {
    const ev = new Event("wallet-standard:app-ready");
    Object.defineProperty(ev, "detail", { value: api });
    window.dispatchEvent(ev);
  } catch {}
  await new Promise((r) => setTimeout(r, waitMs));
  window.removeEventListener("wallet-standard:register-wallet", onRegister);

  const out = new Map();
  for (const key of Object.getOwnPropertyNames(window)) {
    if (!key.startsWith("starknet")) continue;
    let w;
    try { w = window[key]; } catch { continue; }
    if (!isInjected(w)) continue;
    const id = String(w.id || key).toLowerCase();
    if (!out.has(id)) out.set(id, injectedHandle(w));
  }
  for (const w of standard) {
    const feat = w.features["starknet:walletApi"];
    const id = String(feat.id || w.name).toLowerCase();
    const sameName = [...out.values()].some((h) => h.name.toLowerCase() === String(w.name).toLowerCase());
    if (!out.has(id) && !sameName) out.set(id, standardHandle(w));
  }
  return [...out.values()];
}

function injectedHandle(w) {
  return {
    id: String(w.id), name: String(w.name || w.id), icon: safeIcon(w.icon),
    request: (call) => w.request(call),
    prepare: async () => {},
    onChange: (fn) => {
      const a = () => fn("account"), n = () => fn("network");
      try { w.on("accountsChanged", a); w.on("networkChanged", n); } catch {}
      return () => { try { w.off("accountsChanged", a); w.off("networkChanged", n); } catch {} };
    },
  };
}

function standardHandle(w) {
  const feat = w.features["starknet:walletApi"];
  return {
    id: String(feat.id || w.name), name: String(w.name), icon: safeIcon(w.icon),
    request: (call) => feat.request(call),
    prepare: async () => { const c = w.features["standard:connect"]; if (c) await c.connect(); },
    onChange: (fn) => {
      const ev = w.features["standard:events"];
      if (!ev) return () => {};
      return ev.on("change", (p) => fn(p && p.chains ? "network" : "account"));
    },
  };
}

const sameFelt = (a, b) => { try { return BigInt(a) === BigInt(b); } catch { return false; } };
const isSepolia = (id) => id === "SN_SEPOLIA" || sameFelt(id, SEPOLIA);

/** Connects, then makes sure the wallet is on Sepolia (asks it to switch if not). */
export async function connectWallet(handle) {
  await handle.prepare();
  const accounts = await handle.request({ type: "wallet_requestAccounts" });
  let address = Array.isArray(accounts) ? accounts[0] : null;
  if (!address) throw new Error("The wallet did not share an account.");
  let chain = await handle.request({ type: "wallet_requestChainId" });
  if (!isSepolia(chain)) {
    try { await handle.request({ type: "wallet_switchStarknetChain", params: { chainId: SEPOLIA } }); } catch {}
    chain = await handle.request({ type: "wallet_requestChainId" });
    if (isSepolia(chain)) {
      const refreshed = await handle.request({ type: "wallet_requestAccounts" }).catch(() => null);
      if (Array.isArray(refreshed) && refreshed[0]) address = refreshed[0];
    }
  }
  return { address, onSepolia: isSepolia(chain), chain };
}

/**
 * False if the wallet is not on Sepolia right now (required), or if it reports a different
 * account. A wallet that cannot answer the silent account query only gets the chain check: a
 * transaction from another account would revert anyway, since `upgrade` only accepts self-calls.
 */
export async function stillSepolia(handle, address) {
  const chain = await handle.request({ type: "wallet_requestChainId" });
  if (!isSepolia(chain)) return false;
  let accounts;
  try { accounts = await handle.request({ type: "wallet_requestAccounts", params: { silent_mode: true } }); } catch { return true; }
  if (!Array.isArray(accounts) || accounts.length === 0) return true;
  return accounts.some((a) => sameFelt(a, address));
}
