/**
 * Der Läufer des Messrahmens, ohne Obsidian: misst Suche, Chat-Kontext und verwandte Notizen über eine Index-Kopie.
 *
 * Die Auswahl rechnet er nicht nach, er ruft den Code des Plugins:
 *  - Suche: `RetrievalFacade.embedQuery` und `searchVector` mit k und minSim aus den Einstellungen; das ist dieselbe Rechnung wie
 *    `search()` (beide lösen k, minSim und exclude über `resolveOpts` auf), hier in zwei Schritten, damit Einbetten und Durchlauf getrennt
 *    gemessen werden. Ein Test hält die Gleichheit mit `search()` fest.
 *  - Chat-Kontext: das `ContextPanel` des Chats mit denselben Anschlüssen wie in `main.ts` (`embedQuery`, `searchVector(vec, { k: n })`);
 *    gemessen wird `autoDocs`, also genau die Notizen, die automatisch in den Kontext gehen (`chatK`, ohne Gepinntes).
 *  - Verwandte: `RetrievalFacade.related` (das Panel), aus dem Index, ohne Einbetten.
 *
 * Varianten-Arme: ein Arm ist ein Präfix vor dem Anfragetext (Basis: leer). Er wirkt nur auf Suche und Chat; „verwandte Notizen“ betten
 * nichts ein und laufen einmal.
 */
import { ContextPanel } from "../../src/vendor/kit-app/vault-retrieval/core/context_panel";
import { RetrievalFacade } from "../../src/vendor/kit-app/vault-retrieval/core/retrieval_facade";
import type { Embedder } from "../../src/vendor/kit/embeddings-client";
import { Retriever, type VectorIndex } from "../../src/vendor/kit/vector-index";
import { pruefe, zeilen, type Fall, type Frage, type Teil, type Urteil, type Zeile } from "./kern";

export interface Einstellungen { k: number; minSim: number; exclude: string[]; chatK: number }
export interface Arm { name: string; praefix: string }
export interface Paar { a: string; b: string }

export interface MesslaufOptionen {
  index: VectorIndex;
  fragen: readonly Frage[];
  paare: readonly Paar[];
  /** `null`: kein Endpunkt, Suche und Chat entfallen (nur Verwandte). */
  embedder: Embedder | null;
  einstellungen: Einstellungen;
  arme: readonly Arm[];
  /** Rang, bis zu dem ein Fall besteht, je Teil (Vorgabe: Suche und Verwandte 10, Chat chatK) */
  schwellen?: Partial<Record<Teil, number>>;
  /** Fortschritt auf stderr o. ä. */
  melde?: (text: string) => void;
  /** Der Index trägt eine Zeile je Chunk (Pfade mehrfach): eine Notiz zählt mit ihrem besten Chunk, Verwandte mit dem besten Chunk-Paar. */
  besterChunk?: boolean;
}

export interface MesslaufErgebnis { faelle: Fall[]; urteile: Urteil[]; zeilen: Zeile[] }

/** Ein Treffer je Notiz: die Liste ist nach Score sortiert, der erste je Pfad ist ihr bester Chunk. */
function jeNotiz<T extends { path: string }>(hits: readonly T[]): T[] {
  const gesehen = new Set<string>();
  return hits.filter((h) => !gesehen.has(h.path) && gesehen.add(h.path) !== undefined);
}

/** Verwandte über Chunk-Zeilen: je Chunk der Ausgangsnotiz suchen, je Zielnotiz den höchsten Score behalten (bestes Chunk-Paar). */
function besteChunkPaare(index: VectorIndex, quelle: string, suche: (vec: Float32Array) => readonly { path: string; score: number }[]): { path: string; score: number }[] {
  const beste = new Map<string, { path: string; score: number }>();
  index.paths.forEach((p, i) => {
    if (p !== quelle) return;
    for (const h of suche(index.vectors.subarray(i * index.dim, (i + 1) * index.dim))) {
      if (h.path !== quelle && h.score > (beste.get(h.path)?.score ?? -Infinity)) beste.set(h.path, h);
    }
  });
  return [...beste.values()].sort((a, b) => b.score - a.score);
}

/** Bester voller Rang (1-basiert) einer erwarteten Notiz ohne k, minSim und Ausschluss, mit ihrem Score. */
function vollerRang(index: VectorIndex, vec: Float32Array | null, erwartet: readonly string[], skip?: string): { rang: number; score: number } | null {
  if (!vec) return null;
  const r = new Retriever(index);
  const opts = { k: index.count, minSim: -Infinity, exclude: [] };
  // Ohne Chunk-Zeilen ändern beide Schritte nichts: jeder Pfad steht einmal, die Notiz hat eine Zeile.
  const hits = skip === undefined ? jeNotiz(r.search(vec, opts)) : besteChunkPaare(index, skip, (v) => r.search(v, opts));
  const i = hits.findIndex((h) => erwartet.includes(h.path));
  return i < 0 ? null : { rang: i + 1, score: hits[i]?.score ?? NaN };
}

/** Die erwarteten Notizen, die im Index stehen; fehlt eine, ist die Frage nur mit den übrigen messbar, fehlen alle, ist sie ungültig. */
function imIndex(index: VectorIndex, pfade: readonly string[]): string[] {
  return pfade.filter((p) => index.rowFor(p) >= 0);
}

/** Facade mit einem Embedder, der den Präfix des Arms vor jede Anfrage setzt und Dauer und Vektor des letzten Aufrufs festhält. */
function facadeFuer(o: MesslaufOptionen, arm: Arm, messung: { ms: number; vec: Float32Array | null }): RetrievalFacade {
  const s = o.einstellungen;
  return new RetrievalFacade({
    getIndex: () => o.index,
    embedderReady: () => Promise.resolve(o.embedder !== null),
    embed: async (texts) => {
      if (!o.embedder) throw new Error("kein Endpunkt");
      const t0 = performance.now();
      const v = await o.embedder.embed(texts.map((t) => arm.praefix + t));
      messung.ms = performance.now() - t0;
      return v;
    },
    settings: () => ({ k: s.k, minSim: s.minSim, exclude: s.exclude }),
    readVault: () => Promise.reject(new Error("Messrahmen liest keine Notizen")),
  });
}

export async function fuehreMesslaufAus(o: MesslaufOptionen): Promise<MesslaufErgebnis> {
  const faelle: Fall[] = [];
  const s = o.einstellungen;
  const aktiv = o.fragen.filter((f) => f.aktiv);
  /** `searchVector` des Plugins; bei Chunk-Zeilen erst alles holen, je Notiz zusammenlegen, dann auf k kürzen. */
  const suche = (facade: RetrievalFacade, vec: Float32Array, k: number, minSim?: number): ReturnType<RetrievalFacade["searchVector"]> => {
    const r = facade.searchVector(vec, { k: o.besterChunk ? o.index.count : k, ...(minSim === undefined ? {} : { minSim }) });
    return o.besterChunk && r.kind === "hits" ? { kind: "hits", hits: jeNotiz(r.hits).slice(0, k) } : r;
  };

  for (const arm of o.embedder ? o.arme : []) {
    const messung = { ms: NaN, vec: null as Float32Array | null };
    const facade = facadeFuer(o, arm, messung);
    for (const f of aktiv) {
      const erwartet = imIndex(o.index, f.erwartet);
      const basis = { arm: arm.name, id: f.id, erwartet };
      const fehlt = erwartet.length === 0 ? `erwartete Notiz nicht im Index (${f.erwartet.join(", ") || "keine angegeben"})` : null;

      // ── Suche ──
      if (fehlt || f.suche === undefined) {
        faelle.push({ teil: "suche", ...basis, liste: null, ungueltig: fehlt ?? "kein Suchtext" });
      } else {
        messung.ms = NaN;
        const e = await facade.embedQuery(f.suche);
        if (e.kind !== "vec") {
          faelle.push({ teil: "suche", ...basis, liste: null, ungueltig: `Endpunkt: ${e.kind}` });
        } else {
          const t0 = performance.now();
          const r = suche(facade, e.vec, s.k, s.minSim);
          const durchlaufMs = performance.now() - t0;
          faelle.push({
            teil: "suche", ...basis, liste: r.kind === "hits" ? r.hits.map((h) => h.path) : [],
            voll: vollerRang(o.index, e.vec, erwartet), einbettenMs: messung.ms, durchlaufMs,
          });
        }
      }

      // ── Chat-Kontext (das Panel des Chats) ──
      if (fehlt || f.chat === undefined) {
        faelle.push({ teil: "chat", ...basis, liste: null, ungueltig: fehlt ?? "kein Chat-Text" });
      } else {
        let vec: Float32Array | null = null;
        let fehler: string | null = null;
        let durchlaufMs = NaN;
        messung.ms = NaN;
        const panel = new ContextPanel({
          embed: async (q) => {
            const r = await facade.embedQuery(q);
            if (r.kind !== "vec") { fehler = `Endpunkt: ${r.kind}`; throw new Error(fehler); }
            vec = r.vec;
            return r.vec;
          },
          search: (v, n) => {
            const t0 = performance.now();
            const r = suche(facade, v, n);
            durchlaufMs = performance.now() - t0;
            return r.kind === "hits" ? r.hits.map((h) => h.path) : [];
          },
          getActivePath: () => null,
          pickNote: () => Promise.resolve(null),
        }, s.chatK);
        await panel.setQuery(f.chat);
        if (fehler !== null) faelle.push({ teil: "chat", ...basis, liste: null, ungueltig: fehler });
        else faelle.push({ teil: "chat", ...basis, liste: [...panel.autoDocs], voll: vollerRang(o.index, vec, erwartet), einbettenMs: messung.ms, durchlaufMs });
      }
    }
    o.melde?.(`Arm ${arm.name}: ${aktiv.length} Fragen`);
  }

  // ── Verwandte Notizen (Wikilink-Paare, ohne Einbetten) ──
  const facade = facadeFuer(o, { name: "basis", praefix: "" }, { ms: NaN, vec: null });
  for (const p of o.paare) {
    const basis = { teil: "verwandte" as const, arm: "basis", id: `${p.a} → ${p.b}`, erwartet: [p.b] };
    if (o.index.rowFor(p.a) < 0 || o.index.rowFor(p.b) < 0) {
      faelle.push({ ...basis, liste: null, ungueltig: `${o.index.rowFor(p.a) < 0 ? p.a : p.b} nicht im Index` });
      continue;
    }
    const t0 = performance.now();
    const r = facade.related(p.a);
    if (r.kind !== "hits") { faelle.push({ ...basis, liste: null, ungueltig: `related: ${r.kind}` }); continue; }
    const hits = o.besterChunk
      ? besteChunkPaare(o.index, p.a, (v) => { const x = facade.searchVector(v, { k: o.index.count }); return x.kind === "hits" ? x.hits : []; }).slice(0, s.k)
      : r.hits;
    const durchlaufMs = performance.now() - t0;
    faelle.push({ ...basis, liste: hits.map((h) => h.path), voll: vollerRang(o.index, o.index.vectorFor(p.a), [p.b], p.a), durchlaufMs });
  }
  o.melde?.(`Verwandte: ${o.paare.length} Paare`);

  const urteile = faelle.map((f) => pruefe(f, { chatK: s.chatK, minSim: s.minSim, ...(o.schwellen ? { schwellen: o.schwellen } : {}) }));
  return { faelle, urteile, zeilen: zeilen(faelle, urteile) };
}
