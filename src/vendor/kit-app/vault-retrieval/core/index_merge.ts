// vendored from obsidian-kit@0.176.0, src/apps/vault-retrieval/core/index_merge.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Zwei Stände desselben Index zu einem: Mehrere Geräte schreiben dieselbe Datei in einen gesyncten Ordner, der letzte Schreiber gewinnt. Wer einen fremden Stand nur übernimmt oder
 * nur ablehnt, verliert die Zeilen, die allein im anderen stehen, und jede kostet eine neue Einbettung (Welle 50: 13.740 Zeilen, überschrieben von einem Gerät mit 3.233).
 *
 * Je Zeile entscheidet der Stempel: Die eigene ersetzt die fremde nur, wenn ihre Notiz beim Einbetten jünger war. Ohne Stempel gilt eine Zeile als älter, bei Gleichstand bleibt die fremde.
 */
import { VectorIndex } from "../../../kit/vector-index";
import type { FileStamp } from "../../../kit/index-container";

/** Ein Index und die Stempel seiner Zeilen, in Zeilenreihenfolge (aus dem Container) oder je Pfad (`LiveIndexer.stampsSnapshot`). */
export interface StampedIndex {
  index: VectorIndex;
  stamps?: readonly FileStamp[] | ReadonlyMap<string, FileStamp> | undefined;
}

export interface MergedIndex {
  index: VectorIndex;
  /** Je Zeile einer, `[0, 0]` für eine Zeile ohne Stempel; `undefined`, wenn keine einen trägt. */
  stamps: FileStamp[] | undefined;
  /** Zeilen, die nur im eigenen Stand waren und geblieben sind. */
  kept: string[];
  /** Zeilen aus beiden Ständen, bei denen die eigene die jüngere war. */
  newer: string[];
}

const UNKNOWN: FileStamp = [0, 0];

function stampReader(s: StampedIndex): (path: string) => FileStamp {
  const { stamps, index } = s;
  if (stamps instanceof Map) return (p) => (stamps as ReadonlyMap<string, FileStamp>).get(p) ?? UNKNOWN;
  const list = stamps as readonly FileStamp[] | undefined;
  if (!list || list.length !== index.paths.length) return () => UNKNOWN;
  return (p) => list[index.rowFor(p)] ?? UNKNOWN;
}

const model = (ix: VectorIndex): string => (ix.manifest.embedding_model ?? "").trim();
const alive = (v: Float32Array | null): v is Float32Array => v !== null && v.some((x) => x !== 0);

/**
 * `incoming` ist der Stand, der gelten soll (die Datei auf der Platte), `own` der, den dieses Gerät schon hatte. Keine Zeile von `incoming` geht verloren. Eine Zeile, die nur `own` hat, bleibt,
 * wenn `mayKeep` sie zulässt: Der Aufrufer sagt damit, ob es die Notiz noch gibt und ob sie in den Index gehört, sonst käme eine gelöschte zurück.
 *
 * Verschiedene Modelle, Spaltenzahlen oder ein fehlender Modellname: nichts wird gemischt, `incoming` kommt unverändert zurück. Zeilen aus lauter Nullen werden nie übernommen.
 */
export function mergeIndexRows(incoming: StampedIndex, own: StampedIndex, mayKeep: (path: string) => boolean): MergedIndex {
  const a = incoming.index, b = own.index, stampA = stampReader(incoming), stampB = stampReader(own);
  const kept: string[] = [], newer: string[] = [];
  if (model(a) !== "" && model(a) === model(b) && a.dim === b.dim) {
    for (const p of b.paths) {
      const row = b.vectorFor(p);
      if (!alive(row)) continue;
      const theirs = a.vectorFor(p);
      if (theirs === null) { if (mayKeep(p)) kept.push(p); }
      else if (stampB(p)[0] > stampA(p)[0] || !alive(theirs)) newer.push(p);
    }
  }
  const fromOwn = new Set([...kept, ...newer]);
  const paths = kept.length === 0 ? a.paths : [...a.paths, ...kept].sort();
  const stamps = paths.map((p): FileStamp => { const st = (fromOwn.has(p) ? stampB : stampA)(p); return [st[0], st[1]]; });
  const known = stamps.some((st) => st[0] !== 0 || st[1] !== 0) ? stamps : undefined;
  if (fromOwn.size === 0) return { index: a, stamps: known, kept, newer };
  const dim = a.dim, vectors = new Float32Array(paths.length * dim);
  paths.forEach((p, r) => { const row = (fromOwn.has(p) ? b : a).vectorFor(p); if (row) vectors.set(row, r * dim); });
  return { index: new VectorIndex({ ...a.manifest, count: paths.length }, paths, vectors), stamps: known, kept, newer };
}

/** Die Pfade, deren Zeile in `file` zum heutigen Stand der Notiz passt (`now`): gleiche Größe, Zeitstempel nicht älter. Eine Zeile ohne Stempel (`[0, 0]`) oder aus lauter Nullen beweist nichts und fehlt hier. */
export function rowsUpToDate(file: StampedIndex, paths: readonly string[], now: (path: string) => FileStamp | undefined): string[] {
  const stamp = stampReader(file);
  return paths.filter((p) => {
    const note = now(p), [mtime, size] = stamp(p);
    return note !== undefined && size === note[1] && mtime >= note[0] && alive(file.index.vectorFor(p));
  });
}
