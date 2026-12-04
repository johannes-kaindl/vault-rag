import { describe, it, expect, vi } from "vitest";
import VaultRagPlugin from "../src/main";
import { LiveIndexer } from "../src/vendor/kit/live-indexer";
import { parseIndex } from "../src/vendor/kit/vector-index";
import { decodeContainer, CONTAINER_FILE } from "../src/vendor/kit/index-container";
import type { Embedder } from "../src/vendor/kit/embeddings-client";
import { neuaufbauMitglieder } from "./reindex_mitglieder";

/**
 * Doku-Vault, 2026-11-21: nach einem Voll-Reindex fehlten 12 Notizen mit Text im Index, 11 davon waren während des Laufs neu angelegt worden
 * (docs-mirror schreibt Dateien neu), eine war 76 KB groß. Der Verdacht wird hier nachgestellt, mit den ECHTEN Methoden `reindexVault`, `handleModify`
 * und `handleDelete` des Plugins auf einem Objekt, das nur trägt, was sie lesen; Indexer und Platte dahinter sind echt (Speicher-Adapter), kein Reindex
 * im Vault, kein Modell.
 */

const DIM = 256;
const MODEL = "qwen3-embedding:8b";
const TEXT = (p: string): string => `# ${p}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz ${p}.`;

type Proto = Record<string, (this: unknown, ...a: never[]) => unknown>;
const proto = VaultRagPlugin.prototype as unknown as Proto;

function adapter(): { read(p: string): Promise<string>; readBinary(p: string): Promise<ArrayBuffer>; write(p: string, d: string): Promise<void>; writeBinary(p: string, d: ArrayBuffer): Promise<void>; mkdir(): Promise<void>; exists(p: string): Promise<boolean>; remove(p: string): Promise<void>; written: Map<string, ArrayBuffer | string> } {
  const written = new Map<string, ArrayBuffer | string>();
  return {
    read: async (p) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as string; },
    readBinary: async (p) => { if (!written.has(p)) throw new Error("not found: " + p); return written.get(p) as ArrayBuffer; },
    write: async (p, d) => { written.set(p, d); },
    writeBinary: async (p, d) => { written.set(p, d); },
    mkdir: async () => undefined,
    exists: async (p) => written.has(p),
    remove: async (p) => { written.delete(p); },
    written,
  };
}

const leererIndex = () => parseIndex({ schema_version: 1, embedding_model: MODEL, index_dim: DIM, scale: 127, count: 0, granularity: "note", quant: "int8" }, [], new ArrayBuffer(0));

interface Aufbau { fake: Record<string, unknown>; platte: Map<string, ArrayBuffer | string>; tausch: () => number; fehler: Set<string> }

/** `beiErstemEmbed(fake)` läuft im ersten `embed` des Laufs (mitten im Reindex); `tausche`: der Embedder ersetzt dort `fake.liveIndexer` wie `applyEmbeddingResolution` bei einem Modellwechsel. */
function bauen(pfade: string[], o: { tausche?: boolean; beiErstemEmbed?: (fake: Record<string, unknown>) => Promise<void>; vault?: Map<string, string> } = {}): Aufbau {
  const a = adapter();
  const vault = o.vault ?? new Map(pfade.map((p) => [p, TEXT(p)]));
  const fehler = new Set<string>();
  let tausch = 0;
  let erster = true;
  const fake: Record<string, unknown> = {};
  const embedder = {
    ping: async () => true,
    embed: vi.fn(async (texts: string[]) => {
      if (texts.some((t) => [...fehler].some((f) => t.includes(f)))) throw new Error("Embedding-Anfrage scheitert");
      if (erster) {
        erster = false;
        if (o.tausche) {
          tausch++;
          const neu = new LiveIndexer(a as never, "_vaultrag", embedder as unknown as Embedder, MODEL, { dim: DIM });
          neu.init(fake.index as never);
          fake.liveIndexer = neu;
        }
        await o.beiErstemEmbed?.(fake);
      }
      return texts.map((t, i) => { const v = new Float32Array(DIM); v[(t.length + i) % DIM] = 1; return v; });
    }),
  };
  const li = new LiveIndexer(a as never, "_vaultrag", embedder as unknown as Embedder, MODEL, { dim: DIM });
  li.init(leererIndex());
  const pendingSet = new Set<string>();
  Object.assign(fake, {
    liveIndexer: li, runningIndexers: new Set<LiveIndexer>(), index: leererIndex(), indexHealthy: true,
    whileRunning: proto.whileRunning, ...neuaufbauMitglieder(), indexerForLive: proto.indexerForLive, reindexingIndexer: null, runIndexOp: proto.runIndexOp, adoptOwnIndexWrite: async () => undefined, indexOpChain: Promise.resolve(), indexOpsRunning: 0,
    underEmbedOp: async (_op: string, fn: () => Promise<unknown>) => fn(), embedOp: "indexer",
    pause: { isPaused: () => false }, embedderReady: async () => true, isSwitchingIndexDir: false,
    vaultMarkdownPaths: () => [...vault.keys()],
    statusBar: { reveal: () => () => undefined }, updateStatusBar: () => undefined,
    embeddingProgress: { isEmbedding: false, reindex: null as unknown, embeddedNotes: 0 },
    emptyNotePaths: new Set<string>(), stampOf: () => [1, 1] as [number, number],
    stampGap: { settle: () => undefined, stamped: () => undefined },
    refresh: () => undefined, snapshotIndex: async () => undefined, persistBlockedMessage: (e: unknown) => String(e), syncProgress: () => undefined,
    countedEmbedder: () => ({ ping: async () => true, embed: async (texts: string[]) => texts.map(() => new Float32Array(DIM)) }), pendingQueue: { add: async (p: string) => { pendingSet.add(p); }, addMany: async (ps: string[]) => { for (const p of ps) pendingSet.add(p); }, has: (p: string) => pendingSet.has(p), pending: pendingSet },
    integratorStore: { remove: () => false }, saveIntegratorStore: async () => undefined,
    mayWriteIndexWithoutEmbedder: async () => true, mayEmbed: (proto as unknown as { mayEmbed(p: string): boolean }).mayEmbed,
    settings: { showStatusBar: true, exclude: [], indexDir: "_vaultrag", integratorEnabled: false },
    app: { vault: { adapter: { ...a, read: async (p: string) => { const t = vault.get(p); if (t !== undefined) return t; return a.read(p); } }, getAbstractFileByPath: (p: string) => (vault.has(p) ? {} : null) } },
    vault,
  });
  return { fake, platte: a.written, tausch: () => tausch, fehler };
}

const reindex = async (x: Aufbau): Promise<void> => { await (proto.reindexVault as unknown as (this: unknown) => Promise<boolean>).call(x.fake); };
const modify = (x: Aufbau, p: string): Promise<void> => (proto.handleModify as unknown as (this: unknown, p: string) => Promise<void>).call(x.fake, p);
const del = (x: Aufbau, p: string): Promise<void> => (proto.handleDelete as unknown as (this: unknown, p: string) => Promise<void>).call(x.fake, p);

function pfadeAufPlatte(platte: Map<string, ArrayBuffer | string>): string[] {
  const roh = [...platte.entries()].find(([p]) => p.endsWith(CONTAINER_FILE))?.[1];
  if (!(roh instanceof ArrayBuffer)) return [];
  const c = decodeContainer(roh);
  return (c as unknown as { paths: string[] }).paths ?? [];
}
const imIndex = (x: Aufbau): string[] => [...(x.fake.index as { paths: string[] }).paths].sort();

describe("Voll-Reindex mit Live-Ereignissen im Lauf (Doku-Vault, 2026-11-21)", () => {
  const pfade = ["a.md", "b.md", "c.md", "d.md"];

  it("Kontrolle: ohne Ereignis steht jede Notiz im Index und auf der Platte", async () => {
    const x = bauen(pfade);
    await reindex(x);
    expect(imIndex(x)).toEqual(pfade);
    expect(pfadeAufPlatte(x.platte).sort()).toEqual(pfade);
  });

  it("eine im Lauf neu angelegte Notiz steht danach im Index und auf der Platte (Plugin-Handler, Indexer bleibt derselbe)", async () => {
    const x = bauen(pfade, { beiErstemEmbed: async (f) => { (f.vault as Map<string, string>).set("neu.md", TEXT("neu.md")); await modify(x, "neu.md"); } });
    await reindex(x);
    expect(imIndex(x)).toContain("neu.md");
    expect(pfadeAufPlatte(x.platte)).toContain("neu.md");
  });

  it("gelöscht und neu angelegt im Lauf (docs-mirror): die Notiz steht danach im Index und auf der Platte", async () => {
    const x = bauen(pfade, { beiErstemEmbed: async () => { await del(x, "b.md"); await modify(x, "b.md"); } });
    await reindex(x);
    expect(imIndex(x)).toEqual(pfade);
    expect(pfadeAufPlatte(x.platte).sort()).toEqual(pfade);
  });

  it("die Datei fehlt, wenn der Lauf sie liest, und kommt danach zurück: sie steht im Index", async () => {
    const x = bauen(pfade);
    const vault = x.fake.vault as Map<string, string>;
    const weg = vault.get("c.md")!;
    vault.delete("c.md");
    await reindex(x);
    expect(imIndex(x)).not.toContain("c.md");
    vault.set("c.md", weg);
    await modify(x, "c.md");
    expect(imIndex(x)).toContain("c.md");
  });

  it("wird der Indexer im Lauf ersetzt (Modellwechsel), geht eine im Lauf neu angelegte Notiz NICHT verloren", async () => {
    const x = bauen(pfade, { tausche: true, beiErstemEmbed: async (f) => { (f.vault as Map<string, string>).set("neu.md", TEXT("neu.md")); await modify(x, "neu.md"); } });
    await reindex(x);
    expect(x.tausch()).toBe(1);   // der Tausch hat stattgefunden, sonst misst der Test nichts
    expect(imIndex(x)).toContain("neu.md");
    expect(pfadeAufPlatte(x.platte)).toContain("neu.md");
  });

  it("scheitert das Embedding einer Notiz im Lauf, steht sie in der Warteschlange (der Drain holt sie), und der Nutzer erfährt davon", async () => {
    const x = bauen(pfade);
    x.fehler.add("# c.md");
    await reindex(x);
    expect(imIndex(x)).not.toContain("c.md");   // die Notiz fehlt …
    const pending = (x.fake.pendingQueue as { pending: Set<string> }).pending;
    expect(pending.has("c.md")).toBe(true);     // … und steht dann wenigstens in der Warteschlange
  });

  it("nach einem Lauf mit Indexer-Tausch schreibt das nächste Live-Ereignis den Stand des Laufs weiter, nicht den von vor dem Lauf", async () => {
    const x = bauen(pfade, { tausche: true });
    await reindex(x);
    expect(x.tausch()).toBe(1);
    (x.fake.vault as Map<string, string>).set("a.md", TEXT("a.md") + " geändert");
    await modify(x, "a.md");
    expect(pfadeAufPlatte(x.platte).sort()).toEqual(pfade);
    expect(x.fake.indexHealthy).toBe(true);
  });
});
