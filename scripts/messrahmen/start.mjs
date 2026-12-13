// Startet ein Skript des Messrahmens: bündelt `scripts/messrahmen/<name>.ts` mit esbuild (die Quellen in src/ importieren ohne
// Dateiendung, Node allein löst das nicht auf) nach node_modules/.cache/messrahmen/ und führt es mit den übrigen Argumenten aus.
//   node scripts/messrahmen/start.mjs <messlauf|varianten-index|wikilink-paare|fragen-vorschlag|attrappe|trockenlauf> [--argumente …]
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const hier = dirname(fileURLToPath(import.meta.url));
const name = process.argv[2] ?? "";
const NAMEN = ["messlauf", "wikilink-paare", "fragen-vorschlag", "attrappe", "trockenlauf", "varianten-index"];
if (!NAMEN.includes(name)) {
  console.error(`Aufruf: node scripts/messrahmen/start.mjs <${NAMEN.join("|")}> [--argumente …]`);
  process.exit(2);
}
const quelle = join(hier, `${name}.ts`);
if (!existsSync(quelle)) { console.error(`fehlt: ${quelle}`); process.exit(2); }
const ziel = resolve(hier, "../../node_modules/.cache/messrahmen", `${name}.mjs`);
await build({ entryPoints: [quelle], bundle: true, platform: "node", format: "esm", outfile: ziel, logLevel: "warning", external: ["obsidian"] });
const r = spawnSync(process.execPath, [ziel, ...process.argv.slice(3)], { stdio: "inherit" });
process.exit(r.status ?? 1);
