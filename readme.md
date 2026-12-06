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
| `og.png`, `favicon.svg`, `404.html`, `robots.txt` | Link preview, icon, error page. |

## How it reads the chain

The browser sends public read calls (`getClassHashAt`, `getClass`, `call`, `getNonce`).
It tries `/api/rpc` first. If the relay is not deployed, it calls public nodes directly,
so the site works either way.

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

- Falcon account detection is untested against a live account.
- Only STRK and ETH balances are read.
- Public nodes rate-limit under load.
