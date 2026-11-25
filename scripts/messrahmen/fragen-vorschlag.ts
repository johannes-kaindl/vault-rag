/**
 * Fragenvorschläge mit einem LOKALEN Chat-Modell als Streichliste (siehe vorschlag-lib.ts). Die Adresse muss localhost oder ein privates
 * Netz sein, sonst bricht das Skript vor dem ersten Aufruf ab. Die Streichliste enthält Notizinhalt in Fragen: sie gehört ins Cockpit.
 *
 *   node scripts/messrahmen/start.mjs fragen-vorschlag --vault <vault> --index <kopie>/_vaultrag --chat-url http://localhost:1234 \
 *     --chat-modell <id wie in LM Studio> --aus <cockpit>/fragen.md [--n 48] [--seed 20261125] [--einstellungen <data.json>]
 */
import { alleArgs, arg, leseEinstellungen, pflicht, schalter, schreibeAusgabe, zahlArg } from "./cli";
import { ladeIndexKopie } from "./index-lesen";
import { schreibeFragen } from "./kern";
import { schlageFragenVor } from "./vorschlag-lib";

const vault = pflicht("vault", "Vault-Ordner.");
const geladen = await ladeIndexKopie(pflicht("index", "Ordner der Index-Kopie (die Auswahl zieht nur Notizen, die im Index stehen)."));
const chatUrl = pflicht("chat-url", "lokaler Chat-Endpunkt.");
const chatModell = pflicht("chat-modell", "Modell-ID am Chat-Endpunkt.");
const aus = pflicht("aus", "Zieldatei (Markdown) im Cockpit.");
const seed = zahlArg("seed", 20261125);
const n = zahlArg("n", 48);
const ausschliessen = [...leseEinstellungen(arg("einstellungen")).exclude, ...alleArgs("ausschliessen")];
const r = await schlageFragenVor({ vault, indexPfade: geladen.index.paths, ausschliessen, chatUrl, chatModell, n, seed, melde: (t) => console.error(t) });
const heute = new Date().toISOString().slice(0, 10);
const md = [
  "---",
  `title: Fragenset Messrahmen vault-rag (Vorschläge ${heute})`,
  "type: 📐 SDD",
  "rolle: messdaten",
  `created: ${heute}`,
  "tags: [sdd, messrahmen, welle-38]",
  "---",
  "",
  "# Fragenset Messrahmen vault-rag",
  "",
  `Vorschläge von \`${chatModell}\` aus ${r.versucht} zufälligen Notizen (Seed ${seed}), ${r.fehlgeschlagen} ohne brauchbare Antwort. Streichen: Kästchen leeren. Ändern: den Text hinter „suche:“ oder „chat:“ umschreiben. Ergänzen: eine Zeile im selben Format mit neuer ID anfügen; mehrere erwartete Notizen durch Komma, jede in Backticks. Pfade stehen absichtlich nicht als Wikilink: die Liste liegt im Vault und würde sonst die Wikilink-Messlatte verändern.`,
  "",
  schreibeFragen(r.fragen),
  "",
].join("\n");
schreibeAusgabe(aus, md, { indexOrdner: geladen.ordner, ueberschreiben: schalter("ueberschreiben") });
console.log(`${r.fragen.length} Vorschläge → ${aus}`);
