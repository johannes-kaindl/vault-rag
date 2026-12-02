import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import VaultRagPlugin from "../src/main";
import { Notice } from "obsidian";
import { LiveIndexer } from "../src/vendor/kit/live-indexer";
import { parseIndex } from "../src/vendor/kit/vector-index";
import type { Embedder } from "../src/vendor/kit/embeddings-client";
import { PersistBlockedError } from "../src/vendor/kit/index-guard";

/**
 * Ein Embedding-Fehler im 60-s-Drain fiel im inneren `catch` als „Datei gelöscht oder unlesbar“ durch: der Pfad war aus der Warteschlange,
 * ohne Zählung und ohne Meldung (Nebenbefund der Task „Woher kommen 10–18 Embedding-Anfragen pro Minute“). Jetzt: eine unlesbare Datei
 * fällt weiter still weg, ein Embedding-Fehler legt den Pfad zurück, wird gezählt und einmal je Notiz gemeldet (wie der Voll-Reindex).
 */
const DIM = 256;
const MODEL = "qwen3-embedding:8b";

vi.mock("obsidian", async (orig) => {
  const m = await orig<Record<string, unknown>>();
  return { ...m, Notice: vi.fn() };
});

async function aufbau() {
  const files = new Map<string, string>([["a.md", "# a\nInhalt a, lang genug."], ["kaputt.md", "# kaputt\nDiese Notiz lässt sich nicht einbetten."]]);
  const adapter = {
    read: async (p: string) => { const v = files.get(p); if (v === undefined) throw new Error("nf"); return v; },
    readBinary: async () => { throw new Error("nf"); },
    write: async () => undefined, writeBinary: async () => undefined, mkdir: async () => undefined,
    exists: async (p: string) => files.has(p), remove: async () => undefined,
  };
  const embed = vi.fn(async (texts: string[]) => {
    if (texts.some((t) => t.includes("kaputt"))) throw new Error("context length exceeded");
    return texts.map(() => { const v = new Float32Array(DIM); v[0] = 1; return v; });
  });
  const li = new LiveIndexer(adapter as never, "_vaultrag", { ping: async () => true, embed } as unknown as Embedder, MODEL, { dim: DIM });
  li.init(parseIndex({ schema_version: 1, embedding_model: MODEL, index_dim: DIM, scale: 127, count: 0, granularity: "note", quant: "int8" }, [], new ArrayBuffer(0)));
  let queue: string[] = ["a.md", "kaputt.md", "weg.md"];
  const fake: Record<string, unknown> = {
    app: { vault: { adapter } },
    liveIndexer: li, index: li.buildIndex(), indexHealthy: true,
    embeddingProgress: { isEmbedding: false },
    runIndexOp: async (fn: () => Promise<void>) => fn(),
    underEmbedOp: async (_op: string, fn: () => Promise<unknown>) => fn(),
    stampOf: () => undefined,
    stampGap: { stamped: () => undefined }, emptyNotePaths: new Set<string>(),
    syncProgress: () => undefined, refresh: () => undefined,
    drainEmbedFailures: 0, drainFailedReported: new Set<string>(),
    pendingQueue: {
      drain: () => { const q = queue; queue = []; return q; },
      addMany: async (ps: string[]) => { queue.push(...ps); },
      flush: async () => undefined,
    },
  };
  return { fake, queue: () => queue };
}

const proto = VaultRagPlugin.prototype as unknown as { drainPending(this: unknown): Promise<void>; maybeDrainPending(this: unknown): Promise<void> };
const intern = VaultRagPlugin.prototype as unknown as Record<string, unknown>;

describe("Drain: Embedding-Fehler", () => {
  beforeEach(() => { vi.mocked(Notice).mockClear(); });

  it("legt eine nicht einbettbare Notiz zurück, zählt sie und meldet sie einmal; eine unlesbare fällt still weg", async () => {
    const x = await aufbau();
    await proto.drainPending.call(x.fake);
    expect(x.queue()).toEqual(["kaputt.md"]);
    expect(x.fake.drainEmbedFailures).toBe(1);
    expect(vi.mocked(Notice)).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(Notice).mock.calls[0]?.[0])).toContain("1");

    // Zweiter Drain mit derselben kaputten Notiz: wieder zurückgelegt und gezählt, aber keine zweite Meldung.
    await proto.drainPending.call(x.fake);
    expect(x.queue()).toEqual(["kaputt.md"]);
    expect(x.fake.drainEmbedFailures).toBe(2);
    expect(vi.mocked(Notice)).toHaveBeenCalledTimes(1);
  });
});

describe("Drain: geblockter Persist", () => {
  beforeEach(() => { vi.mocked(Notice).mockClear(); vi.useFakeTimers(); vi.setSystemTime(0); });
  afterEach(() => { vi.useRealTimers(); });

  it("meldet einmal, markiert den Index als ungesund und bettet erst nach wachsendem Abstand neu ein", async () => {
    const x = await aufbau();
    const li = x.fake.liveIndexer as LiveIndexer;
    const persist = vi.spyOn(li, "persist").mockRejectedValue(new PersistBlockedError("shrink", "blockiert"));
    const drain = vi.fn(proto.drainPending);
    Object.assign(x.fake, {
      isSwitchingIndexDir: false, pause: { isPaused: () => false }, embedderReady: async () => true, drainPending: drain, drainBlock: null,
      noteDrainBlock: intern.noteDrainBlock, persistBlockedMessage: intern.persistBlockedMessage, blockedMessage: intern.blockedMessage,
    });
    Object.defineProperty(x.fake.pendingQueue as object, "size", { get: () => x.queue().length });
    const tick = async (bis: number) => { vi.setSystemTime(bis); await proto.maybeDrainPending.call(x.fake); };
    await tick(0);
    expect(drain).toHaveBeenCalledTimes(1);
    expect(x.fake.indexHealthy).toBe(false);
    expect(new Set(x.queue())).toEqual(new Set(["a.md", "kaputt.md", "weg.md"]));   // die echte Warteschlange ist eine Menge
    const nachErstem = vi.mocked(Notice).mock.calls.length;
    await tick(60_000);                     // eine Minute: zu früh
    expect(drain).toHaveBeenCalledTimes(1);
    await tick(120_000);                    // zweiter Versuch, wieder blockiert: keine zweite Schreibschutz-Meldung
    expect(drain).toHaveBeenCalledTimes(2);
    expect(vi.mocked(Notice).mock.calls.length).toBe(nachErstem);
    await tick(120_000 + 180_000);          // 3 Minuten später: noch zu früh (Abstand jetzt 4)
    expect(drain).toHaveBeenCalledTimes(2);
    persist.mockResolvedValue(undefined as never);
    await tick(120_000 + 240_000);
    expect(drain).toHaveBeenCalledTimes(3);
    expect(x.fake.drainBlock).toBeNull();
  });
});
