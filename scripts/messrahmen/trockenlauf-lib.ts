/**
 * Trockenlauf des Messrahmens gegen die Attrappe, mit Gegenprobe in beiden Richtungen (CORE-TEST-01, CORE-TEST-24):
 *
 *  1. richtig: Fixture-Index aus erfundenen Notizen, Fragen mit passender Notiz → jede gültige Frage besteht auf Rang 1.
 *  2. falsche Zuordnung: dieselben Fragen, die erwarteten Notizen reihum vertauscht → keine besteht.
 *  3. falsche Antwort: die Attrappe im Modus `verdreht` (Anfragevektoren mit verkehrtem Vorzeichen) → keine Suche und kein Chat besteht.
 *  4. Präfix-Arm: der Präfix kommt am Endpunkt an, die Basis-Anfragen tragen ihn nicht.
 *  5. Original-Sperre: ein Index-Ordner neben `.obsidian/` wird nicht gelesen.
 *  6. Fragenvorschläge über die Attrappe: lesbar, zurückschreibbar, messbar.
 *
 * Läuft aus dem Repo-Wurzelordner (der Fixture-Pfad ist relativ dazu); schreibt nur in ein Wegwerf-Verzeichnis unter dem System-Temp.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ATTRAPPE_MODELL, baueFixtureIndex, starteAttrappe } from "./attrappe-lib";
import { embedderFuer, pruefeLokaleAdresse } from "./endpunkt";
import { ladeIndexKopie } from "./index-lesen";
import { leseFragenliste, qwen3Praefix, schreibeFragen, type Frage, type Teil, type Zeile } from "./kern";
import { fuehreMesslaufAus, type Einstellungen, type MesslaufErgebnis } from "./messlauf-lib";
import { zieheWikilinkPaare } from "./paare-lib";
import { schlageFragenVor } from "./vorschlag-lib";

export interface Pruefpunkt { name: string; ok: boolean; detail: string }
export interface TrockenlaufErgebnis { punkte: Pruefpunkt[]; richtig: MesslaufErgebnis; falsch: MesslaufErgebnis; verdreht: MesslaufErgebnis }

/** Der Fixture-Index hat neun Notizen: „unter den ersten 10“ bestünde dort immer. Darum verlangt der Trockenlauf Rang 1 (Suche und
 *  Verwandte Schwelle 1, Chat-Kontext eine Notiz), und minSim ist 0: die Attrappe ist ein Wortbeutel, eine Anfrage aus drei Wörtern liegt
 *  gegen das Mittel einer Notiz aus fünfzig Wörtern bei Kosinus 0,25 und fiele sonst unter die Vorgabe 0,3, ohne etwas über den Läufer zu
 *  sagen. */
const EINST: Einstellungen = { k: 20, minSim: 0, exclude: [], chatK: 1 };
const SCHWELLEN = { suche: 1, verwandte: 1 } as const;

function zeile(e: MesslaufErgebnis, teil: Teil, arm = "basis"): Zeile | undefined {
  return e.zeilen.find((z) => z.teil === teil && z.arm === arm);
}

/** Die erwarteten Notizen der aktiven, gültigen Fragen reihum verschoben: jede Frage erwartet die Notiz der nächsten. */
export function vertauscheErwartung(fragen: readonly Frage[]): Frage[] {
  const aktiv = fragen.filter((f) => f.aktiv && f.erwartet.length > 0);
  return fragen.map((f) => {
    const i = aktiv.indexOf(f);
    return i < 0 ? f : { ...f, erwartet: aktiv[(i + 1) % aktiv.length]?.erwartet ?? [] };
  });
}

const normal = (f: Frage): unknown[] => [f.id, f.art, f.suche ?? null, f.chat ?? null, f.erwartet, f.aktiv];

export async function fuehreTrockenlaufAus(o: { fixture?: string; melde?: (t: string) => void } = {}): Promise<TrockenlaufErgebnis> {
  const fixture = resolve(o.fixture ?? "scripts/messrahmen/fixture");
  const tmp = mkdtempSync(join(tmpdir(), "vault-rag-messrahmen-"));
  const vault = join(fixture, "vault");
  const punkte: Pruefpunkt[] = [];
  const punkt = (name: string, ok: boolean, detail: string): void => { punkte.push({ name, ok, detail }); o.melde?.(`${ok ? "ok  " : "FEHL"} ${name}: ${detail}`); };
  const richtigA = await starteAttrappe();
  const verdrehtA = await starteAttrappe({ modus: "verdreht" });
  try {
    const kopie = join(tmp, "kopie", "_vaultrag");
    const pfade = baueFixtureIndex(vault, kopie);
    const geladen = await ladeIndexKopie(kopie);
    const fragen = leseFragenliste(readFileSync(join(fixture, "fragen.md"), "utf8"));
    const { paare } = zieheWikilinkPaare({ vault, indexPfade: pfade, ausschliessen: [], n: 50, seed: 20261125 });
    const arme = [{ name: "basis", praefix: "" }, { name: "praefix", praefix: qwen3Praefix() }];

    // 1. richtig
    const richtig = await fuehreMesslaufAus({ index: geladen.index, fragen, paare, embedder: embedderFuer(richtigA.url, ATTRAPPE_MODELL), einstellungen: EINST, schwellen: SCHWELLEN, arme });
    const s = zeile(richtig, "suche"), c = zeile(richtig, "chat"), v = zeile(richtig, "verwandte");
    punkt("richtig: Suche", s !== undefined && s.masse.n === 6 && s.masse.r1 === 1 && s.bestanden === 6 && s.ungueltig === 1,
      `n ${s?.masse.n}, Recall@1 ${s?.masse.r1}, bestanden ${s?.bestanden}, ungültig ${s?.ungueltig} (erwartet 6, 1, 6, 1)`);
    punkt("richtig: Chat-Kontext", c !== undefined && c.masse.n === 5 && c.masse.r1 === 1 && c.bestanden === 5 && c.ungueltig === 2,
      `n ${c?.masse.n}, Recall@1 ${c?.masse.r1}, bestanden ${c?.bestanden}, ungültig ${c?.ungueltig} (erwartet 5, 1, 5, 2)`);
    const sr = richtig.urteile.find((u) => u.teil === "verwandte" && u.id === "Küche/Sauerteig ansetzen.md → Küche/Roggenbrot backen.md");
    punkt("richtig: Verwandte", v !== undefined && paare.length >= 3 && sr?.bestanden === true,
      `${paare.length} Paare, Sauerteig → Roggenbrot ${sr?.grund ?? "fehlt"}`);

    // 4. Präfix-Arm erreicht den Endpunkt
    const mitPraefix = richtigA.eingaben.filter((t) => t.startsWith("Instruct: ")).length;
    const ohne = richtigA.eingaben.filter((t) => !t.startsWith("Instruct: ")).length;
    punkt("Präfix-Arm am Endpunkt", mitPraefix === 11 && ohne === 11, `${mitPraefix} Eingaben mit Präfix, ${ohne} ohne (erwartet je 11: 6 Suche + 5 Chat)`);

    // 2. falsche Zuordnung
    const falsch = await fuehreMesslaufAus({ index: geladen.index, fragen: vertauscheErwartung(fragen), paare: [], embedder: embedderFuer(richtigA.url, ATTRAPPE_MODELL), einstellungen: EINST, schwellen: SCHWELLEN, arme: [arme[0] ?? { name: "basis", praefix: "" }] });
    const fs = zeile(falsch, "suche"), fc = zeile(falsch, "chat");
    punkt("Gegenprobe falsche Zuordnung", fs !== undefined && fc !== undefined && fs.bestanden === 0 && fc.bestanden === 0 && fs.masse.r1 === 0,
      `Suche bestanden ${fs?.bestanden}/${fs?.masse.n}, Chat bestanden ${fc?.bestanden}/${fc?.masse.n} (erwartet 0)`);

    // 3. falsche Antwort des Endpunkts
    const verdreht = await fuehreMesslaufAus({ index: geladen.index, fragen, paare: [], embedder: embedderFuer(verdrehtA.url, ATTRAPPE_MODELL), einstellungen: EINST, schwellen: SCHWELLEN, arme: [arme[0] ?? { name: "basis", praefix: "" }] });
    const vs = zeile(verdreht, "suche"), vc = zeile(verdreht, "chat");
    punkt("Gegenprobe falsche Antwort", vs !== undefined && vc !== undefined && vs.bestanden === 0 && vs.masse.n === 6 && vc.bestanden === 0 && vc.masse.n === 5,
      `Suche bestanden ${vs?.bestanden}/${vs?.masse.n}, Chat bestanden ${vc?.bestanden}/${vc?.masse.n} (erwartet 0/6, 0/5)`);

    // 5. Original-Sperre
    const live = join(tmp, "vault-mit-obsidian");
    mkdirSync(join(live, ".obsidian"), { recursive: true });
    cpSync(kopie, join(live, "_vaultrag"), { recursive: true });
    let gesperrt = "";
    try { await ladeIndexKopie(join(live, "_vaultrag")); } catch (e) { gesperrt = e instanceof Error ? e.message : String(e); }
    punkt("Original-Sperre", gesperrt.includes("Live-Index"), gesperrt === "" ? "gelesen, nicht gesperrt" : "verweigert");

    // 6. Fragenvorschläge über die Attrappe
    let fremd = "";
    try { await pruefeLokaleAdresse("http://8.8.8.8:1234"); } catch (e) { fremd = e instanceof Error ? e.message : String(e); }
    const vor = await schlageFragenVor({ vault, indexPfade: pfade, ausschliessen: [], chatUrl: richtigA.url, chatModell: ATTRAPPE_MODELL, n: 4, seed: 20261125 });
    const zurueck = leseFragenliste(schreibeFragen(vor.fragen));
    const gleich = JSON.stringify(zurueck.map(normal)) === JSON.stringify(vor.fragen.map(normal));
    const messbar = await fuehreMesslaufAus({ index: geladen.index, fragen: zurueck, paare: [], embedder: embedderFuer(richtigA.url, ATTRAPPE_MODELL), einstellungen: EINST, schwellen: SCHWELLEN, arme: [arme[0] ?? { name: "basis", praefix: "" }] });
    const ms = zeile(messbar, "suche");
    punkt("Fragenvorschläge", fremd.startsWith("Verweigert") && vor.fragen.length === 4 && gleich && ms?.ungueltig === 0 && ms.masse.n === 4,
      `öffentliche Adresse ${fremd.startsWith("Verweigert") ? "verweigert" : "NICHT verweigert"}; ${vor.fragen.length} Vorschläge (${vor.fragen.map((f) => f.art).join(", ")}), Rundweg ${gleich ? "gleich" : "verschieden"}, Suche bestanden ${ms?.bestanden}/${ms?.masse.n}`);

    return { punkte, richtig, falsch, verdreht };
  } finally {
    await richtigA.schliesse();
    await verdrehtA.schliesse();
    rmSync(tmp, { recursive: true, force: true });
  }
}
