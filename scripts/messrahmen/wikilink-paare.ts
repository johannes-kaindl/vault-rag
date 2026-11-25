/**
 * Zieht Wikilink-Paare (A → B) aus einem Vault als Messlatte für „verwandte Notizen“ (siehe paare-lib.ts). Liest die Notizen des Vaults
 * (nur lesend), schreibt die Stichprobe als JSON. Die Ausgabe enthält Pfade aus dem Vault: sie gehört ins Cockpit, nicht ins Repo.
 *
 *   node scripts/messrahmen/start.mjs wikilink-paare --vault <vault> --index <kopie>/_vaultrag --aus <cockpit>/paare.json \
 *     [--einstellungen <data.json>] [--n 300] [--seed 20261125] [--je-ziel 3] [--ausschliessen <präfix>]…
 */
import { alleArgs, arg, leseEinstellungen, pflicht, schalter, schreibeAusgabe, zahlArg } from "./cli";
import { ladeIndexKopie } from "./index-lesen";
import { zieheWikilinkPaare } from "./paare-lib";

const vault = pflicht("vault", "Vault-Ordner, aus dem die Links gelesen werden.");
const geladen = await ladeIndexKopie(pflicht("index", "Ordner der Index-Kopie."));
const aus = pflicht("aus", "Zieldatei (JSON) im Cockpit.");
const seed = zahlArg("seed", 20261125);
const ausschliessen = [...leseEinstellungen(arg("einstellungen")).exclude, ...alleArgs("ausschliessen")];
const { paare, zaehlung } = zieheWikilinkPaare({ vault, indexPfade: geladen.index.paths, ausschliessen, n: zahlArg("n", 300), seed, jeZiel: zahlArg("je-ziel", 3) });
schreibeAusgabe(aus, JSON.stringify({ erzeugt: new Date().toISOString(), seed, ausschliessen, zaehlung, paare }, null, 1), { indexOrdner: geladen.ordner, ueberschreiben: schalter("ueberschreiben") });
console.log(`Notizen im Vault ${zaehlung.notizenImVault}, gelesen (im Index) ${zaehlung.gelesen}, Links ${zaehlung.links}, aufgelöst ${zaehlung.aufgeloest}, Paare ${zaehlung.paareGesamt}, Stichprobe ${zaehlung.stichprobe} → ${aus}`);
