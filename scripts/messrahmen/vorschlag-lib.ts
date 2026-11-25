/**
 * Fragenvorschläge für das Fragenset (Johannes, Welle 38): ein LOKALES Chat-Modell liest zufällige Notizen und schlägt je Notiz eine
 * Suchanfrage und eine Chat-Frage vor; Johannes streicht und ergänzt in der Streichliste.
 *
 * Notizinhalte gehen nur an eine Adresse auf diesem Rechner oder im privaten Netz (`pruefeLokaleAdresse`, vor dem ersten Aufruf). Die
 * Auswahl ordnet `probeOrder` (fester Seed, stabil, wenn der Vault wächst). Die Arten wechseln reihum: eigene Worte, wörtlicher Kern,
 * Englisch, Abschnitt. Für „Abschnitt“ nimmt das Skript nur Notizen mit mindestens drei Chunks (kürzere überspringt es für diesen Platz) und schickt einen mittleren Chunk (die
 * Frage soll nur dieser Abschnitt beantworten), erwartet wird trotzdem die ganze Notiz: der Index kennt nur Notizen.
 */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chunkMarkdown, stripFrontmatter } from "../../src/vendor/kit/chunker";
import { probeOrder } from "../../src/vendor/kit/probe-core";
import { chatAnfrage, pruefeLokaleAdresse } from "./endpunkt";
import { FRAGE_ARTEN, type Frage } from "./kern";

const SYSTEM = "Du hilfst, einen Testsatz für eine Notizsuche zu bauen. Antworte nur mit einem JSON-Objekt, ohne Erklärung.";

const AUFTRAG: Record<(typeof FRAGE_ARTEN)[number], string> = {
  "eigene Worte": "Formuliere so, wie jemand fragt, der sich nur ungefähr an den Inhalt erinnert: eigene Worte, möglichst keine auffälligen Wörter aus dem Text übernehmen. Deutsch.",
  "wörtlicher Kern": "Die Suchanfrage und die Frage müssen einen Namen, ein Kürzel, eine Nummer oder einen Fachbegriff wörtlich aus dem Text enthalten. Deutsch.",
  "Englisch": "Formuliere Suchanfrage und Frage auf Englisch, auch wenn der Text deutsch ist.",
  "Abschnitt": "Der Text ist ein einzelner Abschnitt aus einer längeren Notiz. Frage nach einem Detail, das nur in diesem Abschnitt steht, nicht nach dem Hauptthema der Notiz. Deutsch.",
};

/** Der Nutzertext an das Modell. `TEXT:` markiert den Notizinhalt (die Attrappe liest ihn dort). */
export function vorschlagPrompt(art: (typeof FRAGE_ARTEN)[number], titel: string, text: string): string {
  return [
    AUFTRAG[art],
    'Gib zurück: {"suche": "<Suchanfrage mit 2 bis 6 Wörtern>", "chat": "<eine Frage als ganzer Satz, wie man sie einem Chat-Assistenten stellt>"}.',
    "Die Notiz muss die Frage beantworten. Nenne den Titel der Notiz nicht wörtlich.",
    `TITEL: ${titel}`,
    `TEXT: ${text}`,
  ].join("\n\n");
}

/** Liest `{ suche, chat }` aus einer Modellantwort: Denkblock (`<think>…</think>`) und Code-Zaun weg, dann das erste JSON-Objekt. */
export function leseVorschlag(antwort: string): { suche: string; chat: string } | null {
  const ohne = antwort.replace(/<think>[\s\S]*?<\/think>/g, "");
  const m = /\{[\s\S]*\}/.exec(ohne);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { suche?: unknown; chat?: unknown };
    if (typeof j.suche !== "string" || typeof j.chat !== "string" || j.suche.trim() === "" || j.chat.trim() === "") return null;
    return { suche: j.suche.trim(), chat: j.chat.trim() };
  } catch {
    return null;
  }
}

export interface VorschlagOptionen {
  vault: string;
  indexPfade: readonly string[];
  ausschliessen: readonly string[];
  chatUrl: string;
  chatModell: string;
  n: number;
  seed: number;
  /** Mindestlänge des Notiztexts ohne Frontmatter (Vorgabe 300 Zeichen) */
  mindestens?: number;
  /** höchstens so viele Zeichen Notiztext an das Modell (Vorgabe 6000) */
  hoechstens?: number;
  melde?: (text: string) => void;
}

export interface VorschlagErgebnis { fragen: Frage[]; versucht: number; fehlgeschlagen: number; chatMs: number[] }

export async function schlageFragenVor(o: VorschlagOptionen): Promise<VorschlagErgebnis> {
  await pruefeLokaleAdresse(o.chatUrl);
  const aus = (p: string): boolean => o.ausschliessen.some((e) => e !== "" && p.toLowerCase().startsWith(e.toLowerCase()));
  const reihe = probeOrder(o.indexPfade.filter((p) => !aus(p)).map((path) => ({ path })), o.seed);
  const fragen: Frage[] = [];
  const chatMs: number[] = [];
  let versucht = 0, fehlgeschlagen = 0;
  for (const { path } of reihe) {
    if (fragen.length >= o.n) break;
    let roh: string;
    try { roh = readFileSync(join(o.vault, path), "utf8"); } catch { continue; }
    const text = stripFrontmatter(roh).trim();
    if (text.length < (o.mindestens ?? 300)) continue;
    const chunks = chunkMarkdown(roh);
    const art = FRAGE_ARTEN[fragen.length % FRAGE_ARTEN.length] ?? "eigene Worte";
    if (art === "Abschnitt" && chunks.length < 3) continue;   // ein Abschnitt-Platz wartet auf eine lange Notiz
    const inhalt = art === "Abschnitt" ? (chunks[Math.floor(chunks.length / 2)]?.text ?? text) : text;
    versucht++;
    try {
      const a = await chatAnfrage(o.chatUrl, o.chatModell, SYSTEM, vorschlagPrompt(art, basename(path, ".md"), inhalt.slice(0, o.hoechstens ?? 6000)));
      chatMs.push(a.ms);
      const v = leseVorschlag(a.text);
      if (!v) { fehlgeschlagen++; continue; }
      fragen.push({ id: `F${String(fragen.length + 1).padStart(2, "0")}`, art, suche: v.suche, chat: v.chat, erwartet: [path], aktiv: true });
      o.melde?.(`${fragen.length}/${o.n} (${art})`);
    } catch (e) {
      fehlgeschlagen++;
      o.melde?.(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
      if (fehlgeschlagen >= 5 && fragen.length === 0) throw new Error("fünf Fehlschläge ohne einen Vorschlag: Abbruch (Endpunkt, Modell?)");
    }
  }
  return { fragen, versucht, fehlgeschlagen, chatMs };
}
