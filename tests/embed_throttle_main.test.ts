import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import VaultRagPlugin from "../src/main";
import { EmbeddingPause } from "../src/embedding_pause";
import type { Embedder } from "../src/vendor/kit/embeddings-client";

/**
 * Die Drossel an ihrer Verdrahtung in `main.ts`. `embed_throttle.test.ts` baut die Komposition nach; ohne diese Datei blieb die ganze Suite grün,
 * wenn `main.ts` die Drossel an keinem Indexer mehr einschaltete (Mutationsprobe 2026-12-05).
 */

afterEach(() => { vi.restoreAllMocks(); });

/** Die ECHTEN Methoden `countedEmbedder` und `throttledEmbedder` auf einer Attrappe; Uhr und Timer sind gefälscht, jede Anfrage dauert 400 ms. */
function plugin(embedThrottle: string) {
  let t = 0;
  const log: string[] = [];
  const slept: number[] = [];
  vi.spyOn(Date, "now").mockImplementation(() => t);
  vi.spyOn(window, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => { slept.push(ms ?? 0); t += ms ?? 0; queueMicrotask(fn); return 0; }) as never);
  const server: Embedder = { embed: async (texts) => { log.push(`${t}:${texts.length}`); t += 400; return texts.map(() => new Float32Array(1)); } };
  const store = new Map<string, string>();
  const proto = VaultRagPlugin.prototype as unknown as Record<string, unknown>;
  const fake = {
    pause: new EmbeddingPause({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: (k) => { store.delete(k); } }),
    emb: { embedder: () => server },
    embedCounter: { count: () => undefined },
    settings: { embedThrottle },
    throttleCache: null,
    countedEmbedder: proto.countedEmbedder,
    throttledEmbedder: proto.throttledEmbedder,
  };
  const embedder = (whenPaused: "wait" | "throw", throttled?: boolean) =>
    (fake.countedEmbedder as (label: () => string, w: "wait" | "throw", d?: boolean) => Embedder).call(fake, () => "x", whenPaused, throttled);
  return { fake, log, slept, indexer: () => embedder("wait", true), abfrage: () => embedder("throw") };
}

describe("Drossel in main.ts", () => {
  it("der Indexer schickt zwei gleichzeitige Aufrufe nacheinander, mit Pause so lang wie die letzte Anfrage", async () => {
    const x = plugin("1");
    const indexer = x.indexer();
    await Promise.all([indexer.embed(["a"]), indexer.embed(["b"])]);
    expect(x.log).toEqual(["0:1", "800:1"]);
    expect(x.slept).toEqual([400, 400]);
  });

  it("zwei Indexer-Instanzen (neu gesät während eines Laufs) teilen sich eine Drossel", async () => {
    const x = plugin("1");
    await Promise.all([x.indexer().embed(["a"]), x.indexer().embed(["b"])]);
    expect(x.log).toEqual(["0:1", "800:1"]);
  });

  it("Abfragen (Suche, Chat) laufen ohne Drossel", async () => {
    const x = plugin("1");
    const abfrage = x.abfrage();
    await Promise.all([abfrage.embed(["a"]), abfrage.embed(["b"])]);
    expect(x.slept).toEqual([]);
    expect(x.log).toEqual(["0:1", "400:1"]);
  });

  it("eine geänderte Einstellung gilt ab dem nächsten Aufruf desselben Indexers", async () => {
    const x = plugin("0");
    const indexer = x.indexer();
    await indexer.embed(["a"]);
    expect(x.slept).toEqual([]);
    x.fake.settings.embedThrottle = "2";
    await indexer.embed(["b"]);
    expect(x.slept).toEqual([800]);
  });

  it("jeder LiveIndexer in main.ts bekommt den gedrosselten Embedder", () => {
    const zeilen = readFileSync(resolve(__dirname, "../src/main.ts"), "utf8").split("\n").filter((z) => z.includes("new LiveIndexer("));
    expect(zeilen.length).toBeGreaterThan(0);
    expect(zeilen.filter((z) => !/this\.countedEmbedder\(.*, "wait", true\)/.test(z))).toEqual([]);
  });
});
