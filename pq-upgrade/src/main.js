// The Sepolia upgrade demo: connect a wallet, check the account, create keys from 24 fresh words,
// prove the backup, simulate and send the upgrade, then use the account with both keys.
// SEPOLIA ONLY. Keys live in this module's memory while the tab is open; nothing is stored or sent.
import { Account, CallData, cairo, logger, num, shortString } from "starknet";
import { FAUCET, MAINNET, MIGRATABLE_CLASS, MIN_STRK_FOR_UPGRADE, SEPOLIA, STRK, VOYAGER } from "./config.js";
import { PROFILE, deriveKeys, newMnemonic, normalizeMnemonic } from "./keys.js";
import { HybridSigner, inspectAccount, migrationCalls, readHybridAccount, toWalletCalls, view } from "./kit.js";
import { sepoliaProvider, simulateUnsigned } from "./rpc.js";
import { connectWallet, discoverWallets, stillSepolia } from "./wallets.js";

try { logger.setLogLevel("ERROR"); } catch {}

const $ = (id) => document.getElementById(id);
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const link = (href, text) => { const a = el("a", null, text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; };
const txLink = (hash) => link(`${VOYAGER}/tx/${num.toHex(hash)}`, "View on Voyager");
const short = (h) => { const s = num.toHex(h); return s.length > 14 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s; };
const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)));

/** Writes a status line. `parts` is a string or a list of strings and nodes. */
function say(id, parts, cls) {
  const o = $(id);
  o.className = "st" + (cls ? " " + cls : "");
  o.textContent = "";
  for (const p of [].concat(parts)) o.append(typeof p === "string" ? document.createTextNode(p) : p);
}
const step = (n, state) => { $(`pq-s${n}`).dataset.state = state; };
function busy(btn, text) {
  const label = btn.textContent;
  btn.disabled = true; btn.classList.add("busy"); btn.textContent = text;
  return (enable = true) => { btn.textContent = label; btn.classList.remove("busy"); btn.disabled = !enable; };
}

/** A short, readable reason from a starknet.js / wallet / RPC error. */
function brief(e) {
  const m = String((e && (e.message || e.reason)) || e || "unknown error");
  const quoted = [...m.matchAll(/\('([^']{3,120})'\)/g)].map((x) => x[1]);
  if (quoted.length) return quoted[quoted.length - 1];
  const tail = m.split("\n").map((l) => l.trim()).filter(Boolean).pop() || m;
  return tail.length > 280 ? tail.slice(0, 280) + "…" : tail;
}

function strk(wei) {
  const v = BigInt(wei), u = 10n ** 18n, whole = v / u, frac = v % u;
  const f = frac.toString().padStart(18, "0").slice(0, 4).replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${f ? "." + f : ""}`;
}
function parseStrk(text) {
  const t = String(text || "").trim();
  if (!/^\d+(\.\d{1,18})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return BigInt(w) * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18));
}
function parseAddress(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!/^0x[0-9a-f]{1,64}$/.test(t)) return null;
  const v = BigInt(t);
  return v > 0n && v < 2n ** 251n ? num.toHex(v) : null;
}
function chainName(id) {
  try {
    if (id === "SN_SEPOLIA" || BigInt(id) === BigInt(SEPOLIA)) return "Sepolia";
    if (id === "SN_MAIN" || BigInt(id) === BigInt(MAINNET)) return "Starknet mainnet";
    return shortString.decodeShortString(num.toHex(id));
  } catch { return String(id); }
}
async function strkBalance(provider, address) {
  const [low, high] = await view(provider, STRK, "balanceOf", [address]);
  return low + (high << 128n);
}
async function receiptOf(provider, hash) {
  const r = await provider.waitForTransaction(hash, { retryInterval: 3000 });
  const v = r && r.value ? r.value : r;
  return { reverted: v.execution_status === "REVERTED", reason: v.revert_reason || null, l2Gas: v.execution_resources?.l2_gas ?? null };
}

// ---------------------------------------------------------------------------- state

const S = {
  wallet: null, unwatch: null, address: null, info: null,
  words: null, keys: null, quiz: [], backedUp: false, upgraded: false,
  use: null, // { address, keys } once the account is upgraded or restored
};
const dropsOk = () => !S.info || S.info.drops.length === 0 || $("pq-drops-ok").checked;
const leaveGuard = (e) => { e.preventDefault(); e.returnValue = ""; };

function resetFrom(n) {
  for (let i = n; i <= 6; i++) { step(i, "todo"); const o = $(`pq-s${i}-out`); if (o) say(`pq-s${i}-out`, ""); }
  if (n <= 2) { S.info = null; $("pq-acct").hidden = true; $("pq-drops").hidden = true; $("pq-drops-ok").checked = false; }
  if (n <= 3) {
    S.words = null; S.keys = null; S.backedUp = false; S.quiz = [];
    $("pq-words").hidden = true; $("pq-words").textContent = ""; $("pq-words-acts").hidden = true;
    $("pq-quiz").hidden = true; $("pq-quiz").textContent = "";
    $("pq-gen").textContent = "Create keys";
    window.removeEventListener("beforeunload", leaveGuard);
  }
  if (n <= 5) { S.upgraded = false; $("pq-upgrade").textContent = "Upgrade to ECDSA + Falcon-512"; }
  $("pq-gen").disabled = true;
  $("pq-upgrade").disabled = true;
}

// ---------------------------------------------------------------------------- 1. connect

async function connect() {
  const btn = $("pq-connect");
  step(1, "active");
  const done = busy(btn, "Looking for wallets…");
  $("pq-wallets").hidden = true;
  say("pq-s1-out", "");
  let wallets;
  try { wallets = await discoverWallets(); } finally { done($("pq-ack").checked); }
  if (!wallets.length) {
    step(1, "error");
    say("pq-s1-out", "No Starknet wallet found in this browser. Install Ready (Argent X) or Braavos, create an account on Sepolia, then reload this page.", "bad");
    return;
  }
  if (wallets.length === 1) return useWallet(wallets[0]);
  const box = $("pq-wallets");
  box.textContent = "";
  for (const w of wallets) {
    const b = el("button");
    b.type = "button";
    if (w.icon) { const i = el("img"); i.src = w.icon; i.alt = ""; b.append(i); }
    b.append(document.createTextNode(w.name));
    b.addEventListener("click", () => { box.hidden = true; useWallet(w); });
    box.append(b);
  }
  box.hidden = false;
  say("pq-s1-out", "Pick the wallet that holds your Sepolia test account.");
}

async function useWallet(w) {
  const btn = $("pq-connect");
  const done = busy(btn, `Waiting for ${w.name}…`);
  if (S.unwatch) { try { S.unwatch(); } catch {} S.unwatch = null; }
  S.wallet = null;
  S.address = null;
  resetFrom(2);
  say("pq-s1-out", `Approve the connection in ${w.name}.`);
  let r;
  try {
    r = await connectWallet(w);
  } catch (e) {
    done($("pq-ack").checked); step(1, "error");
    say("pq-s1-out", `${w.name} did not connect: ${brief(e)}`, "bad");
    return;
  }
  done($("pq-ack").checked);
  btn.textContent = "Reconnect";
  if (!r.onSepolia) {
    step(1, "error");
    say("pq-s1-out", `${w.name} is on ${chainName(r.chain)}. This demo runs on Sepolia only. Switch the wallet to Sepolia, then press Reconnect.`, "bad");
    return;
  }
  S.wallet = w;
  S.address = num.toHex(r.address);
  S.unwatch = w.onChange(onWalletChange);
  step(1, "done");
  say("pq-s1-out", `Connected ${w.name}, account ${short(S.address)}, on Sepolia.`, "ok");
  await check();
}

let changeTimer;
function onWalletChange() {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(async () => {
    if (!S.wallet || S.upgraded) return;
    let same = false;
    try { same = await stillSepolia(S.wallet, S.address); } catch {}
    if (same) return;
    S.wallet = null;
    resetFrom(2);
    step(1, "error");
    say("pq-s1-out", "The wallet changed account or network. Press Reconnect so the page reads the right Sepolia account.", "warn");
  }, 400);
}

// ---------------------------------------------------------------------------- 2. check

async function check() {
  step(2, "active");
  say("pq-s2-out", "Reading the account from Sepolia…");
  let info, balance;
  try {
    const { provider } = await sepoliaProvider();
    [info, balance] = await Promise.all([inspectAccount(provider, S.address), strkBalance(provider, S.address).catch(() => null)]);
  } catch (e) {
    step(2, "error");
    say("pq-s2-out", `Could not read the account: ${brief(e)}`, "bad");
    return;
  }
  S.info = info;
  const dl = $("pq-acct");
  dl.textContent = "";
  const row = (k, v, mark) => {
    const d = el("div"), dd = el("dd");
    if (mark) dd.append(el("span", "mark " + mark));
    dd.append(document.createTextNode(v));
    d.append(el("dt", null, k), dd);
    dl.append(d);
  };
  row("Wallet type", info.label);
  row("Upgradable here", info.migratable ? "Yes" : "No", info.migratable ? "good" : "bad");
  row("STRK on Sepolia", balance == null ? "Unknown" : strk(balance));
  if (info.classHash) row("Class", short(info.classHash));
  dl.hidden = false;

  if (!info.migratable) {
    step(2, "error");
    const extra = info.kind === "pq-hybrid" ? " Open “Already upgraded?” below and load it with its 24 words." : "";
    say("pq-s2-out", `This account cannot be upgraded here: ${info.reason}.${extra}`, info.kind === "pq-hybrid" ? "warn" : "bad");
    return;
  }
  const notes = [];
  if (info.needs.length) notes.push(`The upgrade needs a ${info.needs.join(" and ")}; your wallet will ask for it.`);
  if (balance != null && balance < MIN_STRK_FOR_UPGRADE) {
    notes.push(`The account holds ${strk(balance)} STRK. The upgrade costs about 1 to 3 STRK of test gas, and each later transfer about 1 STRK. Get free test STRK from the `);
  }
  if (info.drops.length) {
    $("pq-drops-text").textContent = `The upgrade removes: ${info.drops.join("; ")}. I accept losing it on this test account.`;
    $("pq-drops").hidden = false;
  }
  step(2, "done");
  const parts = [`Ready to upgrade: ${info.label}.`];
  if (notes.length) {
    parts.push(" " + notes.join(" "));
    if (balance != null && balance < MIN_STRK_FOR_UPGRADE) parts.push(link(FAUCET, "Starknet faucet"), ".");
  }
  say("pq-s2-out", parts, notes.length ? "warn" : "ok");
  step(3, "active");
  $("pq-gen").disabled = !dropsOk();
}

// ---------------------------------------------------------------------------- 3. keys

async function generate() {
  if (S.backedUp) return;
  const btn = $("pq-gen");
  const done = busy(btn, "Creating keys…");
  say("pq-s3-out", "Creating 24 words and a Falcon-512 key pair in this tab. This takes a second or two.");
  await paint();
  try {
    S.words = newMnemonic();
    S.keys = deriveKeys(S.words);
  } catch (e) {
    done(); step(3, "error");
    say("pq-s3-out", `Key creation failed: ${brief(e)}`, "bad");
    return;
  }
  done();
  btn.textContent = "Create different words";
  const list = $("pq-words");
  list.textContent = "";
  list.classList.remove("veiled");
  for (const w of S.words.split(" ")) list.append(el("li", null, w));
  list.hidden = false;
  $("pq-words-acts").hidden = false;
  $("pq-hide").hidden = true;
  window.addEventListener("beforeunload", leaveGuard);
  step(3, "done");
  say("pq-s3-out", `Write the 24 words down in order, or download the file and keep it somewhere safe. Anyone with them controls the upgraded account. Falcon-512 public key starts ${short(S.keys.falconFelts[0])}.`, "warn");
  makeQuiz();
}

function makeQuiz() {
  const words = S.words.split(" ");
  const picks = new Set();
  const rnd = new Uint32Array(8);
  while (picks.size < 3) { crypto.getRandomValues(rnd); for (const r of rnd) { if (picks.size < 3) picks.add(r % words.length); } }
  S.quiz = [...picks].sort((a, b) => a - b);
  const box = $("pq-quiz");
  box.textContent = "";
  for (const i of S.quiz) {
    const l = el("label", null, `Word #${i + 1}`);
    const inp = el("input");
    inp.type = "text"; inp.autocomplete = "off"; inp.spellcheck = false; inp.dataset.i = String(i);
    inp.addEventListener("input", quizInput);
    l.append(inp);
    box.append(l);
  }
  box.hidden = false;
  step(4, "active");
  say("pq-s4-out", "");
}

function quizInput() {
  const words = S.words.split(" ");
  let all = true;
  for (const inp of $("pq-quiz").querySelectorAll("input")) {
    const ok = inp.value.trim().toLowerCase() === words[Number(inp.dataset.i)];
    inp.classList.toggle("match", ok);
    all = all && ok;
  }
  if (!all || S.backedUp) return;
  S.backedUp = true;
  window.removeEventListener("beforeunload", leaveGuard);
  for (const inp of $("pq-quiz").querySelectorAll("input")) inp.disabled = true;
  $("pq-gen").disabled = true;
  $("pq-words").classList.add("veiled");
  $("pq-hide").hidden = false;
  $("pq-hide").textContent = "Show words";
  step(4, "done");
  say("pq-s4-out", "Backup confirmed. The words are blurred now; press Show words to see them again.", "ok");
  step(5, "active");
  $("pq-upgrade").disabled = !dropsOk();
}

function backupText() {
  const lines = S.words.split(" ").map((w, i) => `${String(i + 1).padStart(2, " ")}. ${w}`);
  return [
    "Quantum Risk Scanner for Starknet: Sepolia upgrade demo backup",
    "TESTNET ONLY. Anyone with these words controls the account.",
    "",
    `Account (Starknet Sepolia): ${S.address || "(not connected)"}`,
    `Created: ${new Date().toISOString()}`,
    "",
    "Recovery words (BIP39, English, 24):",
    ...lines,
    "",
    `Key profile: ${PROFILE}`,
    "  ECDSA: BIP32 m/44'/9004'/0'/0/0 from the BIP39 seed, then grindKey (STARK curve)",
    "  Falcon-512: HKDF-SHA512(seed, \"starknet-pq-backup-v0.1\", \"falcon-512/noble/account/0\", 48) as the seed of @noble/post-quantum 0.6.1 keygen",
    `ECDSA public key: ${S.keys.ecdsaPublicKey}`,
    `Falcon-512 public key, first felt: ${S.keys.falconFelts[0]}`,
    "",
    "Restore: open the site, section \"Make an account quantum-safe\", then \"Already upgraded?\".",
    "",
  ].join("\n");
}

async function copyWords() {
  try { await navigator.clipboard.writeText(S.words); say("pq-s3-out", "Words copied. Paste them somewhere safe, then clear the clipboard.", "warn"); }
  catch { say("pq-s3-out", "Copy failed. Write the words down from the list.", "bad"); }
}
function downloadBackup() {
  const blob = new Blob([backupText()], { type: "text/plain" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = `starknet-sepolia-pq-backup-${(S.address || "account").slice(0, 10)}.txt`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function toggleWords() {
  const list = $("pq-words");
  const veiled = list.classList.toggle("veiled");
  $("pq-hide").textContent = veiled ? "Show words" : "Hide words";
}

// ---------------------------------------------------------------------------- 5. upgrade

async function upgrade() {
  if (!S.wallet || !S.info || !S.keys || !S.backedUp || !dropsOk()) return;
  const btn = $("pq-upgrade");
  const done = busy(btn, "Upgrading…");
  step(5, "active");
  const fail = (parts, cls = "bad") => { done(true); step(5, "error"); say("pq-s5-out", parts, cls); };
  let hash = null;
  try {
    say("pq-s5-out", "Checking that the wallet is still on Sepolia with this account…");
    if (!(await stillSepolia(S.wallet, S.address))) {
      return fail("The wallet is no longer on Sepolia with this account, so nothing was sent. Switch it back, or press Reconnect.");
    }
    const calls = migrationCalls(S.info, S.keys, { acceptDroppedProtections: dropsOk() });
    say("pq-s5-out", "Simulating the upgrade on Sepolia…");
    const { provider } = await sepoliaProvider();
    const sim = await simulateUnsigned(S.address, calls);
    if (!sim.ok) return fail(`The simulation reverted, so nothing was sent. Reason: ${brief(sim.reason)}`);
    let estimate = "";
    try {
      const b = await provider.getBlockWithTxHashes("latest");
      if (sim.l2Gas) estimate = `, roughly ${strk(sim.l2Gas * BigInt(b.l2_gas_price.price_in_fri))} STRK at current Sepolia prices`;
    } catch {}
    const gas = sim.l2Gas ? `${(Number(sim.l2Gas) / 1e6).toFixed(0)}M L2 gas` : "an unknown amount of gas";
    say("pq-s5-out", `Simulation passed: ${gas}${estimate}. Confirm the transaction in ${S.wallet.name}. It should show ${calls.length === 1 ? "one call" : "two calls"} to your own account: ${calls.map((c) => c.entrypoint).join(" and ")}.`);

    let sent;
    try {
      sent = await S.wallet.request({ type: "wallet_addInvokeTransaction", params: { calls: toWalletCalls(calls) } });
    } catch (e) {
      return fail(`${S.wallet.name} did not send the transaction (${brief(e)}). Nothing changed on the account.`, "warn");
    }
    hash = sent && sent.transaction_hash;
    if (!hash) return fail("The wallet returned no transaction hash. Check the wallet's activity list before trying again.");
    say("pq-s5-out", ["Sent. Waiting for Sepolia to include it, usually under a minute. ", txLink(hash)]);
    const rc = await receiptOf(provider, hash);
    if (rc.reverted) return fail([`The transaction reverted, so the account did not change. Reason: ${brief(rc.reason)} `, txLink(hash)]);

    say("pq-s5-out", ["Included. Reading the account back… ", txLink(hash)]);
    const st = await readHybridAccount(provider, S.address, S.keys);
    const ok = st.hybrid && st.registered && st.ecdsaMatches && st.falconMatches && BigInt(st.classHash) === BigInt(MIGRATABLE_CLASS);
    if (!ok) return fail(["The transaction went through, but the account does not show the expected keys. Keep the words and look at the account on Voyager. ", txLink(hash)]);
    S.upgraded = true;
    done(false);
    btn.textContent = "Upgraded";
    step(5, "done");
    say("pq-s5-out", [`Upgraded in ${rc.l2Gas ? (Number(rc.l2Gas) / 1e6).toFixed(0) + "M L2 gas" : "one transaction"}. Same address, same funds; the account now checks ECDSA and Falcon-512 on every transaction. `, txLink(hash)], "ok");
    step(6, "active");
    await openUse(S.address, S.keys, st);
  } catch (e) {
    if (hash) fail([`The transaction was sent, but the page could not confirm the result (${brief(e)}). Check it on Voyager before doing anything else. `, txLink(hash)], "warn");
    else fail(`Something went wrong, and nothing was sent: ${brief(e)}`);
  }
}

// ---------------------------------------------------------------------------- 6. use

async function openUse(address, keys, st) {
  S.use = { address, keys };
  const { provider } = await sepoliaProvider();
  const balance = await strkBalance(provider, address).catch(() => null);
  $("pq-use-lede").textContent = `Every transaction from ${short(address)} now needs a Stark-curve ECDSA signature and a Falcon-512 signature over the same hash. Your wallet can no longer sign for it. This page can, with the 24 words.`;
  const dl = $("pq-use-read");
  dl.textContent = "";
  const row = (k, v, mark) => {
    const d = el("div"), dd = el("dd");
    if (mark) dd.append(el("span", "mark " + mark));
    if (typeof v === "string") dd.append(document.createTextNode(v)); else dd.append(v);
    d.append(el("dt", null, k), dd);
    dl.append(d);
  };
  row("Account", link(`${VOYAGER}/contract/${address}`, short(address)));
  row("Signature", "Stark ECDSA + Falcon-512", "good");
  row("Verifier", st.verifierName || short(st.verifier || "0x0"));
  row("Keys on-chain", "Match your words", "good");
  row("STRK on Sepolia", balance == null ? "Unknown" : strk(balance));
  $("pq-to").value = address;
  $("pq-use").hidden = false;
  say("pq-use-out", "");
  $("pq-use").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function transferCall() {
  const to = parseAddress($("pq-to").value);
  const amount = parseStrk($("pq-amt").value);
  if (!to) throw new Error("Enter a recipient address that starts with 0x.");
  if (amount == null || amount === 0n) throw new Error("Enter an amount of STRK, for example 0.01.");
  return { to, amount, call: { contractAddress: STRK, entrypoint: "transfer", calldata: CallData.compile({ recipient: to, amount: cairo.uint256(amount) }) } };
}
async function tipFor(provider) {
  try { return BigInt((await provider.getEstimateTip("latest", { maxBlocks: 5 })).recommendedTip); } catch { return 100000000n; }
}
const maxFee = (rb) => Object.values(rb).reduce((s, r) => s + BigInt(r.max_amount) * BigInt(r.max_price_per_unit), 0n);

async function send() {
  if (!S.use) return;
  const btn = $("pq-send"), other = $("pq-attack");
  let t;
  try { t = transferCall(); } catch (e) { say("pq-use-out", e.message, "bad"); return; }
  const done = busy(btn, "Signing…");
  other.disabled = true;
  let hash = null;
  try {
    const { provider } = await sepoliaProvider();
    const acc = new Account({ provider, address: S.use.address, signer: new HybridSigner(S.use.keys) });
    say("pq-use-out", "Signing with ECDSA + Falcon-512 in this tab and estimating the fee…");
    await paint();
    const tip = await tipFor(provider);
    const est = await acc.estimateInvokeFee([t.call], { skipValidate: false, tip });
    const balance = await strkBalance(provider, S.use.address);
    const fee = maxFee(est.resourceBounds) + tip * BigInt(est.resourceBounds.l2_gas.max_amount);
    const self = BigInt(t.to) === BigInt(S.use.address);
    if (balance < fee + (self ? 0n : t.amount)) {
      say("pq-use-out", [`Not enough STRK: the account holds ${strk(balance)}, and this needs up to ${strk(fee + (self ? 0n : t.amount))} including the fee. Get test STRK from the `, link(FAUCET, "Starknet faucet"), "."], "bad");
      return;
    }
    const res = await acc.execute([t.call], { resourceBounds: est.resourceBounds, tip });
    hash = res.transaction_hash;
    say("pq-use-out", ["Sent. Waiting for Sepolia… ", txLink(hash)]);
    const rc = await receiptOf(provider, hash);
    if (rc.reverted) { say("pq-use-out", [`Included but reverted: ${brief(rc.reason)} `, txLink(hash)], "bad"); return; }
    say("pq-use-out", [`Accepted on Sepolia. The account validated an ECDSA signature and a Falcon-512 signature${rc.l2Gas ? `, using ${(Number(rc.l2Gas) / 1e6).toFixed(1)}M L2 gas` : ""}. `, txLink(hash)], "ok");
    if (S.upgraded && S.address && BigInt(S.use.address) === BigInt(S.address)) step(6, "done");
    const nb = await strkBalance(provider, S.use.address).catch(() => null);
    if (nb != null) { const dd = $("pq-use-read").lastElementChild?.querySelector("dd"); if (dd) dd.textContent = strk(nb); }
  } catch (e) {
    if (hash) say("pq-use-out", [`Sent, but the page could not confirm the result (${brief(e)}). `, txLink(hash)], "warn");
    else say("pq-use-out", `Not sent: ${brief(e)}`, "bad");
  } finally {
    done(true);
    other.disabled = false;
  }
}

async function attack() {
  if (!S.use) return;
  const btn = $("pq-attack"), other = $("pq-send");
  let t;
  try { t = transferCall(); } catch (e) { say("pq-use-out", e.message, "bad"); return; }
  const done = busy(btn, "Trying…");
  other.disabled = true;
  try {
    const { provider } = await sepoliaProvider();
    const acc = new Account({ provider, address: S.use.address, signer: new HybridSigner(S.use.keys, { withFalcon: false }) });
    say("pq-use-out", "Signing the same transfer with the ECDSA key alone and asking Sepolia to validate it…");
    await acc.estimateInvokeFee([t.call], { skipValidate: false });
    say("pq-use-out", "Unexpected: Sepolia validated an ECDSA-only signature. Do not rely on this account.", "bad");
  } catch (e) {
    const m = String(e && e.message || e);
    if (/invalid signature|__validate__|validate/i.test(m)) {
      say("pq-use-out", `Refused, as it should be. The account's __validate__ rejected the ECDSA-only signature (“${brief(e)}”). An attacker who derives the curve key with Shor's algorithm still cannot move the funds. This was a validation check only: nothing was sent and no fee was paid.`, "ok");
    } else {
      say("pq-use-out", `The check did not run: ${brief(e)}`, "bad");
    }
  } finally {
    done(true);
    other.disabled = false;
  }
}

// ---------------------------------------------------------------------------- restore

async function restore() {
  const btn = $("pq-r-load");
  const address = parseAddress($("pq-r-addr").value);
  if (!address) { say("pq-r-out", "Enter the account's address: 0x followed by up to 64 hex digits.", "bad"); return; }
  const words = normalizeMnemonic($("pq-r-words").value);
  if (!words) { say("pq-r-out", "These are not 24 valid recovery words. Check spelling and order.", "bad"); return; }
  const done = busy(btn, "Loading…");
  say("pq-r-out", "Deriving the keys and reading the account from Sepolia…");
  await paint();
  try {
    const keys = deriveKeys(words);
    $("pq-r-words").value = "";
    const { provider } = await sepoliaProvider();
    const st = await readHybridAccount(provider, address, keys);
    if (!st.hybrid) { say("pq-r-out", "This address is not a hybrid ECDSA + Falcon-512 account on Sepolia.", "bad"); return; }
    if (!st.registered) { say("pq-r-out", "This account has the hybrid class but no keys registered yet.", "bad"); return; }
    if (!st.ecdsaMatches || !st.falconMatches) { say("pq-r-out", "These words do not give the keys stored on this account.", "bad"); return; }
    if (!st.verifierName) { say("pq-r-out", `The account uses a verifier this page cannot sign for (${short(st.verifier || "0x0")}).`, "bad"); return; }
    say("pq-r-out", "Both keys match the account. You can sign for it below.", "ok");
    await openUse(address, keys, st);
  } catch (e) {
    say("pq-r-out", `Could not load the account: ${brief(e)}`, "bad");
  } finally {
    done($("pq-ack").checked);
  }
}

// ---------------------------------------------------------------------------- wiring

let ready = false;
export function init(action) {
  if (!ready) {
    ready = true;
    const ack = $("pq-ack");
    const sync = () => {
      $("pq-r-load").disabled = !ack.checked;
      $("pq-connect").disabled = !ack.checked;
    };
    ack.addEventListener("change", sync);
    $("pq-connect").addEventListener("click", () => { if (ack.checked) connect(); });
    $("pq-r-load").addEventListener("click", () => { if (ack.checked) restore(); });
    $("pq-drops-ok").addEventListener("change", () => {
      if (S.info && !S.backedUp) $("pq-gen").disabled = !dropsOk();
      if (S.backedUp && !S.upgraded) $("pq-upgrade").disabled = !dropsOk();
    });
    $("pq-gen").addEventListener("click", generate);
    $("pq-copy").addEventListener("click", copyWords);
    $("pq-download").addEventListener("click", downloadBackup);
    $("pq-hide").addEventListener("click", toggleWords);
    $("pq-upgrade").addEventListener("click", upgrade);
    $("pq-send").addEventListener("click", send);
    $("pq-attack").addEventListener("click", attack);
    sync();
  }
  if (action === "connect") connect();
  else if (action === "restore") restore();
}
