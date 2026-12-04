import { describe, it, expect, vi } from "vitest";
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
 * Ausfall des Embedding-Endpunkts während des Voll-Reindex (code-kit 0.104.0, `report.held`) und die Wege, auf denen ein Abbruch nichts schreiben darf.
 * `main.ts` ist die Kante: gerufen werden die ECHTEN Methoden aus dem Prototyp auf einem Objekt, das nur ihre Mitglieder trägt, mit echtem `LiveIndexer`,
 * echter `PendingQueue` und einem Speicher-Adapter als Platte.
 */

const DIM = 256;
const A = "modell-a";
const B = "modell-b";
const DATEI = `_vaultrag/${CONTAINER_FILE}`;
const ALT_STEMPEL: [number, number] = [7, 7];

const pfadeBis = (n: number) => Array.from({ length: n }, (_, i) => `n${String(i).padStart(3, "0")}.md`);
const inhalt = (p: string) => `# ${p}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz.`;

/** Alte Vektoren zeigen auf Achse 0, neue auf Achse 1: so ist in einer Zeile zu sehen, aus welchem Lauf sie stammt. */
const vektoren = (achse: number) => (texts: string[]) => texts.map(() => { const v = new Float32Array(DIM); v[achse] = 1; return v; });

function adapter() {
  const written = new Map<string, ArrayBuffer | string>();
  return {
    read: async (p: string) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as string; },
    readBinary: async (p: string) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as ArrayBuffer; },
    write: async (p: string, d: string) => { written.set(p, d); },
    writeBinary: async (p: string, d: ArrayBuffer) => { written.set(p, d); },
    mkdir: async () => undefined,
    exists: async (p: string) => written.has(p),
    remove: async (p: string) => { written.delete(p); },
    written,
  };
}
type Platte = ReturnType<typeof adapter>;

const leer = (model: string) => parseIndex({ schema_version: 1, embedding_model: model, index_dim: DIM, scale: 127, count: 0, granularity: "note", quant: "int8" }, [], new ArrayBuffer(0));

/** Ein vollständiger Stand eines Modells: auf `platte` geschrieben, als Suchindex und Stempel zurückgegeben. */
async function bestand(platte: Platte, model: string, pfade: string[]) {
  const li = new LiveIndexer(platte as never, "_vaultrag", { ping: async () => true, embed: async (t: string[]) => vektoren(0)(t) } as unknown as Embedder, model, { dim: DIM });
  li.init(leer(model));
  await li.reindexAll(pfade, async (p) => inhalt(p), undefined, () => ALT_STEMPEL);
  await li.persist("reindex");
  return { index: li.buildIndex(), stamps: li.stampsSnapshot() };
}

interface Optionen {
  pfade: string[];
  /** Modell des Containers auf der Platte; `"kaputt"`: unlesbare Datei. */
  platte: string;
  /** Modell, mit dem der Lauf rechnet. */
  modell: string;
  /** Modell des Suchindex im Speicher (Vorgabe: das der Platte); `null`: nie geladen. */
  speicher?: string | null;
  embed?: (texts: string[], aufruf: number) => Float32Array[] | Promise<Float32Array[]>;
}

async function aufbauen(o: Optionen) {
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
      adapter: { read: async (p: string) => { if (!da(p)) throw new Error("weg: " + p); return inhalt(p); } },
      getAbstractFileByPath: (p: string) => (da(p) ? { path: p } : null),
    } },
  });

  const meldungenAb = (Notice as unknown as { instances: unknown[] }).instances.length;
  return {
    fake, li, embed, weg, neu, platte: a, stamps,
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

function container(platte: Platte) {
  const { manifest, paths, matrix } = decodeContainer(platte.written.get(DATEI) as ArrayBuffer);
  const zeilen = new Int8Array(matrix);
  const achse = (p: string) => { const r = paths.indexOf(p); return zeilen[r * DIM] === 127 ? "alt" : zeilen[r * DIM + 1] === 127 ? "neu" : "?"; };
  return { modell: (manifest as unknown as { embedding_model: string }).embedding_model, paths, achse };
}
const unveraendert = (x: { platte: Platte; vorher: ArrayBuffer }) => Buffer.from(x.platte.written.get(DATEI) as ArrayBuffer).equals(Buffer.from(x.vorher));
const faellt = () => { throw new Error("connect ECONNREFUSED"); };
const abDerZweitenAnfrage = (t: string[], n: number) => (n === 1 ? vektoren(1)(t) : faellt());
const HELD = "The rebuild is incomplete, so nothing was written";

describe("Endpunktausfall während des Voll-Reindex, Modell unverändert", () => {
  const pfade = pfadeBis(50);

  it("der Endpunkt wirft bei jeder Anfrage: jede Zeile bleibt auf der Platte und im Suchindex, mit ihrem alten Vektor", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: faellt });
    await x.lauf();
    const c = container(x.platte);
    expect(c.paths).toEqual(pfade);
    expect(pfade.map(c.achse)).toEqual(pfade.map(() => "alt"));
    expect((x.fake.index as VectorIndex).paths).toEqual(pfade);
    expect(x.fake.lastReindex).toBe("failed");
    expect(x.wartend()).toEqual(pfade);
    expect(x.meldungen()[0]).toBe("Vault indexed: 0 notes. 50 could not be embedded and are queued for a retry. 50 of them keep their previous entry.");
  });

  it("Ausfall nach der ersten Gruppe: die erste ist neu, der Rest behält seine Zeile, incomplete statt ok", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: abDerZweitenAnfrage });
    await x.lauf();
    const c = container(x.platte);
    expect(c.paths).toEqual(pfade);
    expect(pfade.map(c.achse)).toEqual(pfade.map((_p, i) => (i < 32 ? "neu" : "alt")));
    expect(x.fake.lastReindex).toBe("incomplete");
    expect(x.wartend()).toEqual(pfade.slice(32));
  });

  it("eine behaltene Zeile ohne Stempel zählt weiter als ungestempelt, die neu berechneten nicht", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: A, embed: abDerZweitenAnfrage });
    x.li.init(x.suchindex!);   // Bestand ohne Stempel
    const gap = x.fake.stampGap as StampGap;
    gap.load(pfade, undefined);
    await x.lauf();
    expect(gap.view(50)).toEqual({ kind: "some", unstamped: 18, total: 50 });
  });
});

describe("gehaltener Reindex (Modellwechsel): der bisherige Suchindex bleibt", () => {
  const pfade = pfadeBis(50);

  it("der Endpunkt wirft bei jeder Anfrage: Container und Suchindex bleiben, wie sie waren", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: faellt });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.bericht().held).toBe(true);
    expect(x.fake.lastReindex).toBe("failed");
    expect(x.wartend()).toEqual(pfade);
    expect(x.meldungen()[0]).toContain(HELD);
    expect(x.fake.snapshotIndex).not.toHaveBeenCalled();
  });

  it("Ausfall nach der ersten Gruppe: nichts geschrieben, nie ok, nur die Gescheiterten warten", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("incomplete");
    expect(x.wartend()).toEqual(pfade.slice(32));
    expect(x.meldungen()[0]).toContain(HELD);
  });

  it("der Indexer ist danach wieder aus dem Suchindex gesät, mit den Stempeln von vor dem Lauf", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    const li = x.fake.liveIndexer as LiveIndexer;
    expect(li.buildIndex().paths).toEqual(pfade);
    expect(li.buildIndex().vectorFor("n000.md")![0]).toBeGreaterThan(0.9);   // alter Vektor, nicht der des abgebrochenen Wechsels
    expect(li.stampsSnapshot()).toEqual(x.stamps);
  });

  it("wurde der Indexer während des Laufs ersetzt, wird der Ersatz aus dem Suchindex gesät", async () => {
    let ersatz: LiveIndexer | null = null;
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t, n) => {
      if (n === 1) { ersatz = new LiveIndexer(x.platte as never, "_vaultrag", { ping: async () => true, embed: faellt } as unknown as Embedder, B, { dim: DIM }); x.fake.liveIndexer = ersatz; }
      return abDerZweitenAnfrage(t, n);
    } });
    await x.lauf();
    expect(x.fake.liveIndexer).toBe(ersatz);
    expect(ersatz!.buildIndex().paths).toEqual(pfade);
    expect(ersatz!.stampsSnapshot()).toEqual(x.stamps);
  });

  it("der nächste Lauf mit wieder erreichbarem Endpunkt schreibt den neuen Index vollständig", async () => {
    let tot = true;
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t) => (tot ? faellt() : vektoren(1)(t)) });
    await x.lauf();
    tot = false;
    await x.lauf();
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.paths).toEqual(pfade);
    expect(x.fake.lastReindex).toBe("ok");
  });

  it("nie geladener Index über unlesbarem Container: nichts geschrieben, der Indexer bleibt gesperrt", async () => {
    const x = await aufbauen({ pfade, platte: "kaputt", modell: B, embed: abDerZweitenAnfrage });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ held: true, atRisk: null });
    expect(x.fake.index).toBeNull();
    expect((x.fake.liveIndexer as LiveIndexer).isReady()).toBe(false);
    expect(x.fake.lastReindex).toBe("incomplete");
  });

  it("Umbenennen während des Wechsels: der neue Pfad steht nur in report.failed, wartet, und der Nachzug bettet ihn ein", async () => {
    const x = await aufbauen({ pfade, platte: A, modell: B, embed: (t, n) => {
      if (n === 1) { x.weg.add("n040.md"); x.neu.add("umbenannt.md"); x.li.rename("n040.md", "umbenannt.md"); }
      return vektoren(1)(t);
    } });
    await x.lauf();
    expect(container(x.platte).paths).not.toContain("umbenannt.md");   // keine Zeile des alten Modells unter dem neuen Namen
    expect(x.wartend()).toEqual(["umbenannt.md"]);
    expect(x.bericht().held).toBe(false);
    expect(x.bericht().failed).toContain("umbenannt.md");
    expect(x.fake.lastReindex).toBe("incomplete");
    await x.drain();
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.achse("umbenannt.md")).toBe("neu");
    expect(x.wartend()).toEqual([]);
  });
});

describe("abgebrochener Voll-Reindex, den die Sperre des Kits nicht deckt", () => {
  const pfade = pfadeBis(50);
  const mitAbbruch = (o: Pick<Optionen, "platte" | "modell" | "speicher">) => {
    const x: Promise<Awaited<ReturnType<typeof aufbauen>>> = aufbauen({ pfade, ...o, embed: async (t) => { (await x).abbrechen(); return vektoren(1)(t); } });
    return x;
  };

  it("unlesbarer Container, vollständiger eigener Bestand: das Kit hält nicht, geschrieben wird trotzdem nichts", async () => {
    const x = await mitAbbruch({ platte: "kaputt", modell: A, speicher: A });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: false });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toBe("Indexing stopped after 32 of 50 notes. The index on disk cannot be read right now, so nothing was written.");
  });

  it("Container eines anderen Modells, vollständiger eigener Bestand: das Kit hält nicht, der fremde Index bleibt", async () => {
    const x = await mitAbbruch({ platte: A, modell: B, speicher: B });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: false });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toContain("built with a different embedding model");
  });

  it("gehalten und abgebrochen: last_reindex bleibt cancelled, der Indexer ist wieder aus dem Suchindex gesät", async () => {
    const x = await mitAbbruch({ platte: A, modell: B });
    await x.lauf();
    expect(unveraendert(x)).toBe(true);
    expect(x.bericht()).toMatchObject({ cancelled: true, held: true });
    expect(x.fake.index).toBe(x.suchindex);
    expect(x.fake.lastReindex).toBe("cancelled");
    expect(x.meldungen()[0]).toContain(HELD);
  });
});
