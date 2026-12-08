<div align="center">

<img src="./favicon.svg" alt="Quantum Risk Scanner emblem" width="64" height="64">

<h1>Quantum Risk Scanner for Starknet</h1>

<p>
  On-chain quantum-risk scanner for Starknet mainnet accounts, paired with an interactive Sepolia demo that upgrades an existing account in place to hybrid <strong>Stark-curve ECDSA + Falcon-512</strong> signatures.
</p>

<p>
  <a href="https://binharold.github.io/qdaywatch/"><img src="https://img.shields.io/badge/Live%20Site-binharold.github.io%2Fqdaywatch-7fe0b0?style=flat-square&labelColor=111339" alt="Live Site: binharold.github.io/qdaywatch"></a>
  <img src="https://img.shields.io/badge/Starknet-Mainnet%20Scanner-9db8ff?style=flat-square&labelColor=111339" alt="Starknet Mainnet Scanner">
  <img src="https://img.shields.io/badge/Sepolia%20Demo-ECDSA%20%2B%20Falcon--512-7fe0b0?style=flat-square&labelColor=111339" alt="Sepolia Demo: ECDSA + Falcon-512">
  <img src="https://img.shields.io/badge/Site-Zero%20Build%20Step-f2b84b?style=flat-square&labelColor=111339" alt="Zero Build Step Site">
  <img src="https://img.shields.io/badge/PQ%20Contracts-Experimental%20%26%20Unaudited-ff7a5c?style=flat-square&labelColor=111339" alt="Experimental and Unaudited PQ Contracts">
</p>

<p>
  <a href="https://binharold.github.io/qdaywatch/">Live Site</a> ·
  <a href="#live-sepolia-demo-video">Demo Video</a> ·
  <a href="#mainnet-scanner">Mainnet Scanner</a> ·
  <a href="#cryptography--verification-cost">Cryptography &amp; Gas</a> ·
  <a href="#sepolia-upgrade-demo">Sepolia Upgrade Demo</a> ·
  <a href="#repository-layout">Repository Layout</a> ·
  <a href="#local-development-build--tests">Dev &amp; Tests</a> ·
  <a href="#deploy">Deploy</a>
</p>

<img src="./og.png" alt="Quantum Risk Scanner for Starknet — Stark curve and address scanner" width="100%">

<p>
  <sub>Independent project. Not affiliated with Starknet, StarkWare, the Starknet Foundation, OpenZeppelin, <code>starknet-pq-account</code>, or any wallet named on the site. Not a security audit or financial advice.</sub>
</p>

</div>

---

## Live Sepolia Demo Video

Recorded end-to-end on Starknet Sepolia in a 50-second walkthrough: scanning a mainnet account, generating 24 post-quantum backup words, upgrading an account in place to `HybridMigratableAccount`, rejecting an ECDSA-only signature in `__validate__`, and sending a live `1 STRK` transfer co-signed with Falcon-512.

<div align="center">
  <a href="https://binharold.github.io/qdaywatch/docs/qdaywatch_promo.mp4">
    <img src="./docs/promo-preview.png" alt="Watch the 50-second live Sepolia ECDSA + Falcon-512 upgrade promo video" width="820">
  </a>
  <br>
  <sub>
    <strong>50s live Sepolia recording</strong> ·
    <a href="https://binharold.github.io/qdaywatch/docs/qdaywatch_promo.mp4">Watch in browser (MP4, 3.6 MB)</a> ·
    <a href="./docs/qdaywatch_promo.mp4">Source file in repo</a>
  </sub>
</div>

Verified Sepolia activity recorded for demo account [`0x1f1645e2…df55abfa`](https://sepolia.voyager.online/contract/0x1f1645e20e3e51d5ca0486524522fc20042b822e72fb5293d6d6817df55abfa):

| Step | On-chain / Validation Reference | Outcome |
|---|---|---|
| **Deploy account** | [`0x33e81cf7…cf64432e`](https://sepolia.voyager.online/tx/0x33e81cf768ac5ced6ad6fdd351506bc0ae6e998cd575cc7408353cacf64432e) | OpenZeppelin account deployed with ECDSA signer |
| **In-place upgrade** | [`0x3a0d8d64…2296a88c`](https://sepolia.voyager.online/tx/0x3a0d8d64a062533ac9aeb64641e7460d1cec98718794a1f70190f652296a88c) | Upgraded in place to `HybridMigratableAccount` (ECDSA + Falcon-512) |
| **ECDSA-only attack test** | Pre-flight `__validate__` check | Refused — 2-felt ECDSA-only signature rejected |
| **Dual-signed transfer** | [`0x269d9304…f4683c4a`](https://sepolia.voyager.online/tx/0x269d93044f21d2a5a583dd3de6b6dce66e2eda35b93bb0a6222a6c1f4683c4a) | Sent `1 STRK` with 62-felt ECDSA + Falcon-512 signature (`49.6M` L2 gas) |

---

## Mainnet Scanner

Checks any Starknet mainnet address directly from public chain state — no wallet connection, no signature request, and no data stored — and collapses the result onto a Bloch sphere into one of four states.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/scanner-upgradable.png" alt="Scanner readout for Argent (Ready) in |exposed, upgradable⟩ state" width="100%">
      <br>
      <sub><strong>Argent (Ready)</strong> · <code>|exposed, upgradable⟩</code> (amber vector precessing below the equator)</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/scanner-locked.png" alt="Scanner readout for OpenZeppelin in |exposed, locked⟩ state" width="100%">
      <br>
      <sub><strong>OpenZeppelin</strong> · <code>|exposed, locked⟩</code> (coral vector at south pole)</sub>
    </td>
  </tr>
</table>

### Four output states

| State | Detection rule | Meaning |
|---|---|---|
| 🟢 `\|quantum-safe⟩` | Account ABI contains `falcon` | Validates with a lattice-based Falcon-512 signature. |
| 🟡 `\|exposed, upgradable⟩` | Has `__validate__`, uses elliptic-curve signatures, and ABI exposes `"upgrade"`, `upgradeable`, or `upgradable` | Elliptic-curve public key is on-chain, but the contract can upgrade in place (links to `#upgrade` to rehearse on Sepolia). |
| 🔴 `\|exposed, locked⟩` | Has `__validate__`, uses elliptic-curve signatures, and exposes no upgrade entrypoint | Elliptic-curve public key is on-chain and the contract cannot self-upgrade. |
| ⚪ `\|no key⟩` | Undeployed address (`getClassHashAt` not found), or a contract without `__validate__` | No signing key has been deployed at this address, or the contract does not validate transactions. |

### Classification flow

```mermaid
flowchart LR
    Addr["Starknet Address"] --> ClassHash["starknet_getClassHashAt"]
    ClassHash -->|"Not found"| NoKey["|no key⟩ (undeployed)"]
    ClassHash -->|"Deployed"| GetClass["starknet_getClass"]
    GetClass -->|"Legacy Cairo 0 proxy"| Proxy["get_implementation → implementation ABI"]
    GetClass --> Validate{"ABI has __validate__?"}
    Proxy --> Validate
    Validate -->|"No"| NonAcct["|no key⟩ (contract, not an account)"]
    Validate -->|"Yes"| Falcon{"ABI contains falcon?"}
    Falcon -->|"Yes"| Safe["|quantum-safe⟩"]
    Falcon -->|"No"| Upgrade{"ABI has upgrade / upgradeable?"}
    Upgrade -->|"Yes"| Upgradable["|exposed, upgradable⟩"]
    Upgrade -->|"No"| Locked["|exposed, locked⟩"]
```

### Wallet detection & chain reads (`app.js`)

- Runs entirely in the browser using `starknet_getClassHashAt`, `starknet_getClass`, `starknet_getNonce`, and `starknet_call` (`balanceOf` for `STRK` and `ETH`).
- Follows legacy Cairo 0 proxies via `get_implementation` so the implementation class ABI is inspected instead of the proxy stub.
- Identifies wallet families and signer curves from ABI names and view calls:
  - **Argent (Ready)** — queries `get_owner_type` (Stark curve ECDSA, `secp256k1`, `secp256r1` / P-256, Ethereum `secp256k1`, or Passkey / WebAuthn P-256) with fallback to `get_owner`.
  - **Braavos** — queries `get_signers` to count Stark curve ECDSA, `secp256r1` hardware keys, and Passkey / WebAuthn (P-256).
  - **Cartridge Controller** — matched from `controller::` in the ABI (Passkey / WebAuthn P-256 plus session keys).
  - **OpenZeppelin** — matched from `openzeppelin` in the ABI plus `get_public_key`.
  - **Legacy Cairo 0** — Argent (`getSigner`), Braavos (`get_signer` / `get_signers`), or generic Cairo 0 (`get_public_key`).
- Supports shareable `?a=0x…` URLs and includes 5 stored mainnet sample snapshots (block `17,901,461`, Nov 13, 2026: **Argent**, **Braavos**, **OpenZeppelin**, **Controller**, and **Legacy 2022**) that render immediately, refresh live, and act as fallback if RPC requests fail or hit the 15-second timeout.
- After a visitor-initiated scan of an `|exposed, upgradable⟩` account, a small corner card (`#offer`) offers the Sepolia rehearsal: **Try it on Sepolia** scrolls to and highlights `#upgrade`, while **Not now**, `×`, `Escape`, or scrolling to the demo hides it for the rest of the visit (it does not appear for the initial on-load sample, and nothing is stored).

### RPC failover & optional relay (`netlify/functions/rpc.mjs`)

- The scanner tries `/api/rpc` first and rotates across public mainnet RPC endpoints (`starknet-rpc.publicnode.com`, `api.zan.top/public/starknet-mainnet`, `starknet.api.onfinality.io/public`). If the Netlify function is absent, the browser calls the public nodes directly.
- `/api/rpc` is a read-only `POST` JSON-RPC relay (4 KiB body cap, 7-second per-node timeout, `Cache-Control: no-store`) restricted strictly to `starknet_getClassHashAt`, `starknet_getClass`, `starknet_getNonce`, `starknet_call`, and `starknet_blockNumber`. Any other method or batch array returns `403`.
- When `STARKNET_RPC_URL` is configured in Netlify environment variables, the relay tries it first without ever exposing the node URL or API key to the browser.

---

## Cryptography & Verification Cost

Shor's algorithm solves the elliptic-curve discrete logarithm problem across Stark-curve ECDSA, `secp256r1`, `secp256k1`, and Pedersen hashing. Lattice-based signatures such as **Falcon-512** resist Shor's algorithm, at higher `__validate__` verification gas — though Starknet's native account abstraction lets existing accounts swap their validation logic in place without a network hard fork.

<div align="center">
  <img src="./docs/crypto-comparison.png" alt="Figure 5 comparing elliptic curve vs NTRU lattice hiding places and Figure 6 comparing L2 gas verification cost" width="780">
</div>

---

## Sepolia Upgrade Demo

> [!WARNING]
> **Sepolia testnet only · Experimental, unaudited contracts.**
> Starknet mainnet is refused in code: wallet chain IDs are checked against `SN_SEPOLIA` on connect, on account/network change events, and before every send. None of the pinned contract classes is declared on mainnet, so a mainnet upgrade would revert.

<div align="center">
  <img src="./docs/sepolia-upgrade.png" alt="Sepolia hybrid ECDSA and Falcon-512 upgrade demo steps" width="720">
</div>

### Upgrade & hybrid signing pipeline

```mermaid
flowchart LR
    Words["24 Fresh BIP39 Words"] --> ECDSA["STARK-curve ECDSA (m/44'/9004'/0'/0/0)"]
    Words --> Falcon["Falcon-512 (HKDF-SHA512)"]
    ECDSA --> Proof["Poseidon Key-Possession Proof (starknet-pq-register-v1)"]
    Falcon --> Proof
    Proof --> Sim["Unsigned Sepolia Simulation (SKIP_VALIDATE)"]
    Sim --> WalletTx["1 Wallet Transaction (current key signs)"]
    WalletTx --> Hybrid["HybridMigratableAccount (same address & funds)"]
    Hybrid -->|"62-felt ECDSA + Falcon sig"| Accepted["Accepted on Sepolia"]
    Hybrid -->|"2-felt ECDSA-only sig"| Rejected["Rejected in __validate__"]
```

### 6-step workflow & restore

1. **Connect a wallet on Sepolia** — Discovers injected `window.starknet*` extensions and Wallet Standard (`starknet:walletApi`) wallets directly without a third-party picker library, and requests a switch to Sepolia if needed.
2. **Check the account** — Reads wallet class, version, signers, and STRK balance (recommends at least 3 STRK for ~50M–150M L2 gas and links to the Starknet faucet if low), and checks that the migration storage slots (`ecdsa_public_key`, `falcon_public_key`, `Migratable_verifier_class_hash`) are empty.
   - **Eligible accounts**: Ready / Argent (`ArgentAccount`, `ArgentAccountXverse`, `OkxAccount`) `>= 0.3.0` with one Stark-curve owner; Braavos with one Stark-curve signer, zero hardware/passkey signers, and multisig threshold `0`; OpenZeppelin accounts exposing `upgrade(new_class_hash)`.
   - Requires explicit confirmation when existing protections are dropped (Argent guardians / escape hatch, Braavos daily withdrawal limit).
3. **Create post-quantum keys** — Generates 24 fresh English BIP39 words (`crypto.getRandomValues`, 256-bit entropy) in the browser tab and derives both keys, with controls to copy the phrase, download a `.txt` backup, and toggle blur.
4. **Prove backup** — Asks for 3 random word positions; blurs the phrase and unlocks the upgrade once all three match (`beforeunload` warns against leaving before confirmation).
5. **Simulate and upgrade** — Runs an unsigned pre-flight simulation (`starknet_simulateTransactions` with `SKIP_VALIDATE` and `SKIP_FEE_CHARGE`) on Sepolia and estimates gas/STRK cost. Then requests one `wallet_addInvokeTransaction` signed by the account's current key:
   - **Ready / Argent**: one self-call `upgrade(MIGRATABLE_CLASS, MigrationData)`
   - **Braavos / OpenZeppelin**: two self-calls `[upgrade(MIGRATABLE_CLASS), migrate(MigrationData)]`
   - Both include a dual-signed Poseidon proof (`starknet-pq-register-v1`) so mismatched keys revert instead of locking the account.
6. **Use it & test an ECDSA-only attack** — Reads keys and verifier back from Sepolia, signs and sends STRK transfers in-browser with `HybridSigner` (62-felt signature: `[r, s, 60 Falcon felts]`), and offers a zero-cost **Try ECDSA only** check (`estimateInvokeFee` with `skipValidate: false`) proving `__validate__` refuses ECDSA-only signatures.
- **Restore ("Already upgraded?")** — Re-derives keys from a Sepolia address and 24 words, verifies both on-chain keys and the verifier class, clears the words field, and opens the hybrid signing panel.

### Pinned contracts & key profile (`starknet-pq-backup-v0.1`)

| Component | Details |
|---|---|
| `HybridMigratableAccount` (`MIGRATABLE_CLASS`) | `0x5faf94f20ce4b58b22805b4199b889adb302904301890d3d723bea7b62a9f72` — from [`starknet-pq-account`](https://github.com/0xjuno/starknet-pq-account) (`testnet-v1`, commit `4832ddd0`). OpenZeppelin's own Falcon accounts set their key only in the constructor and have no `upgrade`, so this class adds the in-place upgrade path. |
| Default verifier (`VERIFIER_CLASS`) | `0x2255fc213bf39d1df2129c9e068b363f2b11a27b70b4b2c48df8ea4275f1c92` — OpenZeppelin SHAKE-256 Falcon-512 verifier from [`cairo-pq-verifiers`](https://github.com/OpenZeppelin/cairo-pq-verifiers) (commit `bece5c07`). |
| Additional recognized verifier | `0x333aa6a603a1edcf37867d774d65220528e684ed496f5d8a73ce24fcafb0fb1` (SHAKE-256 Falcon-512, Provably Fast small), supported when restoring an already-upgraded account. |
| Sepolia RPC nodes | `starknet-sepolia-rpc.publicnode.com` and `api.zan.top/public/starknet-sepolia/rpc/v0_10` (validated against `chainId === SN_SEPOLIA`). |
| Key derivation (`keys.js`) | **ECDSA**: BIP32 `m/44'/9004'/0'/0/0` → `@scure/starknet` `grindKey`. **Falcon-512**: `HKDF-SHA512(seed, salt="starknet-pq-backup-v0.1", info="falcon-512/noble/account/0", 48 bytes)` → `@noble/post-quantum@0.6.1` `falcon512.keygen`. |
| On-chain packing (`falcon.js`) | **Public key**: `29` felts (`pack(NTT(h))`). **Signature**: `60` felts (`pack(s2 mod q) \|\| salt_a \|\| salt_b \|\| pack(s2 * h mod q)`) over the 32-byte little-endian transaction hash. |

### Lazy loading & key handling

- [`pq/boot.js`](./pq/boot.js) (under 1 KiB) loads on every page visit and imports [`pq/main.js`](./pq/main.js) (~474 KiB: `starknet.js`, `@noble/post-quantum`, `@scure/*`) only after the user checks the warning acknowledgment and clicks **Connect wallet** or **Load the account**. The mainnet scanner has zero dependency on `/pq/`.
- Keys exist only in browser tab memory while the page is open. Nothing is stored or sent, and the page never asks for an existing wallet's recovery words or private keys.

---

## Repository Layout

| Path | Purpose |
|---|---|
| [`index.html`](./index.html), [`styles.css`](./styles.css), [`app.js`](./app.js) | Mainnet quantum risk scanner, educational figures, and page layout (no build step for the scanner). |
| [`netlify/functions/rpc.mjs`](./netlify/functions/rpc.mjs) | Optional read-only mainnet JSON-RPC relay at `/api/rpc`. |
| [`netlify.toml`](./netlify.toml) | Static publish settings, function directory, CSP and security headers, and `/og.png` cache rules. |
| [`pq/`](./pq) | Pre-built ES modules (`boot.js`, `main.js`) and license notices (`NOTICE.txt`, `main.js.LEGAL.txt`) committed so Netlify needs no build step. |
| [`pq-upgrade/`](./pq-upgrade) | Source, `esbuild` bundler, offline unit checks, and read-only Sepolia integration tests for the upgrade demo. |
| [`docs/`](./docs) | README screenshots, live Sepolia promo video (`qdaywatch_promo.mp4`), and video preview thumbnail. |
| [`og.png`](./og.png), [`favicon.svg`](./favicon.svg), [`404.html`](./404.html), [`robots.txt`](./robots.txt) | Social preview card, site icon, 404 page, and crawler directives. |

<details>
<summary><strong>Detailed <code>pq-upgrade/</code> module &amp; test breakdown</strong></summary>

| File | Role |
|---|---|
| [`pq-upgrade/build.mjs`](./pq-upgrade/build.mjs) | Bundles `src/boot.js` and `src/main.js` into `../pq/` and writes `pq/NOTICE.txt`. |
| [`pq-upgrade/src/boot.js`](./pq-upgrade/src/boot.js) | Tiny click-gate loader that keeps heavy PQ/Starknet code off initial page load. |
| [`pq-upgrade/src/main.js`](./pq-upgrade/src/main.js) | UI state machine for the 6-step upgrade flow, restore flow, and transfer / ECDSA-only checks. |
| [`pq-upgrade/src/config.js`](./pq-upgrade/src/config.js) | Pinned Sepolia class hashes, RPC URLs, Voyager/faucet links, and minimum STRK check. |
| [`pq-upgrade/src/wallets.js`](./pq-upgrade/src/wallets.js) | Injected (`window.starknet*`) and Wallet Standard (`starknet:walletApi`) discovery and Sepolia checks. |
| [`pq-upgrade/src/kit.js`](./pq-upgrade/src/kit.js) | Account ABI/storage inspection, migration calldata builders, `HybridSigner`, and on-chain verification helpers. |
| [`pq-upgrade/src/keys.js`](./pq-upgrade/src/keys.js) | BIP39 mnemonic generation/normalization and deterministic ECDSA + Falcon-512 key derivation (`starknet-pq-backup-v0.1`). |
| [`pq-upgrade/src/falcon.js`](./pq-upgrade/src/falcon.js), [`falcon_ntt_roots.json`](./pq-upgrade/src/falcon_ntt_roots.json) | Falcon-512 key/signature packing (`29` pubkey felts, `60` sig felts) for OpenZeppelin's SHAKE-256 verifier. |
| [`pq-upgrade/src/rpc.js`](./pq-upgrade/src/rpc.js) | Sepolia provider selection and unsigned `starknet_simulateTransactions` pre-flight simulation. |
| [`pq-upgrade/test/offline.mjs`](./pq-upgrade/test/offline.mjs) | Offline checks against Sepolia reference vectors, Falcon packing, hybrid signatures, and call layouts. |
| [`pq-upgrade/test/chain.mjs`](./pq-upgrade/test/chain.mjs) | Read-only Sepolia checks simulating Argent, Braavos & OpenZeppelin upgrades and hybrid vs. ECDSA-only transfers. |

</details>

---

## Local Development, Build & Tests

> [!TIP]
> Serve the repository root over HTTP instead of opening `index.html` via `file://`, because `/pq/boot.js` is loaded as an ES module and assets use root-relative paths.

```bash
# Serve the static site locally
python3 -m http.server 8080

# Or run with Netlify Functions (/api/rpc) enabled locally
npx netlify-cli dev
```

After editing anything under `pq-upgrade/src/`, rebuild `pq/` and run the checks:

```bash
cd pq-upgrade
npm ci
npm run build         # rebuilds ../pq/{boot.js,main.js,main.js.LEGAL.txt,NOTICE.txt}
npm test              # offline checks: key vectors, Falcon packing, hybrid sigs, migration call layouts
npm run test:chain    # read-only Sepolia checks: simulates Argent, Braavos & OZ upgrades + hybrid vs. ECDSA-only transfer
```

`test/chain.mjs` sends no transactions and spends no gas. Use `KINDS=argent,braavos,openzeppelin` to filter wallet types and `NODE_USE_ENV_PROXY=1` when running behind an HTTP proxy.

---

## Deploy

- **GitHub Pages:** Live at [`https://binharold.github.io/qdaywatch/`](https://binharold.github.io/qdaywatch/), served directly from branch `main` (`/` root) with `.nojekyll` and relative asset paths. Because GitHub Pages hosts static files only, `/api/rpc` is skipped on `*.github.io` and the browser queries public Starknet RPC nodes directly.
- **Netlify via Git (recommended when you want the `/api/rpc` relay):** Push this repository and choose **Add new site → Import an existing project** in Netlify. Leave the build command empty; `netlify.toml` publishes `.` and configures `netlify/functions`.
- **Netlify drag and drop:** Drop the repository folder onto `https://app.netlify.com/drop`. The scanner and Sepolia demo work, while `/api/rpc` is omitted so the browser queries public nodes directly.
- **Optional private mainnet node (Netlify):** Set `STARKNET_RPC_URL` in Netlify (**Site configuration → Environment variables**) to a keyed Starknet mainnet RPC URL. The relay tries it first without exposing the key to the browser.
- **Link previews (`og:image`):** `index.html` already points `og:image` to `https://binharold.github.io/qdaywatch/og.png`. If you deploy under a different domain, update that `content` URL to match your host.

## Known Limitations & Security Notes

- Wallet families are inferred from ABI names; unfamiliar account classes appear as `Unknown account`.
- Only `STRK` and `ETH` balances are fetched; other tokens, staked positions, and approvals are not counted.
- `|exposed, upgradable⟩` only indicates that an upgrade entrypoint exists in the ABI; shipping a post-quantum class is up to each wallet provider.
- Mainnet Falcon detection has not been tested against a live mainnet Falcon account (upgraded Sepolia accounts expose `falcon` names in their ABI, which matches what `app.js` looks for).
- The upgrade demo runs on Sepolia only with experimental, unaudited contracts. After upgrading, Ready (Argent X) and Braavos can no longer sign for the account, and wallet protections (guardians, withdrawal limits, session keys, paymasters) do not carry over.
- Demo signing keys reside in browser tab memory while open; a compromised page could leak them. Production wallets should sign inside the wallet.
- Public Starknet RPC nodes rate-limit under load.

## Credits & Third-Party Notices

See [`pq/NOTICE.txt`](./pq/NOTICE.txt) and [`pq/main.js.LEGAL.txt`](./pq/main.js.LEGAL.txt) for bundled MIT-licensed packages (`starknet`, `@noble/post-quantum`, `@noble/hashes`, `@noble/curves`, `@noble/ciphers`, `@scure/bip32`, `@scure/bip39`, `@scure/starknet`, `@scure/base`, `lossless-json`). The Sepolia upgrade adapter, key derivation profile, and NTT packing are adapted from [`starknet-pq-account`](https://github.com/0xjuno/starknet-pq-account) (MIT) and verified against OpenZeppelin's [`cairo-pq-verifiers`](https://github.com/OpenZeppelin/cairo-pq-verifiers).
