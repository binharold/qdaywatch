// Builds the static files the site serves from /pq/. The site itself has no build step, so the
// output is committed: run `npm ci && npm run build` here after changing anything under src/.
//   /pq/boot.js   tiny, loaded on every visit; waits for a click
//   /pq/main.js   the demo (starknet.js, @noble/post-quantum, ...), loaded on demand
import { build } from "esbuild";
import { mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../pq");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const common = {
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
};

await build({ ...common, entryPoints: [resolve(here, "src/boot.js")], outfile: resolve(out, "boot.js"), external: ["./main.js"] });
const main = await build({ ...common, entryPoints: [resolve(here, "src/main.js")], outfile: resolve(out, "main.js"), legalComments: "linked", metafile: true });

const pkgs = new Set();
for (const input of Object.keys(main.metafile.inputs)) {
  const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g);
  if (m) pkgs.add(m[m.length - 1].replace(/^node_modules\/|\/$/g, ""));
}
const notices = ["Third-party code bundled into /pq/main.js (see main.js.LEGAL.txt for the license texts esbuild found):", ""];
for (const p of [...pkgs].sort()) {
  const json = JSON.parse(await readFile(resolve(here, "node_modules", p, "package.json"), "utf8").catch(() => "{}"));
  notices.push(`- ${p} ${json.version || ""} (${json.license || "see package"})`);
}
notices.push("", "Adapted from starknet-pq-account (https://github.com/0xjuno/starknet-pq-account), MIT License,",
  "Copyright (c) 2026 starknet-pq-account contributors: src/falcon.js, src/keys.js, src/kit.js, src/falcon_ntt_roots.json.", "");
await writeFile(resolve(out, "NOTICE.txt"), notices.join("\n"));

for (const f of ["boot.js", "main.js"]) {
  const buf = await readFile(resolve(out, f));
  console.log(`${f.padEnd(8)} ${(buf.length / 1024).toFixed(1).padStart(7)} KiB  sha256 ${createHash("sha256").update(buf).digest("hex").slice(0, 16)}`);
}
