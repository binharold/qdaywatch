# Quantum Risk Scanner for Starknet

Reads a Starknet account's signature scheme from mainnet and sorts it into one of four
states: quantum-safe, exposed but upgradable, exposed and locked, or no key.

Independent project. Not affiliated with Starknet, StarkWare or the Starknet Foundation.

## What is here

| File | Purpose |
|---|---|
| `index.html`, `styles.css`, `app.js` | The whole site. No build step, no dependencies. |
| `netlify/functions/rpc.mjs` | Optional read-only RPC relay at `/api/rpc`. |
| `netlify.toml` | Security headers (CSP and others) and function settings. |
| `pq/` | Built files of the Sepolia upgrade demo (committed, so Netlify needs no build). |
| `pq-upgrade/` | Source, build script and tests of the upgrade demo. |
| `og.png`, `favicon.svg`, `404.html`, `robots.txt` | Link preview, icon, error page. |

## How it reads the chain

The browser sends public read calls (`getClassHashAt`, `getClass`, `call`, `getNonce`).
It tries `/api/rpc` first. If the relay is not deployed, it calls public nodes directly,
so the site works either way.

## Sepolia upgrade demo ("Make an account quantum-safe")

**Sepolia testnet only. Experimental, unaudited contracts.** A visitor connects Ready (Argent X)
or Braavos on Sepolia, the page creates 24 fresh recovery words in the tab, derives a new
STARK-curve key and a Falcon-512 key from them, asks the visitor to prove the backup, simulates
the upgrade, and then the wallet signs one transaction that upgrades the account in place (same
address, same funds) to a hybrid account. From then on every transaction needs an ECDSA **and** a
Falcon-512 signature. The page can then sign STRK transfers with both keys, show that an
ECDSA-only signature is refused, and reload an upgraded account from its words.

When a visitor scans an account that can upgrade (`|exposed, upgradable⟩`), a small card appears
in the corner offering the Sepolia rehearsal. "Try it on Sepolia" scrolls to the demo; "Not now",
×, Escape or reaching the demo hides it for the rest of the visit. It does not appear for the sample
shown on load, and nothing about it is stored.

- Contracts: `HybridMigratableAccount` from
  [starknet-pq-account](https://github.com/0xjuno/starknet-pq-account) (release `testnet-v1`),
  with OpenZeppelin's SHAKE-256 Falcon-512 verifier from
  [cairo-pq-verifiers](https://github.com/OpenZeppelin/cairo-pq-verifiers). OpenZeppelin's own
  Falcon accounts set their key only in the constructor and have no `upgrade`, so an existing
  account cannot move to them in place; the migratable class adds that path. The class hashes are
  pinned in `pq-upgrade/src/config.js`. None is declared on mainnet, so a mainnet upgrade would
  revert.
- Ready / Argent accounts upgrade with one self-call, `upgrade(class, data)`. Braavos and
  OpenZeppelin accounts use `[upgrade, migrate]`. Both carry a proof signed by the two new keys,
  so a wrong key reverts the transaction instead of locking the account.
- The heavy code (starknet.js, @noble/post-quantum) loads only after a click. `pq/boot.js`, loaded
  on every visit, is under 1 KiB. The scanner does not depend on it.
- Keys live in page memory while the tab is open. Nothing is stored or sent. The page never asks
  for a wallet's existing words or keys.

Rebuild after changing `pq-upgrade/src/`:

```
cd pq-upgrade && npm ci && npm run build
npm test              # offline checks (key vectors read from Sepolia, call layouts)
npm run test:chain    # read-only Sepolia checks: simulates upgrades of real Ready, Braavos
                      # and OpenZeppelin accounts, and a hybrid-signed transfer; sends nothing
```

## Deploy

**Git (recommended, includes the relay):** push this folder to a repository, then in
Netlify choose "Add new site → Import an existing project". Leave the build command empty.

**Drag and drop:** drop this folder on https://app.netlify.com/drop. The site works, but
the relay is not deployed this way; the browser talks to public nodes directly.

## Optional: your own node

Set `STARKNET_RPC_URL` in Netlify (Site configuration → Environment variables) to a keyed
Starknet mainnet RPC URL. The relay tries it first and never sends the key to the browser.

## After the first deploy

Link previews need an absolute image address. In `index.html`, change
`content="/og.png"` to `content="https://YOUR-SITE.netlify.app/og.png"`.

## Known limits

- Falcon account detection is untested against a live mainnet account. (Upgraded Sepolia accounts
  expose Falcon names in their ABI, which is what the scanner looks for.)
- The upgrade demo is Sepolia-only and depends on experimental, unaudited contracts.
- Only STRK and ETH balances are read.
- Public nodes rate-limit under load.
