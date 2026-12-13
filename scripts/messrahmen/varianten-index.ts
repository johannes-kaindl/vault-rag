/**
 * Dokument-Varianten messen: Korpus einmal einbetten (Zwischenspeicher), daraus je Variante einen Index im Speicher bauen und mit denselben
 * Fragen und Paaren wie `messlauf` messen. Korpus = die Notizen der Index-Kopie (`--index`), gelesen aus `--vault`; so ist die Menge
 * dieselbe wie in der Basis-Zeile (dort `--ohne-tote-zeilen <vault>` setzen). Gelesen wird nur; Notiztext geht nur an localhost oder ein privates Netz.
 *
 *   node scripts/messrahmen/start.mjs varianten-index --index <kopie>/_vaultrag --vault <vault> --endpunkt http://localhost:11434 \
 *     --modell qwen3-embedding:8b --fragen <streichliste.md> --paare <paare.json> --einstellungen <vault>/.obsidian/plugins/vault-retrieval/data.json \
 *     --aus <bericht.md> --json <bericht.json>
 *
 * --varianten a,b     Vorgabe alle 15: {roh,pfad}-{mittel,max}-{256,512,1024} und ganz-{256,512,1024}.
 * --arme basis,praefix  Anfrage-Arme (Vorgabe beide; das Plugin setzt für Qwen3 den Präfix vor die Suche). --praefix wie bei `messlauf`.
 * --speicher <ordner> Zwischenspeicher der Vektoren (Vorgabe ~/tmp/vault-rag-messrahmen). Ein zweiter Lauf bettet Bekanntes nicht neu ein.
 * --nur-zaehlen       kein Endpunkt: Notizen, Texte und Zeichen je Text-Art (Grundlage der Dauer).
 * --nur-einbetten     Zwischenspeicher füllen, nicht messen.
 * --ausschliessen, --schwelle-*, --ueberschreiben, --modell-abweichung-erlaubt wie bei `messlauf`.
 * Die Spalte „Einbetten ms“ misst hier den Zwischenspeicher, nicht das Modell.
 *
 * Zeilen für die Modell-Runde. `K` = Befehl oben. Voraussetzung für 1 bis 3: Index-Kopie von Pallas, Fragen und Paare aus `_SDD/messrahmen/`,
 * Basislauf `messlauf` gefahren, Johannes' Freigabe, Ollama frei von fremdem Verkehr, Netzteil, rund 1,5 GB frei unter ~/tmp und 4 GB RAM.
 * Umfang gezählt am 2026-12-13 (Pallas, 15.236 Notizen): roh 158.292 Texte / 108 Mio. Zeichen, pfad 171.100 / 138 Mio., ganz 14.916 / 101 Mio.
 * Die Dauern sind NICHT gemessen (angenommen 1000 bis 3000 Token/s); der Lauf meldet nach jedem Stapel seine Hochrechnung.
 *
 *  0. Zählen  `K --nur-zaehlen` · 1 bis 2 min, ohne Modell · entscheidet: Umfang und Zeitfenster der Läufe 1 bis 3.
 *  1. roh     `K --varianten roh-mittel-256,roh-mittel-512,roh-mittel-1024,roh-max-256,roh-max-512,roh-max-1024` · 3 bis 10 h Einbetten,
 *             dazu geschätzt 1 bis 3 h Rechnen für die `max`-Verwandten (alle Chunk-Paare) · entscheidet: Bleibt das Chunk-Mittel oder
 *             zählt der beste Chunk, und lohnen 512/1024 Dimensionen. `roh-mittel-256` muss die Basis-Zeile von `messlauf`
 *             (mit `--ohne-tote-zeilen`) treffen, sonst gilt keine Zeile.
 *  2. pfad    `K --varianten pfad-mittel-256,pfad-mittel-512,pfad-mittel-1024,pfad-max-256,pfad-max-512,pfad-max-1024` · 4 bis 13 h
 *             Einbetten, Rechnen wie 1 · entscheidet: Titel und Überschriftenpfad vor den Chunk (Formatwechsel mit Voll-Reindex) ja/nein.
 *  3. ganz    `K --varianten ganz-256,ganz-512,ganz-1024` · 3 bis 9 h (ein Text je Notiz; einteilige Notizen liegen nach Lauf 1 schon im
 *             Speicher) · entscheidet: ganzer Text statt Mittel. 1.952 Notizen haben über 12.000 Zeichen und werden vom Server vermutlich
 *             still abgeschnitten; das gehört zum Urteil.
 *  Reicht ein Nachtfenster nicht: Lauf abbrechen und neu starten (der Speicher setzt fort) oder mit `--nur-einbetten` über mehrere füllen.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { berichtJson } from "./bericht";
import { alleArgs, arg, leseArme, leseEinstellungen, leseSchwellen, messdateienImIndex, pflicht, schalter, schreibeAusgabe } from "./cli";
import { embedderFuer, pruefeLokaleAdresse } from "./endpunkt";
import { ladeIndexKopie } from "./index-lesen";
import { leseFragenliste, tabelle } from "./kern";
import type { Paar } from "./messlauf-lib";
import { dateiSpeicher } from "./vektor-speicher";
import { einbettTexte, fuehreVariantenAus, mitSpeicher, variantenAusArgument, type Notiz, type TextArt } from "./varianten-lib";

/** Ab so vielen Zeichen kann ein Text über dem Kontext des Modells liegen (rund 4000 Token). */
const LANG = 12_000;

const vault = pflicht("vault", "Vault-Wurzel, aus der die Notizen gelesen werden.");
const geladen = await ladeIndexKopie(pflicht("index", "Ordner der Index-Kopie (mit index.bin)."));
const nurZaehlen = schalter("nur-zaehlen");
const varianten = variantenAusArgument(arg("varianten"));
const arten: TextArt[] = [...new Set(varianten.map((v) => v.text))];

const notizen: Notiz[] = [];
let fehlend = 0, leer = 0;
for (const pfad of geladen.index.paths) {
  let markdown: string;
  try { markdown = readFileSync(join(vault, pfad), "utf8"); } catch { fehlend++; continue; }
  if (einbettTexte(pfad, markdown, "ganz").length === 0) { leer++; continue; }
  notizen.push({ pfad, markdown });
}
console.error(`Korpus: ${notizen.length} Notizen (${fehlend} fehlen im Vault, ${leer} ohne Text)`);
if (notizen.length === 0) { console.error("ABBRUCH: kein Text. Passt --vault zur Index-Kopie?"); process.exit(2); }
const jeArt = new Map<TextArt, string[]>(arten.map((a) => [a, [...new Set(notizen.flatMap((n) => einbettTexte(n.pfad, n.markdown, a)))]]));
for (const [a, texte] of jeArt) {
  const zeichen = texte.reduce((s, t) => s + t.length, 0);
  console.log(`${a}: ${texte.length} Texte, ${zeichen} Zeichen, ${texte.filter((t) => t.length > LANG).length} über ${LANG} Zeichen`);
}
if (nurZaehlen) process.exit(0);

const endpunkt = pflicht("endpunkt", "Embedding-Endpunkt, z. B. http://localhost:11434.");
const modell = pflicht("modell", "Embedding-Modell, wie es im Index-Kopf steht.");
if (modell !== geladen.index.manifest.embedding_model && !schalter("modell-abweichung-erlaubt")) {
  console.error(`ABBRUCH: der Index trägt ${geladen.index.manifest.embedding_model}, angefragt wäre ${modell}.`);
  process.exit(2);
}
await pruefeLokaleAdresse(endpunkt);
const speicher = dateiSpeicher(join(arg("speicher", join(homedir(), "tmp", "vault-rag-messrahmen"))!, `${modell.replace(/[^\w.-]+/g, "_")}.vec`));
let start = performance.now();
const embedder = mitSpeicher(embedderFuer(endpunkt, modell), speicher, (fertig, offen) => {
  if (offen <= 32) return;   // Anfragen
  const min = (performance.now() - start) / 60_000;
  process.stderr.write(`\r${fertig}/${offen} Texte, ${min.toFixed(1)} min, Rest etwa ${((min / fertig) * (offen - fertig)).toFixed(0)} min   `);
});
for (const [a, texte] of jeArt) {
  console.error(`\nEinbetten ${a} (im Speicher: ${speicher.anzahl()})`);
  start = performance.now();
  await embedder.embed(texte);
}
if (schalter("nur-einbetten")) process.exit(0);

const fragenDatei = arg("fragen"), paareDatei = arg("paare");
const fragen = fragenDatei ? leseFragenliste(readFileSync(fragenDatei, "utf8")) : [];
const paare = paareDatei ? (JSON.parse(readFileSync(paareDatei, "utf8")) as { paare: Paar[] }).paare : [];
if (fragen.length === 0 && paare.length === 0) { console.error("ABBRUCH: weder --fragen noch --paare."); process.exit(2); }
const einstellungen = leseEinstellungen(arg("einstellungen"));
einstellungen.exclude = [...einstellungen.exclude, ...alleArgs("ausschliessen"),
  ...messdateienImIndex(geladen.index.paths, [fragenDatei, paareDatei].filter((d): d is string => d !== undefined))];
const arme = leseArme("basis,praefix");

const ergebnis = await fuehreVariantenAus({
  notizen, varianten, modell, embedder, fragen, paare, einstellungen, arme, schwellen: leseSchwellen(), melde: (t) => console.error(t),
});
const t = tabelle(ergebnis.zeilen);
console.log(t);
const kopf = {
  datum: new Date().toISOString().slice(0, 16).replace("T", " "), indexModell: modell, indexGebaut: "", zeilen: notizen.length, dim: 0,
  dateiBytes: 0, matrixBytes: 0, ramBytes: 0, endpunktModell: modell, einstellungen, arme,
  fragenAktiv: fragen.filter((f) => f.aktiv).length, fragenGestrichen: fragen.filter((f) => !f.aktiv).length, paare: paare.length,
};
const aus = arg("aus"), json = arg("json");
const schreiben = { indexOrdner: geladen.ordner, ueberschreiben: schalter("ueberschreiben") };
if (aus) {
  schreibeAusgabe(aus, [`# Dokument-Varianten vault-rag ${kopf.datum}`, "", `- Korpus: ${notizen.length} Notizen, Modell \`${modell}\``,
    `- Einstellungen: k ${einstellungen.k}, minSim ${einstellungen.minSim}, chatK ${einstellungen.chatK}`,
    `- Fragen: ${kopf.fragenAktiv} aktiv; Wikilink-Paare: ${paare.length}`, "", t, ""].join("\n"), schreiben);
}
if (json) schreibeAusgabe(json, berichtJson(kopf, ergebnis), schreiben);
