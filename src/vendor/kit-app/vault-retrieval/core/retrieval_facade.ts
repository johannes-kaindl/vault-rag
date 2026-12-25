// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/core/retrieval_facade.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import {
  RetrievalFacade as KitRetrievalFacade, type RetrievalDeps as KitRetrievalDeps,
  type EmbedResult, type EmptyResult, type SearchResult, type VecSearchResult, type RelatedResult, type RetrieveOverrides,
} from "../../../kit/retrieval-facade";
import type { RetrieveOpts } from "../../../kit/vector-index";
import { normalizeRelPath } from "../../../kit/rel-path";
import { chunkMarkdown } from "../../../kit/chunker";
import { embedPrefixesFor, withEmbedPrefix, type EmbedRole } from "../../../kit/embed-prefix";
import { withTimeout, type TimeoutTimers } from "../../../kit/timeout";

export type {
  RetrieveOverrides, EmbedResult, EmptyResult, SearchResult, VecSearchResult, RelatedResult,
} from "../../../kit/retrieval-facade";

/** Die Anschlüsse des Kit-Kerns plus der Vault-Lesezugriff des MCP-Kanals. */
export interface RetrievalDeps extends KitRetrievalDeps {
  /** Volltext einer vault-relativen Notiz (main.ts übergibt sie symlink-guarded). */
  readVault(rel: string): Promise<string>;
  /** Embedding pausiert (Spec 2026-09-17, E3)? Dann antworten `embedQuery` und `search` mit `paused`, BEVOR der Ready-Check
   *  oder ein Embedding-Aufruf läuft. Fehlt der Anschluss: nie pausiert. */
  isPaused?: () => boolean;
  /** Notizen, die aus Treffern fallen (Obsidians „Ausgeschlossene Dateien“). */
  hidden?: (path: string) => boolean;
  /** true: der aufgelöste Endpunkt passt nicht zum Index-Modell. Die Antwort darf selbst neu auflösen (der richtige Endpunkt kann zurück sein). */
  wrongModel?: () => Promise<boolean>;
  /** Das Modell, das einbettet: bestimmt den Präfix der Suchanfrage (code-kit `embed-prefix`). Fehlt der Anschluss: kein Präfix. */
  queryModel?: () => string;
  /** Zeitgeber der Frist für die Suchanfrage (`SEARCH_EMBED_TIMEOUT_MS`). Fehlt der Anschluss: keine Frist. */
  timers?: TimeoutTimers;
}

/** So lange wartet eine Suchanfrage (Panel, Plugin-API, MCP, CLI) auf den Embedding-Endpunkt, danach `offline`. Über den 12 bis 23 s, die ein geteilter Ollama unter Last für eine Einzelanfrage
 *  brauchte (code-kit `embeddings-client`, 2026-10-10), und unter den mindestens 60 s, die das Obsidian-CLI auf einen Befehl wartet. Gilt nicht für Notiz-Texte (Index, Reindex, Vorlagen-Ranking). */
export const SEARCH_EMBED_TIMEOUT_MS = 30_000;

/** Pause ist eine Entscheidung des Nutzers, kein Ausfall: ein eigener Zustand neben `offline`, nie dahinein gefaltet. */
export type PausedResult = { kind: "paused" };

/** Die Verbindung bettet mit einem anderen Modell als der Index (`skipped-model`): Treffer wären beliebig, also gar keine. */
export type WrongModelResult = { kind: "wrong-model" };

/** Warum eine vorhandene Notiz nicht im Index steht: ohne Text (nur Frontmatter oder leer, bleibt dauerhaft draußen, bis jemand Inhalt schreibt) oder mit Text
 *  (der Indexer zieht nach). `unknown`: die Datei ist nicht zu lesen oder der Pfad nicht zulässig — dann bleibt es bei der allgemeinen Antwort. */
export type NotIndexedCause = "frontmatter-only" | "pending" | "unknown";

export type ReadResult = { kind: "ok"; text: string } | { kind: "not-found"; path: string } | { kind: "invalid"; path: string; reason: string };

/** Path-Guard für readNote: vault-relativ, kein Traversal, nur .md, exclude-Präfix (case-insensitiv).
 *  Gibt den normalisierten vault-relativen Pfad zurück. Die Segmentregeln kommen aus code-kit `rel-path` (`normalizeRelPath`,
 *  Ergebnis mit `problem`, kein Wurf); hier wird `problem` in die Meldung übersetzt. Reine String-Logik (kein node:path).
 *
 *  Die Meldungen sind bewusst ENGLISCH und laufen NICHT durch `t()`: `readNote` hat genau einen
 *  Konsumenten — `mcp/tools.ts`, den Loopback-JSON-RPC-Kanal. Das liest ein Agent, kein Mensch in
 *  einer lokalisierten Oberfläche. Die Plugin-API (`plugin_api.ts`) trägt bewusst kein readNote. */
export function resolveNotePath(rel: string, exclude: string[]): string {
  const r = normalizeRelPath(rel);
  if (!r.ok) {
    if (r.problem === "absolute") throw new Error(`Only vault-relative paths are allowed: "${rel}"`);
    if (r.problem === "traversal") throw new Error(`Path escapes the vault: "${rel}"`);
    if (r.problem === "nul") throw new Error(`Path contains a NUL byte: "${rel}"`);
    throw new Error(`Only Markdown notes (.md) can be read: "${rel}"`);
  }
  const norm = r.path;
  if (!norm.toLowerCase().endsWith(".md")) throw new Error(`Only Markdown notes (.md) can be read: "${rel}"`);
  const normLower = norm.toLowerCase();
  const hit = exclude.find(e => e && normLower.startsWith(e.toLowerCase()));
  if (hit) throw new Error(`Path is under excluded prefix "${hit}": "${rel}"`);
  return norm;
}

/** Der Such-Kern (embedQuery, search, searchVector, related) liegt in code-kit; hier steht eine dünne Hülle darum, die
 *  zwei Dinge hat, die nur vault-rag braucht: den Pause-Zustand (`paused` VOR jedem Embedding-Aufruf; als Hülle statt Unterklasse,
 *  weil ein zusätzlicher Ergebnis-Zustand den Rückgabetyp der Basis erweitern würde) und `readNote` mit dem Path-Guard für den
 *  MCP-Kanal. */
export class RetrievalFacade {
  private readonly core: KitRetrievalFacade;
  constructor(protected readonly deps: RetrievalDeps) {
    this.core = new KitRetrievalFacade({
      ...deps,
      // Erst `embedderReady()` löst bei einem Ausfall auf einen anderen Endpunkt auf: die Modellprüfung wird danach wiederholt, bevor etwas eingebettet wird.
      embedderReady: async () => (await deps.embedderReady()) && !(await deps.wrongModel?.()),
      embed: (texts, opts) => this.embedForRole(texts, opts),
    });
  }

  /** `role: "document"` für eine „Anfrage“, die eine ganze Passage ist (Chat-Kontext): ohne Präfix und ohne die Frist der Suche. Vorgabe `query`. */
  async embedQuery(text: string, opts: { role?: EmbedRole } = {}): Promise<EmbedResult | PausedResult | WrongModelResult> {
    if (this.deps.isPaused?.()) return { kind: "paused" };
    if (await this.deps.wrongModel?.()) return { kind: "wrong-model" };
    return this.unlessSwitched(await this.core.embedQuery(text, opts));
  }

  /** „offline“ kann heißen: der Endpunkt, auf den `embedderReady()` gewechselt hat, bietet ein fremdes Modell. */
  private async unlessSwitched<R extends { kind: string }>(r: R): Promise<R | WrongModelResult> {
    return r.kind === "offline" && (await this.deps.wrongModel?.()) ? { kind: "wrong-model" } : r;
  }

  /** Notizen, die nicht gezeigt werden (Obsidians „Ausgeschlossene Dateien“): ein vorhandener Index trägt ihre Zeilen noch. Es wird doppelt so viel geholt und dann gekürzt. */
  private shown<R extends { kind: string }, O extends { k?: number }>(run: (opts?: O) => R, opts: O | undefined): R {
    const hidden = this.deps.hidden;
    if (!hidden) return run(opts);
    const k = opts?.k ?? this.deps.settings().k;
    const r = run({ ...opts, k: k * 2 } as O);
    const hits = (r as { hits?: { path: string }[] }).hits;
    return hits ? { ...r, hits: hits.filter((h) => !hidden(h.path)).slice(0, k) } : r;
  }

  /** Nur die Anfrage-Seite bekommt Präfix und Frist. Den Präfix bekommen nur Familien OHNE Dokument-Präfix (Qwen3-Embedding, gemessen; mxbai, BGE, Arctic laut Model Card): bei ihnen bleibt der
   *  bestehende Index gültig. Wer auch die Dokumente mit Präfix will (nomic, E5, EmbeddingGemma), müsste neu indexieren; deren Anfrage geht deshalb unverändert hinaus. */
  private async embedForRole(texts: string[], opts?: { role?: EmbedRole }): Promise<Float32Array[]> {
    if (opts?.role !== "query") return this.deps.embed(texts, opts);
    const prefixes = embedPrefixesFor(this.deps.queryModel?.() ?? "");
    const work = this.deps.embed(prefixes && prefixes.document === undefined ? withEmbedPrefix(texts, "query", prefixes) : texts, opts);
    if (!this.deps.timers) return work;
    const r = await withTimeout(work, SEARCH_EMBED_TIMEOUT_MS, this.deps.timers);
    if (r.timedOut) throw new Error(`Embedding: no answer after ${SEARCH_EMBED_TIMEOUT_MS} ms`);
    return r.value;
  }
  /** Eine ganze Notiz (oder Vorlage) → ein Vektor im Index-Raum, auf demselben Weg wie die Zeile im Index: Frontmatter ab, in Chunks von
   *  höchstens 800 Zeichen, jeder Chunk eingebettet, Mittelwert, normalisiert (Kit `RetrievalFacade.embedNote`, die Hülle setzt davor nur die Pause). `embedQuery` schickt den Text als EINEN
   *  Eintrag, und ein Server schneidet ihn still auf seinen Kontext ab (Ollama über /v1/embeddings: 41.600 Zeichen ergaben 4.095 Token, Antwort 200,
   *  Bericht zu 0.48.0); für kurze Anfragen ist das richtig, für eine ganze Notiz nicht. Darum laufen Typerkennung, Vorlagen-Ranking und der
   *  Vorlagen-Fallback über diesen Weg: sie sehen von einer Notiz so viel wie der Index. Ein Chunk ist kürzer als jeder Kontext eines
   *  Embedding-Modells, also wird nichts mehr gekürzt und es gibt nichts anzuzeigen. */
  async embedNote(text: string): Promise<EmbedResult | PausedResult | EmptyResult | WrongModelResult> {
    if (this.deps.isPaused?.()) return { kind: "paused" };
    if (await this.deps.wrongModel?.()) return { kind: "wrong-model" };
    return this.unlessSwitched(await this.core.embedNote(text));
  }
  async search(query: string, opts?: Partial<RetrieveOverrides>): Promise<SearchResult | PausedResult | WrongModelResult> {
    if (this.deps.isPaused?.()) return { kind: "paused" };
    if (await this.deps.wrongModel?.()) return { kind: "wrong-model" };
    const hidden = this.deps.hidden;
    if (!hidden) return this.unlessSwitched(await this.core.search(query, opts));
    const k = opts?.k ?? this.deps.settings().k;
    const r = await this.unlessSwitched(await this.core.search(query, { ...opts, k: k * 2 }));
    return r.kind === "hits" ? { ...r, hits: r.hits.filter((h) => !hidden(h.path)).slice(0, k) } : r;
  }
  searchVector(vec: Float32Array, opts?: Partial<RetrieveOpts>): VecSearchResult { return this.shown((o) => this.core.searchVector(vec, o), opts); }
  /** Verwandte Notizen zu einem Pfad. Der Pfad ist ein EXAKTER Schlüssel im Index (kein Dateizugriff): `..`, absolute Pfade, NUL und
   *  Backslash treffen keinen Eintrag und enden als `not-indexed`. Ein Pfad unter `exclude` ebenso, auch wenn ein alter Index ihn noch trägt
   *  (wie `readNote`; die Antwort ist dieselbe wie für einen unbekannten Pfad, sie verrät nicht, ob er im Index steht). */
  related(path: string, opts?: Partial<RetrieveOverrides>): RelatedResult {
    const lower = path.toLowerCase();
    if (this.deps.settings().exclude.some(e => e && lower.startsWith(e.toLowerCase()))) return { kind: "not-indexed", path };
    if (this.deps.hidden?.(path)) return { kind: "not-indexed", path };
    return this.shown((o) => this.core.related(path, o), opts);
  }

  /** Warum `related` für `relPath` mit `not-indexed` antwortet. Nur für den Werkzeugweg (`related_notes`), nie für die öffentliche API: das Lesen der Datei
   *  steht hinter dem Path-Guard (`resolveNotePath`: Traversal, absolute Pfade, NUL, Nicht-Markdown und `exclude` enden als `unknown`, ohne einen Dateizugriff),
   *  und die Antwort für einen Pfad, den es nicht gibt, ist dieselbe wie für einen unzulässigen. Chunks zählt derselbe Chunker, der beim Einbetten entscheidet. */
  async notIndexedCause(relPath: string): Promise<NotIndexedCause> {
    // Zusätzlich zum Path-Guard: Backslash und Steuerzeichen (Windows-Laufwerkspfad, Backspace in einem Dateinamen) lesen wir nie. `resolveNotePath` normalisiert den Backslash zum Schrägstrich und lässt Steuerzeichen durch (sie
    // enden bei `readNote` als „nicht gefunden“); hier wäre ein Treffer eine Aussage über die Datei, und `related` hat sie nie gelesen.
    if ([...relPath].some((ch) => ch === "\\" || ch.charCodeAt(0) < 0x20)) return "unknown";
    let rel: string;
    try { rel = resolveNotePath(relPath, this.deps.settings().exclude); } catch { return "unknown"; }
    if (this.deps.hidden?.(rel)) return "unknown";
    let text: string;
    try { text = await this.deps.readVault(rel); } catch { return "unknown"; }
    return chunkMarkdown(text).length === 0 ? "frontmatter-only" : "pending";
  }

  /** Volltext einer Notiz mit Path-Guard. Ungültige Pfade → invalid (Grund erhalten). */
  async readNote(relPath: string): Promise<ReadResult> {
    let rel: string;
    try {
      rel = resolveNotePath(relPath, this.deps.settings().exclude);
    } catch (e) {
      return { kind: "invalid", path: relPath, reason: (e as Error).message };
    }
    // Wie eine unbekannte Notiz: die Antwort verrät nicht, dass es eine ausgeschlossene gibt.
    if (this.deps.hidden?.(rel)) return { kind: "not-found", path: relPath };
    try {
      return { kind: "ok", text: await this.deps.readVault(rel) };
    } catch {
      return { kind: "not-found", path: relPath };
    }
  }
}
