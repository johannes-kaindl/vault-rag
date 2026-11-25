/**
 * Messlauf über eine Index-KOPIE: Suche, Chat-Kontext und verwandte Notizen, Recall@1/5/10, MRR, Laufzeit, Indexgröße.
 *
 *   node scripts/messrahmen/start.mjs messlauf --index <kopie>/_vaultrag --endpunkt http://localhost:11434 --modell qwen3-embedding:8b \
 *     --fragen <streichliste.md> --paare <paare.json> --einstellungen <vault>/.obsidian/plugins/vault-retrieval/data.json \
 *     --arme basis,praefix --aus <bericht.md> --json <bericht.json>
 *
 * --praefix "<Text>"  Präfix des Arms `praefix` (Escape \n erlaubt); Vorgabe die Qwen3-Embedding-Vorlage aus der Modellkarte.
 * --ohne-endpunkt     nur Verwandte (kein Embedding-Aufruf).
 * --ohne-tote-zeilen <vault>  Zeilen, deren Notiz im Vault fehlt, für die Messung weglassen (nur im Speicher; misst einen gefegten Index).
 * --ausschliessen <p> zusätzlicher Pfad-Präfix, der in keiner Trefferliste steht (mehrfach).
 * --schwelle-suche / --schwelle-verwandte / --schwelle-chat <n>  Rang, bis zu dem ein Fall besteht (Vorgabe 10, 10, chatK).
 * Ein Modell, das nicht das des Index ist, lehnt der Lauf ab (die Vektoren lägen in einem anderen Raum); --modell-abweichung-erlaubt hebt das auf.
 */
import { readFileSync } from "node:fs";
import { berichtJson, berichtMarkdown } from "./bericht";
import { alleArgs, arg, leseEinstellungen, messdateienImIndex, pflicht, schalter, schreibeAusgabe, zahlArg } from "./cli";
import { embedderFuer } from "./endpunkt";
import { ladeIndexKopie, ohneToteZeilen } from "./index-lesen";
import { leseFragenliste, praefixAusArgument, qwen3Praefix, tabelle, type Teil } from "./kern";
import { fuehreMesslaufAus, type Arm, type Paar } from "./messlauf-lib";

const indexPfad = pflicht("index", "Ordner der Index-Kopie (mit index.bin).");
const ohneEndpunkt = schalter("ohne-endpunkt");
const endpunkt = ohneEndpunkt ? null : pflicht("endpunkt", "Embedding-Endpunkt, z. B. http://localhost:11434 (oder --ohne-endpunkt).");
const modell = ohneEndpunkt ? null : pflicht("modell", "Embedding-Modell, wie es im Index-Kopf steht.");
const fragenDatei = arg("fragen");
const paareDatei = arg("paare");

const geladen = await ladeIndexKopie(indexPfad);
const fegeVault = arg("ohne-tote-zeilen");
let toteZeilen = 0;
if (fegeVault) {
  const g = ohneToteZeilen(geladen.index, fegeVault);
  toteZeilen = g.entfernt;
  geladen.index = g.index;
  console.error(`ohne tote Zeilen: ${toteZeilen} von ${toteZeilen + g.index.count} Zeilen weggelassen (Notiz fehlt im Vault)`);
}
const m = geladen.index.manifest as typeof geladen.index.manifest & { built_at?: string };
if (modell !== null && modell !== m.embedding_model && !schalter("modell-abweichung-erlaubt")) {
  console.error(`ABBRUCH: der Index trägt ${m.embedding_model}, angefragt wäre ${modell}.`);
  process.exit(2);
}
const fragen = fragenDatei ? leseFragenliste(readFileSync(fragenDatei, "utf8")) : [];
const paare = paareDatei ? (JSON.parse(readFileSync(paareDatei, "utf8")) as { paare: Paar[] }).paare : [];
const einstellungen = leseEinstellungen(arg("einstellungen"));
const messdateien = messdateienImIndex(geladen.index.paths, [fragenDatei, paareDatei].filter((d): d is string => d !== undefined));
if (messdateien.length > 0) console.error(`Hinweis: die Messdateien stehen im Index und werden ausgeschlossen: ${messdateien.join(", ")}`);
einstellungen.exclude = [...einstellungen.exclude, ...alleArgs("ausschliessen"), ...messdateien];

const praefix = arg("praefix");
const alleArme: Record<string, Arm> = { basis: { name: "basis", praefix: "" }, praefix: { name: "praefix", praefix: praefix === undefined ? qwen3Praefix() : praefixAusArgument(praefix) } };
const arme = (arg("arme", "basis") ?? "basis").split(",").map((a) => {
  const arm = alleArme[a.trim()];
  if (!arm) { console.error(`unbekannter Arm ${a} (bekannt: ${Object.keys(alleArme).join(", ")})`); process.exit(2); }
  return arm;
});
const schwellen: Partial<Record<Teil, number>> = {};
for (const t of ["suche", "verwandte", "chat"] as const) if (arg(`schwelle-${t}`) !== undefined) schwellen[t] = zahlArg(`schwelle-${t}`, 10);

const ergebnis = await fuehreMesslaufAus({
  index: geladen.index, fragen, paare, embedder: endpunkt && modell ? embedderFuer(endpunkt, modell) : null,
  einstellungen, arme, schwellen, melde: (t) => console.error(t),
});
const kopf = {
  datum: new Date().toISOString().slice(0, 16).replace("T", " "),
  indexModell: m.embedding_model, indexGebaut: m.built_at ?? "", zeilen: geladen.index.count, dim: geladen.index.dim,
  dateiBytes: geladen.dateiBytes, matrixBytes: geladen.matrixBytes, ramBytes: geladen.ramBytes, endpunktModell: modell,
  einstellungen, arme, fragenAktiv: fragen.filter((f) => f.aktiv).length, fragenGestrichen: fragen.filter((f) => !f.aktiv).length, paare: paare.length, toteZeilenWeggelassen: fegeVault ? toteZeilen : null,
};
console.log(tabelle(ergebnis.zeilen));
const aus = arg("aus"), json = arg("json");
if (aus) schreibeAusgabe(aus, berichtMarkdown(kopf, ergebnis), { indexOrdner: geladen.ordner, ueberschreiben: schalter("ueberschreiben") });
if (json) schreibeAusgabe(json, berichtJson(kopf, ergebnis), { indexOrdner: geladen.ordner, ueberschreiben: schalter("ueberschreiben") });
