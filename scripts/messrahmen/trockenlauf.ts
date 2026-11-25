/** Trockenlauf gegen die Attrappe mit Gegenprobe (siehe trockenlauf-lib.ts). Exit 1, wenn ein Prüfpunkt fehlschlägt.
 *   node scripts/messrahmen/start.mjs trockenlauf */
import { tabelle } from "./kern";
import { fuehreTrockenlaufAus } from "./trockenlauf-lib";

const r = await fuehreTrockenlaufAus({ melde: (t) => console.log(t) });
console.log("\n## richtig (Basis und Präfix-Arm)\n\n" + tabelle(r.richtig.zeilen));
console.log("\n## Gegenprobe falsche Zuordnung\n\n" + tabelle(r.falsch.zeilen));
console.log("\n## Gegenprobe falsche Antwort (Attrappe verdreht)\n\n" + tabelle(r.verdreht.zeilen));
const fehl = r.punkte.filter((p) => !p.ok);
console.log(`\n${r.punkte.length - fehl.length}/${r.punkte.length} Prüfpunkte bestanden`);
process.exit(fehl.length === 0 ? 0 : 1);
