import { vi } from "vitest";
import { Notice } from "obsidian";
import VaultRagPlugin from "../src/main";
import { PendingQueue } from "../src/pending_queue";
import { StampGap } from "../src/stamp_gap";
import { LiveIndexer, type ReindexReport } from "../src/vendor/kit/live-indexer";
import { parseIndex, type VectorIndex } from "../src/vendor/kit/vector-index";
import { decodeContainer, CONTAINER_FILE } from "../src/vendor/kit/index-container";
import type { Embedder } from "../src/vendor/kit/embeddings-client";
import { neuaufbauMitglieder } from "./reindex_mitglieder";

/**
 * Aufbau für die Tests rund um den Voll-Reindex: die ECHTEN Methoden aus dem Prototyp auf einem Objekt, das nur ihre Mitglieder trägt, mit echtem `LiveIndexer`,
 * echter `PendingQueue` und einem Speicher-Adapter als Platte.
 */

export const DIM = 256;
export const A = "modell-a";
export const B = "modell-b";
export const DATEI = `_vaultrag/${CONTAINER_FILE}`;
export const ALT_STEMPEL: [number, number] = [7, 7];

export const pfadeBis = (n: number) => Array.from({ length: n }, (_, i) => `n${String(i).padStart(3, "0")}.md`);
export const inhalt = (p: string) => `# ${p}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz.`;

/** Alte Vektoren zeigen auf Achse 0, neue auf Achse 1: so ist in einer Zeile zu sehen, aus welchem Lauf sie stammt. */
export const vektoren = (achse: number) => (texts: string[]) => texts.map(() => { const v = new Float32Array(DIM); v[achse] = 1; return v; });

export function adapter() {
  const written = new Map<string, ArrayBuffer | string>();
  const zeiten = new Map<string, number>();
  let takt = 0;
  return {
    read: async (p: string) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as string; },
    readBinary: async (p: string) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as ArrayBuffer; },
    write: async (p: string, d: string) => { written.set(p, d); zeiten.set(p, ++takt); },
    writeBinary: async (p: string, d: ArrayBuffer) => { written.set(p, d); zeiten.set(p, ++takt); },
    stat: async (p: string) => { const v = written.get(p); return v === undefined ? null : { mtime: zeiten.get(p) ?? 0, size: typeof v === "string" ? v.length : v.byteLength }; },
    list: async (dir: string) => ({ files: [...written.keys()].filter((p) => p.startsWith(dir + "/")), folders: [] as string[] }),
    mkdir: async () => undefined,
    exists: async (p: string) => written.has(p),
    remove: async (p: string) => { written.delete(p); },
    written,
  };
}
export type Platte = ReturnType<typeof adapter>;

export const leer = (model: string) => parseIndex({ schema_version: 1, embedding_model: model, index_dim: DIM, scale: 127, count: 0, granularity: "note", quant: "int8" }, [], new ArrayBuffer(0));

/** Ein vollständiger Stand eines Modells: auf `platte` geschrieben, als Suchindex und Stempel zurückgegeben. */
export async function bestand(platte: Platte, model: string, pfade: string[]) {
  const li = new LiveIndexer(platte as never, "_vaultrag", { ping: async () => true, embed: async (t: string[]) => vektoren(0)(t) } as unknown as Embedder, model, { dim: DIM });
  li.init(leer(model));
  await li.reindexAll(pfade, async (p) => inhalt(p), undefined, () => ALT_STEMPEL);
  await li.persist("reindex");
  return { index: li.buildIndex(), stamps: li.stampsSnapshot() };
}

export interface Optionen {
  pfade: string[];
  /** Modell des Containers auf der Platte; `"kaputt"`: unlesbare Datei. */
  platte: string;
  /** Modell, mit dem der Lauf rechnet. */
  modell: string;
  /** Modell des Suchindex im Speicher (Vorgabe: das der Platte); `null`: nie geladen. */
  speicher?: string | null;
  embed?: (texts: string[], aufruf: number) => Float32Array[] | Promise<Float32Array[]>;
}

export async function aufbauen(o: Optionen) {
  const a = adapter();
  let index: VectorIndex | null = null;
  let stamps = new Map<string, [number, number]>();
  if (o.platte === "kaputt") a.written.set(DATEI, new TextEncoder().encode("kein Container").buffer);
  else await bestand(a, o.platte, o.pfade);
  const speicher = o.speicher === undefined ? (o.platte === "kaputt" ? null : o.platte) : o.speicher;
  if (speicher !== null) ({ index, stamps } = await bestand(adapter(), speicher, o.pfade));

  let aufruf = 0;
  const embed = vi.fn(async (texts: string[]) => (o.embed ?? ((t) => vektoren(1)(t)))(texts, ++aufruf));
  const li = new LiveIndexer(a as never, "_vaultrag", { ping: async () => true, embed } as unknown as Embedder, o.modell, { dim: DIM });
  if (index) li.init(index, stamps); else li.markUnready();

  const weg = new Set<string>();
  const neu = new Set<string>();
  const berichte: ReindexReport[] = [];
  const echt = li.reindexAll.bind(li);
  li.reindexAll = async (...args) => { const r = await echt(...args); berichte.push(r); return r; };

  const proto = VaultRagPlugin.prototype as unknown as Record<string, unknown>;
  const da = (p: string) => !weg.has(p) && (o.pfade.includes(p) || neu.has(p));
  const fake: Record<string, unknown> = {};
  Object.assign(fake, {
    liveIndexer: li,
    countedEmbedder: () => ({ ping: async () => true, embed }),
    runningIndexers: new Set<LiveIndexer>(),
    whileRunning: proto.whileRunning,
    ...neuaufbauMitglieder(),
    embeddingModelInUse: o.modell,
    reindexVault: proto.reindexVault,
    cancelRunningReindex: proto.cancelRunningReindex,
    drainPending: proto.drainPending,
    noteDrainBlock: proto.noteDrainBlock,
    persistBlockedMessage: proto.persistBlockedMessage,
    runIndexOp: proto.runIndexOp,
    indexOpsRunning: 0,
    indexOpChain: Promise.resolve(),
    drainBlock: null,
    drainFailedReported: new Set<string>(),
    drainEmbedFailures: 0,
    lastPersistBlock: null,
    index,
    indexHealthy: index !== null,
    pause: { isPaused: () => false },
    embedderReady: async () => true,
    vaultMarkdownPaths: () => o.pfade.filter(da),
    statusBar: { reveal: () => () => undefined },
    updateStatusBar: () => undefined,
    embeddingProgress: { isEmbedding: false, reindex: null as unknown, embeddedNotes: 0 },
    emptyNotePaths: new Set<string>(),
    underEmbedOp: async (_op: string, fn: () => Promise<unknown>) => fn(),
    stampOf: () => [1, 1] as [number, number],
    stampGap: new StampGap(),
    refresh: vi.fn(),
    snapshotIndex: vi.fn(async () => undefined),
    adoptOwnIndexWrite: async () => undefined,
    syncProgress: () => undefined,
    pendingQueue: new PendingQueue(a as never, "_vaultrag"),
    settings: { showStatusBar: true, indexDir: "_vaultrag" },
    app: { vault: {
      adapter: Object.assign(Object.create(a) as Platte, { read: async (p: string) => { if (!p.endsWith(".md")) return a.read(p); if (!da(p)) throw new Error("weg: " + p); return inhalt(p); } }),   // delegiert: ein im Test ersetztes `stat` gilt auch hier
      getAbstractFileByPath: (p: string) => (da(p) ? { path: p } : null),
    } },
  });

  const meldungenAb = (Notice as unknown as { instances: unknown[] }).instances.length;
  return {
    fake, li, embed, weg, neu, platte: a, stamps,
    ruf: <T = Promise<void>>(name: string, ...args: unknown[]) => (fake[name] as (...x: unknown[]) => T).call(fake, ...args),
    vorher: a.written.get(DATEI) as ArrayBuffer,
    suchindex: index,
    lauf: () => (fake.reindexVault as () => Promise<boolean>).call(fake),
    abbrechen: () => (fake.cancelRunningReindex as () => boolean).call(fake),
    drain: () => (fake.drainPending as () => Promise<void>).call(fake),
    bericht: () => berichte.at(-1)!,
    meldungen: () => (Notice as unknown as { instances: { message: string }[] }).instances.slice(meldungenAb).map((n) => n.message),
    wartend: () => (JSON.parse((a.written.get("_vaultrag/pending.json") as string | undefined) ?? "[]") as string[]),
  };
}

export function container(platte: Platte) {
  const { manifest, paths, matrix } = decodeContainer(platte.written.get(DATEI) as ArrayBuffer);
  const zeilen = new Int8Array(matrix);
  const achse = (p: string) => { const r = paths.indexOf(p); return zeilen[r * DIM] === 127 ? "alt" : zeilen[r * DIM + 1] === 127 ? "neu" : "?"; };
  return { modell: (manifest as unknown as { embedding_model: string }).embedding_model, paths, achse };
}
export const unveraendert = (x: { platte: Platte; vorher: ArrayBuffer }) => Buffer.from(x.platte.written.get(DATEI) as ArrayBuffer).equals(Buffer.from(x.vorher));
export const faellt = () => { throw new Error("connect ECONNREFUSED"); };
export const abDerZweitenAnfrage = (t: string[], n: number) => (n === 1 ? vektoren(1)(t) : faellt());
export const HELD = "The rebuild is incomplete, so nothing was written";

