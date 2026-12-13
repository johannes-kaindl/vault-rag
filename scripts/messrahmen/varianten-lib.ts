/**
 * Dokument-Varianten des Index für den Messrahmen: dieselben Notizen, anders eingebettet und zusammengelegt, ohne Obsidian und ohne eigene
 * Fassung von Chunking, Vektorpack oder Metrik (`chunkMarkdown`, `toIndexVector`, `quantizeInt8`, `parseIndex` aus `src/vendor/`,
 * Messung über `fuehreMesslaufAus`). Das Einbetten kommt von außen als `Embedder`; ein Zwischenspeicher hält je Text die ersten
 * `BEHALTEN` Werte (Matryoshka: erst bei 1024 kürzen und später auf 256 ist dasselbe wie gleich auf 256).
 *
 * Variante = Text × Zusammenlegung × Dimension:
 *  - Text `roh`: die Chunks, wie das Plugin sie einbettet (Kontrolle). `pfad`: davor Titel und Überschriftenpfad. `ganz`: die ganze Notiz als ein Text.
 *  - Zusammenlegung `mittel`: eine Zeile je Notiz (Plugin heute). `max`: eine Zeile je Chunk, die Notiz zählt mit ihrem besten Chunk.
 */
import { createHash } from "node:crypto";
import { chunkMarkdown, stripFrontmatter } from "../../src/vendor/kit/chunker";
import { toIndexVector } from "../../src/vendor/kit/embed-vector";
import type { Embedder } from "../../src/vendor/kit/embeddings-client";
import { listFences } from "../../src/vendor/kit/fences";
import { parseIndex, quantizeInt8, type IndexManifest, type VectorIndex } from "../../src/vendor/kit/vector-index";
import { pruefe, zeilen } from "./kern";
import { fuehreMesslaufAus, type MesslaufErgebnis, type MesslaufOptionen } from "./messlauf-lib";

/** So viele Werte je Vektor hält der Zwischenspeicher: die größte gemessene Dimension. */
export const BEHALTEN = 1024;
const STAPEL = 32;

export type TextArt = "roh" | "pfad" | "ganz";
export interface Variante { name: string; text: TextArt; aggregation: "mittel" | "max"; dim: number }

const DIMS = [256, 512, 1024] as const;
export const VARIANTEN: readonly Variante[] = [
  ...(["roh", "pfad"] as const).flatMap((text) => (["mittel", "max"] as const).flatMap((aggregation) =>
    DIMS.map((dim) => ({ name: `${text}-${aggregation}-${dim}`, text, aggregation, dim })))),
  ...DIMS.map((dim) => ({ name: `ganz-${dim}`, text: "ganz" as const, aggregation: "mittel" as const, dim })),
];

/** `--varianten a,b`: ohne Angabe alle; ein unbekannter Name ist ein Fehler, kein stilles Weglassen. */
export function variantenAusArgument(roh?: string): Variante[] {
  if (roh === undefined) return [...VARIANTEN];
  return roh.split(",").map((n) => {
    const v = VARIANTEN.find((x) => x.name === n.trim());
    if (!v) throw new Error(`unbekannte Variante ${n} (bekannt: ${VARIANTEN.map((x) => x.name).join(", ")})`);
    return v;
  });
}

/** Liest die Überschriften von `text` einmal (eine lange Notiz hat hunderte Chunks) und gibt zu einer Stelle die Überschriften, unter denen
 *  sie steht, von außen nach innen. Eine Überschrift, mit der die Stelle selbst beginnt, zählt nicht mit (sie steht schon im Chunk);
 *  `#`-Zeilen in Codeblöcken sind keine Überschriften. */
export function ueberschriftenPfade(text: string): (offset: number) => string[] {
  const zaeune = listFences(text);
  const koepfe: { ebene: number; titel: string; ab: number }[] = [];
  let ab = 0;
  for (const [nr, zeile] of text.split("\n").entries()) {
    const m = /^(#{1,6})\s+(.*?)\s*$/.exec(zeile);
    if (m && !zaeune.some((z) => nr >= z.openLine && nr <= z.closeLine)) koepfe.push({ ebene: m[1]!.length, titel: m[2]!, ab });
    ab += zeile.length + 1;
  }
  return (offset) => {
    const stapel: typeof koepfe = [];
    for (const k of koepfe) {
      if (k.ab > offset) break;
      while (stapel.length > 0 && stapel[stapel.length - 1]!.ebene >= k.ebene) stapel.pop();
      stapel.push(k);
    }
    if (stapel[stapel.length - 1]?.ab === offset) stapel.pop();
    return stapel.map((k) => k.titel);
  };
}

/** Die Texte, die für eine Notiz an den Endpunkt gehen. Leer, wenn die Notiz nach dem Frontmatter keinen Text hat. */
export function einbettTexte(pfad: string, markdown: string, art: TextArt): string[] {
  const chunks = chunkMarkdown(markdown);
  if (chunks.length === 0) return [];
  const text = stripFrontmatter(markdown).trim();
  if (art === "ganz") return [text];
  if (art === "roh") return chunks.map((c) => c.text);
  const titel = pfad.slice(pfad.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  const unter = ueberschriftenPfade(text);
  return chunks.map((c) => `${[titel, ...unter(c.startOffset)].join(" > ")}\n\n${c.text}`);
}

export interface VektorSpeicher {
  lies(schluessel: string): Float32Array | undefined;
  schreibe(eintraege: readonly { schluessel: string; vektor: Float32Array }[]): void;
}
export const speicherSchluessel = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Embedder mit Zwischenspeicher: nur unbekannte Texte gehen an `innen`, in Stapeln, jeder Stapel wird sofort gesichert (ein Abbruch nach
 *  Stunden verliert höchstens einen Stapel). Zurück kommen die ersten `BEHALTEN` Werte. */
export function mitSpeicher(innen: Embedder, speicher: VektorSpeicher, melde?: (fertig: number, offen: number) => void): Embedder {
  return {
    async embed(texte) {
      const offen = [...new Set(texte)].filter((t) => speicher.lies(speicherSchluessel(t)) === undefined);
      for (let i = 0; i < offen.length; i += STAPEL) {
        const stapel = offen.slice(i, i + STAPEL);
        const vecs = await innen.embed(stapel);
        // Zugeordnet wird nach Position: eine Antwort mit anderer Länge verschöbe jede Zuordnung (wie im Indexer).
        if (vecs.length !== stapel.length) throw new Error(`Endpunkt: ${vecs.length} Vektoren für ${stapel.length} Texte`);
        speicher.schreibe(stapel.map((t, j) => ({ schluessel: speicherSchluessel(t), vektor: vecs[j]!.slice(0, BEHALTEN) })));
        melde?.(i + stapel.length, offen.length);
      }
      return texte.map((t) => speicher.lies(speicherSchluessel(t))!);
    },
  };
}

export interface Notiz { pfad: string; markdown: string }

/** Ein Index der Variante im Format des Plugins (int8, beim Lesen neu normiert). Bei `max` steht ein Pfad in mehreren Zeilen. */
export async function baueVariantenIndex(notizen: readonly Notiz[], v: Variante, embedder: Embedder, modell: string): Promise<VectorIndex> {
  const pfade: string[] = [];
  const reihen: Int8Array[] = [];
  for (const n of notizen) {
    const texte = einbettTexte(n.pfad, n.markdown, v.text);
    if (texte.length === 0) continue;
    const vecs = await embedder.embed(texte);
    const kurz = vecs.find((x) => x.length < v.dim);
    if (kurz) throw new Error(`${v.name}: das Modell liefert nur ${kurz.length} Werte`);
    for (const gruppe of v.aggregation === "max" ? vecs.map((x) => [x]) : [vecs]) {
      pfade.push(n.pfad);
      reihen.push(quantizeInt8(toIndexVector(gruppe, v.dim)));
    }
  }
  const matrix = new Int8Array(pfade.length * v.dim);
  reihen.forEach((r, i) => matrix.set(r, i * v.dim));
  const manifest: IndexManifest = { schema_version: 2, embedding_model: modell, index_dim: v.dim, scale: 127, count: pfade.length, granularity: "note", quant: "int8" };
  return parseIndex(manifest, pfade, matrix.buffer);
}

export interface VariantenOptionen extends Omit<MesslaufOptionen, "index" | "embedder" | "besterChunk"> {
  notizen: readonly Notiz[];
  varianten: readonly Variante[];
  /** der Embedder mit Zwischenspeicher; dient Korpus und Anfragen */
  embedder: Embedder;
  modell: string;
}

/** Je Variante Index bauen und messen. Arm in der Tabelle: `<Variante>/<Anfrage-Arm>`; die Verwandten betten nichts ein (`/basis`). */
export async function fuehreVariantenAus(o: VariantenOptionen): Promise<MesslaufErgebnis> {
  const { notizen, varianten, modell, ...lauf } = o;
  const faelle: MesslaufErgebnis["faelle"] = [];
  for (const v of varianten) {
    const index = await baueVariantenIndex(notizen, v, o.embedder, modell);
    const r = await fuehreMesslaufAus({ ...lauf, index, besterChunk: v.aggregation === "max" });
    faelle.push(...r.faelle.map((f) => ({ ...f, arm: `${v.name}/${f.arm}` })));
    o.melde?.(`Variante ${v.name}: ${index.count} Zeilen, ${index.dim} Dimensionen`);
  }
  const s = o.einstellungen;
  const urteile = faelle.map((f) => pruefe(f, { chatK: s.chatK, minSim: s.minSim, ...(o.schwellen ? { schwellen: o.schwellen } : {}) }));
  return { faelle, urteile, zeilen: zeilen(faelle, urteile) };
}
