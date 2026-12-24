// vendored from code-kit@0.145.0, src/ts/pure/live-indexer.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// uebernommen aus vault-rag/src/live_indexer.ts, 2026-10-11 (Änderungen: Dimension als Option statt Konstante INDEX_DIM, Embedder-Interface statt der Klasse EmbeddingClient, IndexStorage statt VaultAdapter, `now` injizierbar, source_dim aus dem beobachteten Vektor, Dimensions-Guard, `noUncheckedIndexedAccess`-clean; Ablauf und Guards sonst unverändert; die Warnungen in der Konsole tragen nicht mehr den Namen des ersten Nutzers)
/** The indexer: holds one vector per note in memory, keeps them current note by note (`update`, `remove`, `rename`),
 *  rebuilds all (`reindexAll`) or only the missing ones (`healMissing`), and writes the container with the guards of
 *  `index-guard` in front of every write. The embedding source (`Embedder`), the file store (`IndexStorage`) and the way
 *  a note is read (a callback) are injected; there is no I/O in here.
 *
 *  Origin: vault-rag (`LiveIndexer`). **Dimension:** the second consumer (Oneiron) indexes with 1 024 dimensions, so it
 *  is the option `dim` (default 256 = what vault-rag always used), not a constant. An index on disk with another
 *  dimension is refused like one built with another model (`assertDimSafeToPersist`), and `init` refuses to load one.
 *
 *  **Cancel.** `cancelReindex` stops every `reindexAll` and `healMissing` that is going, each through its own mark: it does
 *  not reach a run that starts afterwards.
 *
 *  **A persist never drops the row of a note whose recomputation failed.** A note that `reindexAll` could not read or embed
 *  keeps the row it had before the run, with its old stamp, as long as that row is in this indexer's vector space; a row of
 *  another model is never kept and never merged, and a `rename` during the run does not carry one into the result either
 *  (the new path comes back in `report.failed`, without a row). Where a row cannot be kept (model or dimension changed, the index was never
 *  loaded, the container cannot be read), nothing writes over it: no checkpoint, no write after a cancel, and `persist`
 *  refuses (`PersistBlockedError`, kind "incomplete", "unreadable" or "model-mismatch") — the **hold**. A note that failed and
 *  had no row on disk holds nothing. The hold ends with the next `reindexAll` (which sets its own), with `init`, with a
 *  `persist` that goes through, and by itself once every row it is about is there again (`healMissing`, `update`) or its
 *  note is gone (`remove`, an `update` that finds it empty). `report.kept`, `report.held` and `report.atRisk` say after a run
 *  which of this happened. A read that fails counts like a failed embedding: a note that left the vault has to be reported
 *  with `remove`, or left out of `paths`.
 *
 *  **`source_dim`** in the header is the length of the vectors the model returned BEFORE they were cut to `dim`
 *  (4 096 for qwen3-embedding:8b). It was written as the index dimension and never read; now it is the first vector this
 *  indexer saw, else the value of the manifest it was initialised from, else `dim`. */

import { chunkMarkdown } from "./chunker";
import { toIndexVector } from "./embed-vector";
import type { Embedder } from "./embeddings-client";
import { CONTAINER_FILE, encodeContainer, decodeContainer, type FileStamp } from "./index-container";
import {
  assertSafeToPersist, assertModelSafeToPersist, assertDimSafeToPersist, embeddingModelMatchesIndex, PersistBlockedError, UNBEKANNTER_STEMPEL,
  type PersistDecision, type PersistReason,
} from "./index-guard";
import { VectorIndex, quantizeInt8, type IndexManifest, type IndexStorage } from "./vector-index";

/** What vault-rag always used. */
export const DEFAULT_INDEX_DIM = 256;
/** Notizen je Zwischenstand. 250 ist klein genug, dass ein Abbruch wenig kostet, und gross
 *  genug, dass das Schreiben des Containers (~2 MB) den Lauf nicht dominiert. */
const CHECKPOINT_EVERY = 250;
/** Chunks je Embedding-Anfrage beim Voll-Reindex. Deckungsgleich mit der internen Batchgroesse
 *  von `EmbeddingClient.embed` — die batchte schon immer zu 32, bekam aber bis 2026-09-05 nur
 *  die Chunks EINER Notiz auf einmal (typisch 1-5), lief also fast immer im Leerlauf. Am echten
 *  Endpunkt gemessen: 1 Chunk kostet 3,62 s, 32 Chunks kosten 4,68 s — der Aufruf-Overhead
 *  dominiert, nicht die Arbeit. */
const EMBED_BATCH = 32;
/** int8 quantisation of a unit vector: ±1 ↔ ±127. Part of the format; the reader takes `scale` from the manifest. */
export const INT8_SCALE = 127;

/** Ergebnis eines (Delta-)Reindex-Laufs: ergänzte Notizen, chunk-lose (leer / nur
 *  Frontmatter → nie indexierbar) und fehlgeschlagene (Lese-/Embed-Fehler → beim
 *  nächsten Lauf erneut versuchen). */
export interface HealReport {
  added: number;
  skippedEmpty: string[];
  failed: string[];
  /** Der Lauf wurde vorzeitig beendet (`cancelReindex`). `added`/`skippedEmpty`/`failed` zaehlen
   *  dann nur, was bis dahin bearbeitet wurde — der Index selbst bleibt trotzdem vollstaendig.
   *  (After a cancelled `healMissing` the notes not reached are still missing, as before the run.) */
  cancelled: boolean;
}

/** The report of a full reindex. */
export interface ReindexReport extends HealReport {
  /** The paths out of `failed` whose row from before the run is still in the index, under its old stamp. A path in `failed`
   *  and not in here has no row from before in the result (a live `update` during the run may have given it a new one). */
  kept: string[];
  /** `true`: the run wrote nothing over the rows it could not replace, and `persist` refuses to (see the module header for
   *  when that ends). `false`: persist as after any run. */
  held: boolean;
  /** With `held`: the paths whose row on disk a `persist` with `acceptIncomplete` would drop, as of the end of the run, for
   *  telling the user before asking. `null`: the container cannot be read, so it is not known. Empty when not `held`, and
   *  after a cancelled run whose own rows were discarded (there is nothing to accept then). */
  atRisk: string[] | null;
  /** `true`: the run was cancelled and put the earlier holdings back, its own rows are gone and it wrote nothing (the model on disk or in memory is
   *  another one, or the container cannot be read). The index of the caller is the one from before the run. */
  rolledBack: boolean;
  /** `true`: at least one embed of this run came from another model than the one the indexer was set to (an endpoint switched mid-run),
   *  even when the run switched back later. Rows of the in-between model sit in the result under the indexer's model name, so the caller
   *  must re-embed the notes the switch touched (or the whole run). It stays `true` after a switch back: the run is not made whole again. */
  modelSwitched: boolean;
}

/** Options of {@link LiveIndexer.persist}. */
export interface PersistOptions {
  /** For this call only: write although notes the last full reindex did not replace lose the row they have on disk. For notes
   *  that fail every time, after the caller has said so to the user. It has no effect after a cancelled run that discarded its
   *  own rows (changed model or unreadable container): what is in memory then must not replace the container. */
  acceptIncomplete?: boolean;
}

/** The cancel mark of one run. */
interface RunMark { cancel: boolean }

/** What a full reindex left open towards the container, read by `persist`. */
interface Hold {
  /** Notes the run did not replace and whose row on disk the result may lack. */
  readonly open: Set<string>;
  /** The run threw its own rows away and put the earlier holdings back (cancel under a changed model). */
  readonly rolledBack: boolean;
}

/** Klassifikation eines Live-Updates: "empty" = Notiz ist chunk-los und wurde aus dem
 *  Index entfernt statt embeddet. */
export type UpdateResult = "indexed" | "empty";

export interface LiveIndexerOptions {
  /** Columns of the index. Default {@link DEFAULT_INDEX_DIM}. */
  dim?: number;
  /** Clock for `built_at`; default `new Date()`. For tests. */
  now?: () => Date;
  /** The model that computed the vectors just returned, where it can differ from the indexer's `embeddingModel` (an endpoint that resolves per call).
   *  Asked after every successful embed of a full reindex. Once it names another model, that run writes neither a checkpoint nor the state after a
   *  cancel: either would put two vector spaces into one container, under one name. What is on disk stays. `undefined` or `""`: the indexer's own.
   *  The caller's `persist` after the run, with its `stampModel`, is its own decision as before. */
  modelOfLastEmbed?: () => string | undefined;
}

/** A stamp is a pair of finite numbers — the same test the container applies per entry. `Number.isFinite` does not coerce, so a string or
 *  `undefined` is no stamp either. */
function isStamp(st: unknown): st is FileStamp {
  return Array.isArray(st) && st.length === 2 && Number.isFinite(st[0]) && Number.isFinite(st[1]);
}

export class LiveIndexer {
  private noteVectors = new Map<string, Float32Array>();
  /**
   * `[mtime, size]` der Notiz zum Zeitpunkt ihres Embeddens, je Pfad. Traegt der Waechter gegen
   * veraltete Vektoren (`findStaleVectorPaths`). Wird **parallel** zu `noteVectors` gepflegt —
   * jede Mutation dort muss hier mitziehen, sonst zeigt ein Stempel auf einen fremden Vektor.
   *
   * Bewusst KEINE Pflicht: wer ohne Stempel updatet (Aufrufer ohne `TFile`, Tests, Altpfade),
   * bekommt einen ungestempelten Eintrag. Beim Schreiben traegt diese Zeile dann
   * `UNBEKANNTER_STEMPEL`, gilt also ausdruecklich als ungeprueft.
   *
   * ⚠️ Hier stand bis 2026-09-05, `persist` schreibe in diesem Fall fuer den GANZEN Container
   * keine Stempel — „ein teilweise gestempelter Container waere schlimmer als gar keiner, der
   * Waechter hielte die ungestempelten Zeilen fuer unauffaellig". Der Einwand war richtig, die
   * Folgerung falsch: sie machte den Waechter genau in den Vaults blind, fuer die er gebaut
   * wurde (gemessen: 18 Notizen in 30 s ⇒ Stempel, 7.002 Notizen in 10 h ⇒ keine, weil EINE
   * Notiz zwischen Lesen und Stempeln verschwand). Der Platzhalter loest denselben Einwand
   * besser: eine ungeprueft Zeile ist als solche markiert, statt zu fehlen.
   */
  private noteStamps = new Map<string, FileStamp>();
  private loadedManifest: IndexManifest | null = null;
  private ready = false;
  /** Rows taken over by `init` from an index of another model than this indexer's. Marked per vector, so that a rename
   *  carries the mark along and a note embedded anew by this indexer does not have it. */
  private readonly foreign = new WeakSet<Float32Array>();
  private hold: Hold | null = null;
  /**
   * Pfade, die WAEHREND eines laufenden `reindexAll` von einem Live-Handler beruehrt wurden
   * (update/remove/rename). `null`, solange kein Reindex laeuft.
   *
   * Warum ein Mitschrieb noetig ist: `reindexAll` arbeitet eine beim Start gesnapshottete
   * Pfadliste ab und ersetzt am Ende den ganzen Bestand. Ohne diese Liste faellt alles heraus,
   * was erst waehrend des Laufs entsteht oder sich aendert — der Index bildete dann den Vault
   * vom START ab. Entscheidung vom 2026-09-04: er bildet ihn vom ENDE ab.
   *
   * Gespeichert werden nur die PFADE, nicht die Vektoren: nachgeschlagen wird beim Anwenden in
   * `this.noteVectors`, und das ist zu jedem Zeitpunkt der aktuellste Stand. Ein Pfad, der dort
   * fehlt, war ein `remove` und wird entsprechend aus dem Ergebnis entfernt.
   *
   * ⓘ Bekannte Grenze, unveraendert gegenueber vorher: ZWEI gleichzeitig laufende `reindexAll`
   * teilen sich dieses Feld, und der zweite raeumt es im `finally` fuer beide ab. Das ist keine
   * neue Schwaeche — schon vorher gewann bei parallelen Laeufen schlicht der letzte mit seinem
   * eigenen `fresh`. Wer das schliessen will, serialisiert den Reindex (er laeuft heute nicht
   * unter `runIndexOp`), nicht dieses Feld.
   */
  private liveWaehrendReindex: Set<string> | null = null;

  /** One mark per run that is going (`reindexAll` or `healMissing`), set by `cancelReindex`. A run adds its own when it is
   *  called and takes it away when it ends, so no run starts with another's wish, clears it or ends it. */
  private readonly runs = new Set<RunMark>();

  /**
   * Asks every run that is going, `reindexAll` and `healMissing` alike, to stop: a full reindex at its next group boundary,
   * a heal at its next note boundary. Not an `AbortController`: what is aborted is the loop, not the embedding request; a
   * request under way finishes, so its vectors are not lost. The run's report says `cancelled` if notes were left over.
   *
   * A run counts as going from the call on, also while it still looks at the disk. With nothing going the wish is dropped:
   * a run that starts later is never reached by it. There is no way to stop one of two overlapping runs only.
   */
  cancelReindex(): void {
    for (const run of this.runs) run.cancel = true;
  }

  /** Columns of the index: what `toIndexVector` cuts a note vector to and what the container is written with. */
  readonly dim: number;
  private readonly modelOfLastEmbed: () => string | undefined;
  private readonly now: () => Date;
  /** Length of the first vector the model returned, before the cut to `dim` (header field `source_dim`). */
  private observedSourceDim: number | null = null;
  /** `source_dim` of the manifest this indexer was initialised from. */
  private loadedSourceDim: number | null = null;

  constructor(
    private adapter: IndexStorage,
    private indexDir: string,
    private embedder: Embedder,
    private embeddingModel: string,
    opts: LiveIndexerOptions = {},
  ) {
    this.dim = opts.dim ?? DEFAULT_INDEX_DIM;
    if (!Number.isInteger(this.dim) || this.dim <= 0) throw new Error(`LiveIndexer: dim muss eine positive ganze Zahl sein, war ${String(opts.dim)}`);
    this.now = opts.now ?? ((): Date => new Date());
    this.modelOfLastEmbed = opts.modelOfLastEmbed ?? ((): undefined => undefined);
  }

  /** Takes over a loaded index. Throws `PersistBlockedError("dim-mismatch")` if it has other columns than this indexer
   *  (an empty index has no vectors to damage and is taken as it is).
   *
   *  `stamps` is either parallel to `index.paths` (an array of the same length; any other length is ignored) or a map by path, such as
   *  {@link stampsSnapshot} hands over: a `VectorIndex` carries no stamps, so an indexer that is re-seeded from another one's `buildIndex()`
   *  would otherwise write `[0, 0]` for every row it did not touch itself. A map is taken for the rows this index holds, entries that are
   *  no stamp are skipped, and a row without an entry stays unstamped: nothing is stamped that was not. */
  init(index: VectorIndex, stamps?: readonly FileStamp[] | ReadonlyMap<string, FileStamp>): void {
    if (index.count > 0) {
      const decision = assertDimSafeToPersist(index.dim, this.dim, "live");
      if (!decision.allowed) throw new PersistBlockedError("dim-mismatch", decision.message ?? "Dimension passt nicht zum Index.");
    }
    this.loadedManifest = index.manifest;
    const sd = (index.manifest as { source_dim?: unknown }).source_dim;
    this.loadedSourceDim = typeof sd === "number" && Number.isFinite(sd) && sd > 0 ? sd : null;
    this.noteVectors.clear();
    this.noteStamps.clear();
    const otherModel = !embeddingModelMatchesIndex(this.embeddingModel, (index.manifest as { embedding_model?: string }).embedding_model);
    for (const path of index.paths) {
      const v = index.vectorFor(path);
      if (!v) continue;
      const row = v.slice();
      if (otherModel) this.foreign.add(row);
      this.noteVectors.set(path, row);
    }
    this.hold = null;
    // Ohne diese Uebernahme waere der Waechter nach jedem Neustart blind: der erste
    // Live-Persist schriebe den Container stempellos zurueck.
    if (Array.isArray(stamps)) {
      const list = stamps as readonly FileStamp[];
      if (list.length === index.paths.length) index.paths.forEach((p, i) => { const st = list[i]; if (st && this.noteVectors.has(p)) this.noteStamps.set(p, st); });
    } else if (stamps) {
      const byPath = stamps as ReadonlyMap<string, FileStamp>;
      for (const p of this.noteVectors.keys()) {
        const st = byPath.get(p);
        if (isStamp(st)) this.noteStamps.set(p, [st[0], st[1]]);
      }
    }
    this.ready = true;
  }

  /** The stamps this indexer holds, by path, as a copy: hand it to the next indexer's `init(index, stamps)` when the index is re-seeded
   *  (`new LiveIndexer(…).init(old.buildIndex(), old.stampsSnapshot())`). Only the rows that were stamped appear, a row without a
   *  stamp has no entry. */
  stampsSnapshot(): Map<string, FileStamp> {
    const out = new Map<string, FileStamp>();
    for (const [p, st] of this.noteStamps) out.set(p, [st[0], st[1]]);
    return out;
  }

  /** Remembers the length of the first vector the model returns, for `source_dim`. */
  private observe(vecs: readonly Float32Array[]): void {
    if (this.observedSourceDim === null) {
      const n = vecs[0]?.length;
      if (n) this.observedSourceDim = n;
    }
  }

  /** Vectors of one note (all its chunks) → the row for the index. */
  private rowFrom(vecs: Float32Array[]): Float32Array {
    this.observe(vecs);
    return toIndexVector(vecs, this.dim);
  }

  private async embedNote(content: string): Promise<Float32Array | null> {
    const chunks = chunkMarkdown(content);
    if (chunks.length === 0) return null;
    const vecs = await this.embedder.embed(chunks.map(c => c.text));
    return this.rowFrom(vecs);
  }

  async update(path: string, content: string, stamp?: FileStamp): Promise<UpdateResult> {
    const v = await this.embedNote(content);
    this.merkeLiveAenderung(path);
    if (v) {
      this.noteVectors.set(path, v);
      if (stamp) this.noteStamps.set(path, stamp); else this.noteStamps.delete(path);
      return "indexed";
    }
    this.noteVectors.delete(path);
    this.noteStamps.delete(path);
    this.hold?.open.delete(path); // an empty note has no row to lose
    return "empty";
  }

  remove(path: string): void {
    this.merkeLiveAenderung(path);
    this.hold?.open.delete(path);
    this.noteVectors.delete(path);
    this.noteStamps.delete(path);
  }

  rename(oldPath: string, newPath: string): void {
    // Derselbe Pfad: nichts umzuhaengen. Ohne diese Zeile setzte der Zweig unten den Eintrag und
    // loeschte ihn im naechsten Schritt wieder — die Notiz waere weg.
    if (oldPath === newPath) return;
    this.merkeLiveAenderung(oldPath);
    this.merkeLiveAenderung(newPath);
    const v = this.noteVectors.get(oldPath);
    if (v) { this.noteVectors.set(newPath, v); this.noteVectors.delete(oldPath); }
    const st = this.noteStamps.get(oldPath);
    if (st) { this.noteStamps.set(newPath, st); this.noteStamps.delete(oldPath); }
  }

  /** Stempel in Zeilenreihenfolge, LUECKENLOS — Zeilen ohne bekannten Stempel tragen
   *  `UNBEKANNTER_STEMPEL` und gelten beim Vergleich als ungeprueft. `undefined` nur, wenn
   *  ueberhaupt kein Stempel bekannt ist (Altbestand, s. u.). */
  private stampsFor(paths: string[], quelle?: Map<string, FileStamp>): FileStamp[] | undefined {
    const q = quelle ?? this.noteStamps;
    // Kein einziger Stempel bekannt = Altbestand (Index von vor dem Waechter). Dann bleibt das
    // Feld ganz weg, statt jede Zeile mit einem Platzhalter zu fuellen: das haelt „nie
    // gestempelt" und „einzelne Luecke" unterscheidbar und spart bei 7.000 Notizen ~42 KB
    // Header-JSON, die nichts aussagen. Fuer den Waechter ist beides gleichbedeutend (er
    // meldet nichts) — der Unterschied zaehlt fuer den Menschen, der den Container ansieht.
    if (q.size === 0) return undefined;
    const out: FileStamp[] = [];
    for (const p of paths) {
      const st = q.get(p);
      // Eine Luecke darf nicht die Stempel des ganzen Laufs kosten: das Feld ist ein Array
      // parallel zu `paths`, also braucht JEDE Zeile einen Wert — fehlt einer, traegt sie den
      // Platzhalter und gilt beim Vergleich als ungeprueft (Begruendung an UNBEKANNTER_STEMPEL).
      out.push(st ?? [...UNBEKANNTER_STEMPEL]);
    }
    return out;
  }

  /** No-op ausserhalb eines Reindex — der Normalfall kostet dann eine Nullpruefung. */
  private merkeLiveAenderung(path: string): void {
    this.liveWaehrendReindex?.add(path);
  }

  /**
   * Traegt die waehrend des Laufs live geaenderten Pfade in ein Reindex-Ergebnis nach.
   * Der Live-Stand gewinnt: er stammt aus einem `modify`-Event, das der Nutzer ausgeloest hat,
   * waehrend der Reindex-Wert aus einem Lesevorgang stammt, der vor diesem Event lag.
   *
   * ⓘ Der Grenzfall, in dem der Reindex-Lesevorgang der juengere ist (Debounce: Event um 10:03,
   * Zustellung um 10:06, Lesevorgang dazwischen um 10:05), ist bewusst nicht behandelt — beide
   * Werte stammen dann aus derselben Dateifassung, denn eine weitere Aenderung haette ein
   * weiteres Event erzeugt. Reihenfolge-Tracking waere Aufwand ohne Unterschied.
   */
  private wendeLiveAenderungenAn(
    ergebnis: Map<string, Float32Array>,
    stempel?: Map<string, FileStamp>,
  ): string[] {
    const leftOut: string[] = [];
    if (!this.liveWaehrendReindex) return leftOut;
    for (const path of this.liveWaehrendReindex) {
      const aktuell = this.noteVectors.get(path);
      if (aktuell && this.foreign.has(aktuell)) {
        // Only a `rename` puts a row of another model on a touched path (`update` embeds anew). It must not enter a result
        // of this model, and whatever the run had under this path belongs to another note by now.
        leftOut.push(path);
        ergebnis.delete(path);
        stempel?.delete(path);
      } else if (aktuell) {
        ergebnis.set(path, aktuell);
        // Vektor und Stempel wandern IMMER zusammen — ein Stempel ohne seinen Vektor (oder
        // umgekehrt) ist genau die Fehlzuordnung, gegen die der Waechter gebaut wird.
        const st = this.noteStamps.get(path);
        if (st) stempel?.set(path, st); else stempel?.delete(path);
      } else {
        ergebnis.delete(path); // remove() oder eine leer gewordene Notiz
        stempel?.delete(path);
      }
    }
    return leftOut;
  }

  get noteCount(): number { return this.noteVectors.size; }

  isReady(): boolean { return this.ready; }

  /** No-Index-Pfad: kein Index auf Platte → leerer Indexer darf gefahrlos aufbauen. */
  markFresh(): void { this.ready = true; }

  /** Setzt den Indexer in den Nicht-bereit-Zustand (Gefahrenzustand mid-session) → live-persist blockt. */
  markUnready(): void { this.ready = false; }

  async reindexAll(
    paths: string[],
    read: (p: string) => Promise<string>,
    onProgress?: (done: number, indexed: number, total: number) => void,
    stampFor?: (p: string) => FileStamp | undefined,
  ): Promise<ReindexReport> {
    let fresh = new Map<string, Float32Array>();
    let freshStamps = new Map<string, FileStamp>();
    const report: ReindexReport = { added: 0, skippedEmpty: [], failed: [], cancelled: false, kept: [], held: false, atRisk: [], rolledBack: false, modelSwitched: false };
    let switched = false; // an embed of this run came from another model: the run's rows and the earlier ones must not be written together
    const noteModel = (): void => {
      const used = this.modelOfLastEmbed();
      if (used && !embeddingModelMatchesIndex(this.embeddingModel, used)) { switched = true; report.modelSwitched = true; }
    };
    let hold: Hold | null = null;
    const mark: RunMark = { cancel: false };
    this.runs.add(mark); // before the first await: a cancel that arrives during the look at the disk is meant for this run
    // Etappen-Persist: darf NUR laufen, wenn das Modell auf der Platte zum aktuellen passt.
    // Sonst stuende zwischenzeitlich ein Container aus zwei Vektorraeumen auf der Platte — genau
    // der Schaden, den `assertModelSafeToPersist` sonst verhindert und der bei reason="reindex"
    // bewusst NICHT geprueft wird (ein Voll-Ersatz konnte bisher nicht mischen).
    // Same for rows of another model in memory: merged into a checkpoint they would mix the two vector spaces as well.
    const etappenErlaubt = await this.checkpointsAllowed() && !this.holdsForeignRows();
    let seitLetztem = 0;
    // Ab hier zeichnen die Live-Handler ihre Pfade mit (s. Feld-Docblock).
    this.liveWaehrendReindex = new Set();
    try {
      let erledigt = 0;
      let i = 0;
      while (i < paths.length) {
        // Abbruch NUR an der Gruppengrenze: mittendrin waeren die Vektoren einer bereits
        // laufenden Anfrage verloren, und der Zwischenstand muesste eine halb gefuellte Gruppe
        // verwerfen. Hier ist der Zustand konsistent — alles vor `i` ist entschieden.
        if (mark.cancel) { report.cancelled = true; break; }
        // (a) Gruppe fuellen: lesen + chunken, bis EMBED_BATCH Chunks beisammen sind. Eine
        //     einzelne Notiz darf die Grenze ueberschreiten — `embed` teilt intern weiter.
        const gruppe: { path: string; chunks: string[]; stamp: FileStamp | undefined }[] = [];
        let chunkZahl = 0;
        let ohneEmbedding = 0;  // in dieser Gruppe erledigt, aber nicht embeddet (leer/Lesefehler)
        while (i < paths.length && chunkZahl < EMBED_BATCH) {
          const p = paths[i];
          i++;
          if (p === undefined) continue;
          let text: string;
          try { text = await read(p); }
          catch { report.failed.push(p); ohneEmbedding++; onProgress?.(++erledigt, report.added, paths.length); continue; }
          // Stempel NACH dem Lesen holen: waere er vorher genommen worden und die Notiz
          // aendert sich dazwischen, stuende ein zu alter Stempel auf einem neuen Vektor —
          // die Aenderung waere damit fuer immer unsichtbar.
          const stamp = stampFor?.(p);
          const chunks = chunkMarkdown(text).map(c => c.text);
          if (chunks.length === 0) {
            report.skippedEmpty.push(p); ohneEmbedding++;
            onProgress?.(++erledigt, report.added, paths.length);
            continue;
          }
          gruppe.push({ path: p, chunks, stamp });
          chunkZahl += chunks.length;
        }

        // (b) EIN Aufruf fuer die ganze Gruppe.
        if (gruppe.length > 0) {
          let vektoren: Float32Array[] | null = null;
          try { vektoren = await this.embedder.embed(gruppe.flatMap(g => g.chunks)); }
          catch { vektoren = null; }
          // ⚠️ Die Laengenpruefung ist der Sicherheitsgurt, nicht Vorsicht: die Antwort wird
          // NACH CHUNK-ZAHL auf die Notizen aufgeteilt. Liefert ein Endpunkt weniger (oder
          // mehr) Vektoren als Chunks, verschiebt sich ab dort JEDE Zuordnung um denselben
          // Betrag — genau die treppenfoermige Fehlzuordnung, die 2026-08-30 ~79 % des
          // Arbeitsvaults betraf und die CRC32 nicht sehen kann. Im Zweifel lieber langsam
          // einzeln als schnell falsch.
          if (vektoren && vektoren.length === chunkZahl) {
            noteModel();
            let off = 0;
            for (const g of gruppe) {
              const v = this.rowFrom(vektoren.slice(off, off + g.chunks.length));
              off += g.chunks.length;
              fresh.set(g.path, v); report.added++;
              if (g.stamp) freshStamps.set(g.path, g.stamp);
              onProgress?.(++erledigt, report.added, paths.length);
            }
          } else {
            // Rueckfall Notiz fuer Notiz: eine kaputte Notiz darf die anderen der Gruppe
            // nicht mitreissen — vorher scheiterte immer nur genau die eine.
            for (const g of gruppe) {
              try {
                const einzeln = await this.embedder.embed(g.chunks);
                noteModel();
                fresh.set(g.path, this.rowFrom(einzeln)); report.added++;
                if (g.stamp) freshStamps.set(g.path, g.stamp);
              } catch { report.failed.push(g.path); }
              onProgress?.(++erledigt, report.added, paths.length);
            }
          }
        }

        seitLetztem += gruppe.length + ohneEmbedding;
        if (etappenErlaubt && !switched && seitLetztem >= CHECKPOINT_EVERY && i < paths.length) {
          seitLetztem = 0;
          await this.persistCheckpoint(fresh, freshStamps, paths, [...report.failed, ...paths.slice(i)]);
        }
      }
      if (report.cancelled && !etappenErlaubt) {
        // Das Modell auf der Platte passt nicht zum aktuellen (oder die Platte war nicht
        // lesbar): die Mischung waere ein Container aus zwei Vektorraeumen, und `reason="reindex"`
        // laesst jedes Modell durch. Also nichts schreiben und den bisherigen Bestand behalten —
        // die neu berechneten Zeilen gehen verloren, das ist der Preis; ein Zwischenstand haette
        // aus demselben Grund nie geschrieben.
        // The same holds where the memory carries rows of another model than this indexer's.
        report.rolledBack = true;
        fresh = this.noteVectors;
        freshStamps = this.noteStamps;
        // The caller's `persist` must not write those earlier holdings over the container either, so the run leaves a hold behind.
        hold = { open: new Set(this.notReplaced(report.failed, paths)), rolledBack: true };
        report.kept = report.failed.filter(p => fresh.has(p));
        report.held = (await this.judge(hold, fresh)).refusal !== null;
      } else {
        // Ein Abbruch darf NICHTS kosten: `fresh` traegt nur die bereits erreichten Notizen, und
        // `this.noteVectors = fresh` liesse den Index von Tausenden auf eine Handvoll schrumpfen.
        // Uebernommen wird deshalb dieselbe Mischung, die auch ein Zwischenstand schreibt —
        // neu berechnete Zeilen plus die noch nicht erreichten aus dem bisherigen Bestand.
        if (report.cancelled) [fresh, freshStamps] = this.mischeMitBestand(fresh, freshStamps, paths);
        // A failed note keeps its earlier row (and that row's stamp, so that it is still seen as stale).
        this.keepEarlierRows(report.failed, fresh, freshStamps);
        // Vault-Stand vom ENDE: was waehrend des Laufs hereinkam, gewinnt gegen den Snapshot. Bei einem Abbruch kommen die
        // Live-Aenderungen NACH der Mischung: sie laeuft nur ueber `paths`, eine waehrend des Laufs angelegte oder
        // umbenannte Notiz steht dort nicht und ginge sonst verloren (im Speicher wie auf der Platte).
        this.reportAsFailed(report, this.wendeLiveAenderungenAn(fresh, freshStamps));
        const open = this.notReplaced(report.failed, report.cancelled ? paths : []).filter(p => !fresh.has(p));
        if (open.length > 0) {
          hold = { open: new Set(open), rolledBack: false };
          const { lost, refusal } = await this.judge(hold, fresh);
          if (refusal === null) hold = null;
          else { report.held = true; report.atRisk = lost; }
        }
        if (report.cancelled && hold === null && !switched) {
          try {
            await this.persistVectors(fresh, "reindex", undefined, freshStamps);
          } catch (e) {
            console.warn("live-indexer: Stand nach Abbruch konnte nicht geschrieben werden", e);
          }
        }
        // The disk was read and written above: apply once more what the live handlers did meanwhile.
        this.reportAsFailed(report, this.wendeLiveAenderungenAn(fresh, freshStamps));
        // `?.`: an overlapping second reindex may have ended and dropped the shared record during the awaits above.
        if (hold) for (const p of hold.open) if (this.liveWaehrendReindex?.has(p) && !this.noteVectors.has(p)) hold.open.delete(p);
        report.kept = report.failed.filter(p => fresh.has(p) && !this.liveWaehrendReindex?.has(p));
      }
    } finally {
      this.liveWaehrendReindex = null;
      this.runs.delete(mark);
    }
    this.noteVectors = fresh;
    this.noteStamps = freshStamps;
    this.hold = hold;
    this.ready = true;
    return report;
  }

  /** Adds the paths to `report.failed` that are not in there yet: the run has no vector of its own for them. */
  private reportAsFailed(report: HealReport, paths: readonly string[]): void {
    if (paths.length === 0) return;
    const known = new Set(report.failed);
    for (const p of paths) if (!known.has(p)) report.failed.push(p);
  }

  private holdsForeignRows(): boolean {
    for (const v of this.noteVectors.values()) if (this.foreign.has(v)) return true;
    return false;
  }

  /** Puts the earlier row of every failed note into the result, where the run has none of its own and the earlier one is in
   *  this indexer's vector space. A note removed during the run has no earlier row any more and does not come back. */
  private keepEarlierRows(failed: readonly string[], into: Map<string, Float32Array>, stamps: Map<string, FileStamp>): void {
    for (const p of failed) {
      const v = this.noteVectors.get(p);
      if (into.has(p) || !v || this.foreign.has(v)) continue;
      into.set(p, v);
      const st = this.noteStamps.get(p);
      if (st) stamps.set(p, st);
    }
  }

  /** The notes whose row the run did not replace: the failed ones and `others`, without those that a live handler removed
   *  (or found empty) during the run. */
  private notReplaced(failed: readonly string[], others: readonly string[]): string[] {
    return [...failed, ...others].filter(p => !(this.liveWaehrendReindex?.has(p) && !this.noteVectors.has(p)));
  }

  /** Which of `open` have a row on disk that `result` does not carry. `null`: the container cannot be read. */
  private async lostRows(open: Iterable<string>, result: ReadonlyMap<string, unknown>): Promise<string[] | null> {
    const missing = [...open].filter(p => !result.has(p));
    if (missing.length === 0) return [];
    const disk = await this.readDiskState();
    if (disk === null) return null;
    const onDisk = new Set(disk.paths);
    return missing.filter(p => onDisk.has(p));
  }

  /** What writing `result` over the container would cost under `hold`: the rows it would drop (`null`: not known) and why
   *  that is refused (`null`: nothing speaks against it). */
  private async judge(hold: Hold, result: ReadonlyMap<string, Float32Array>): Promise<{ lost: string[] | null; refusal: PersistBlockedError | null }> {
    if (hold.rolledBack && [...result.values()].some(v => this.foreign.has(v))) {
      return { lost: [], refusal: new PersistBlockedError("model-mismatch", "Persist verweigert: Der Neuaufbau wurde abgebrochen, im Speicher stehen die Vektoren des vorigen Embedding-Modells — sie dürfen nicht unter dem neuen Modellnamen geschrieben werden.") };
    }
    const lost = await this.lostRows(hold.open, result);
    if (lost === null) {
      return { lost, refusal: new PersistBlockedError("unreadable", "Persist verweigert: Der Neuaufbau war unvollständig, und der Index auf Platte ist nicht lesbar — ob Zeilen verloren gingen, ist nicht zu prüfen.") };
    }
    if (lost.length === 0) return { lost, refusal: null };
    return { lost, refusal: new PersistBlockedError("incomplete", `Persist verweigert: Der Neuaufbau war unvollständig, ${lost.length} Notizen verlören ihre Zeile im Index auf Platte.`) };
  }

  /**
   * Schreibt einen Zwischenstand: die bereits neu berechneten Vektoren, ergaenzt um die noch
   * nicht erreichten aus dem bisherigen Bestand. Der Container ist damit zu jedem Zeitpunkt
   * VOLLSTAENDIG — er wird nur schrittweise frischer.
   *
   * Der In-Memory-Stand (`this.noteVectors`) bleibt absichtlich unberuehrt: die Zusage
   * "waehrend eines Laufs bleibt der bisherige Index abrufbar" (eigener Test) gilt weiter, und
   * die Suche liefert waehrenddessen stabil den alten Stand statt einer wandernden Mischung.
   * Bricht der Lauf ab, ueberlebt der Fortschritt trotzdem — er steht auf der Platte und wird
   * beim naechsten Laden uebernommen.
   *
   * Ein Fehlschlag hier bricht den Lauf NICHT ab: der Zwischenstand ist eine Zugabe, nicht die
   * Zusage. Er wird gemeldet, der Lauf geht weiter.
   *
   * ⚠️ Diese Methode tauschte bis 2026-09-04 `this.noteVectors` gegen `gemischt` aus und stellte
   * den alten Stand im `finally` wieder her. Weil `persist` dazwischen awaitet und `reindexAll`
   * NICHT unter `runIndexOp` laeuft, schrieb ein Live-Update in genau diesem Fenster in eine Map,
   * die unmittelbar darauf verworfen wurde (gemessen, Loch B). Der Swap ist deshalb ersatzlos
   * entfallen: `persistVectors` bekommt die zu schreibende Map als Argument, `this.noteVectors`
   * wird nie umgehaengt — das Fenster existiert nicht mehr, statt bewacht zu werden.
   */
  /**
   * Neu berechnete Zeilen plus die noch nicht erreichten aus dem bisherigen Bestand — der
   * vollstaendige Stand zu einem beliebigen Zeitpunkt eines Laufs. Wird von zwei Stellen
   * gebraucht: vom Zwischenstand alle CHECKPOINT_EVERY Notizen und vom Abbruch.
   *
   * Vektor und Stempel kommen IMMER aus derselben Quelle: eine bereits neu berechnete Zeile mit
   * dem Stempel ihres vorigen Embeddens zu schreiben waere exakt die Fehlzuordnung, gegen die
   * der Waechter gebaut ist — er hielte die Zeile dann fuer veraltet, obwohl sie frisch ist,
   * oder (schlimmer) fuer frisch, weil der alte Stempel zufaellig noch passt.
   */
  private mischeMitBestand(
    fresh: Map<string, Float32Array>,
    freshStamps: Map<string, FileStamp>,
    paths: string[],
  ): [Map<string, Float32Array>, Map<string, FileStamp>] {
    const gemischt = new Map<string, Float32Array>();
    const gemischteStempel = new Map<string, FileStamp>();
    for (const p of paths) {
      const frisch = fresh.get(p);
      const v = frisch ?? this.noteVectors.get(p);
      if (!v) continue;
      gemischt.set(p, v);
      const st = frisch ? freshStamps.get(p) : this.noteStamps.get(p);
      if (st) gemischteStempel.set(p, st);
    }
    return [gemischt, gemischteStempel];
  }

  private async persistCheckpoint(
    fresh: Map<string, Float32Array>,
    freshStamps: Map<string, FileStamp>,
    paths: string[],
    open: readonly string[],
  ): Promise<void> {
    const [gemischt, gemischteStempel] = this.mischeMitBestand(fresh, freshStamps, paths);
    // Auch der Zwischenstand ist vollstaendig nur MIT dem, was live hereinkam: sonst fehlten die
    // neuen Notizen bis zum Lauf-Ende auf der Platte — und beim Abbruch dauerhaft.
    //
    // Nebeneffekt, der hier festgehalten gehoert, weil er einen zweiten Race entschaerft: ein
    // `handleModify` kann parallel `persist("live")` fahren, also schreiben BEIDE auf dieselbe
    // Datei. Zerreissen kann das nichts (Obsidians `writeBinary` queued intern), aber die
    // Reihenfolge ist unbestimmt. Seit der Zwischenstand die Live-Aenderungen mittraegt, ist sie
    // auch egal: schreibt der Live-Persist zuletzt, gewinnt sein Stand; schreibt der Checkpoint
    // zuletzt, enthaelt er denselben. Vorher war „Checkpoint zuletzt" ein stiller Verlust.
    this.wendeLiveAenderungenAn(gemischt, gemischteStempel);
    try {
      // An indexer that does not hold every row of the container would shrink it here.
      const lost = await this.lostRows(this.notReplaced(open, []), gemischt);
      if (lost === null || lost.length > 0) {
        console.warn("live-indexer: Zwischenstand ausgelassen - Zeilen auf Platte gingen verloren");
        return;
      }
      this.wendeLiveAenderungenAn(gemischt, gemischteStempel); // again: the disk was read in between
      await this.persistVectors(gemischt, "reindex", undefined, gemischteStempel);
    } catch (e) {
      console.warn("live-indexer: Zwischenstand konnte nicht geschrieben werden - Lauf geht weiter", e);
    }
  }

  /** Etappen-Persists nur bei unveraendertem Embedding-Modell (Begruendung in reindexAll). */
  private async checkpointsAllowed(): Promise<boolean> {
    try {
      // Bewusst mit "heal" gefragt, nicht mit "reindex": fuer reindex antwortet der Guard
      // pauschal `allowed` (Voll-Ersatz darf jedes Modell stempeln) — genau die Auskunft, die
      // hier nicht taugt. "heal" stellt die Frage, um die es geht: passt das Modell auf der
      // Platte zum aktuellen? Ein leerer/fehlender Container gilt dabei als unbedenklich.
      return (await this.checkModelAgainstDisk("heal")).allowed;
    } catch {
      return false;
    }
  }

  /**
   * Additiver Delta-Reindex: embeddet nur die fehlenden Pfade und fügt sie zur bestehenden
   * Vektor-Map hinzu (KEIN Reset). Dient als „Index vervollständigen" und als Resume für
   * abgebrochene Voll-Reindexe. Gibt die Zahl neu indizierter Notizen zurück.
   *
   * `cancelReindex` ends it before the next note; the report then says `cancelled`, and what was added up to there stays.
   * It writes nothing itself: a caller that only persists a complete heal has to look at `cancelled` as well as `failed`.
   */
  async healMissing(
    missing: string[],
    read: (p: string) => Promise<string>,
    onProgress?: (done: number, indexed: number, total: number) => void,
    stampFor?: (p: string) => FileStamp | undefined,
  ): Promise<HealReport> {
    const report: HealReport = { added: 0, skippedEmpty: [], failed: [], cancelled: false };
    const mark: RunMark = { cancel: false };
    this.runs.add(mark);
    try {
      for (let i = 0; i < missing.length; i++) {
        if (mark.cancel) { report.cancelled = true; break; }
        const path = missing[i] ?? "";
        try {
          const v = await this.embedNote(await read(path));
          if (v) {
            this.noteVectors.set(path, v); report.added++;
            const st = stampFor?.(path);
            if (st) this.noteStamps.set(path, st);
          }
          else report.skippedEmpty.push(path);
        } catch { report.failed.push(path); }
        onProgress?.(i + 1, report.added, missing.length);
      }
    } finally {
      this.runs.delete(mark);
    }
    this.ready = true;
    return report;
  }

  buildIndex(): VectorIndex {
    const paths = [...this.noteVectors.keys()].sort();
    const n = paths.length;
    const dim = this.dim;
    const f = new Float32Array(n * dim);
    for (let r = 0; r < n; r++) {
      const v = this.noteVectors.get(paths[r] ?? "");
      for (let c = 0; c < dim; c++) f[r * dim + c] = v?.[c] ?? 0;
    }
    const manifest: IndexManifest = {
      schema_version: 1,
      embedding_model: this.embeddingModel,
      index_dim: dim,
      scale: INT8_SCALE,
      count: n,
      granularity: "note",
      quant: "int8",
    };
    return new VectorIndex(manifest, paths, f);
  }

  /**
   * @param stampModel Modell, das ins Container-Manifest geschrieben wird, wenn es NICHT das
   *   des Indexers ist. Genau ein Aufrufer braucht das: der `restore-only`-Zweig der
   *   Auto-Heal-Kaskade, dessen Vektoren vollständig aus einem Backup stammen. Der Stempel
   *   beschreibt die Herkunft der VEKTOREN; ihn auf den gerade konfigurierten Endpunkt zu
   *   setzen, entwaffnete den Modell-Guard beim nächsten Live-Persist.
   */
  async persist(reason: PersistReason = "live", stampModel?: string, opts: PersistOptions = {}): Promise<void> {
    const hold = this.hold;
    if (hold) {
      // Every reason: `reindex` and `heal` may shrink the container, and `live` tolerates the loss of one row.
      const { refusal } = await this.judge(hold, this.noteVectors);
      if (refusal && !(opts.acceptIncomplete && !hold.rolledBack)) throw refusal;
    }
    await this.persistVectors(this.noteVectors, reason, stampModel);
    if (hold && this.hold === hold) this.hold = null; // the container is what the memory holds now
  }

  /**
   * Schreibt eine BELIEBIGE Vektor-Map als Container. Der Umweg ueber ein Argument statt ueber
   * `this.noteVectors` existiert wegen `persistCheckpoint`: dort ist die zu schreibende Map eine
   * andere als der In-Memory-Stand, und sie dafuer kurzzeitig ins Feld zu haengen war der Grund
   * fuer Loch B (s. dort). Wer eine Map schreiben will, die nicht der aktuelle Stand ist, nimmt
   * diese Methode — er haengt nichts um.
   */
  private async persistVectors(
    vectors: Map<string, Float32Array>,
    reason: PersistReason,
    stampModel?: string,
    stamps?: Map<string, FileStamp>,
  ): Promise<void> {
    const nextCount = vectors.size;
    if (!this.ready && reason === "live") {
      throw new PersistBlockedError("not-ready", "Persist verweigert: Index ist nicht initialisiert (Load-Fehler) — der gute Index auf Platte bleibt erhalten.");
    }
    if (reason !== "reindex") {
      // Live-Wahrheit statt gecachtem Zustand prüfen: verhindert, dass ein veralteter
      // In-Memory-Stand (z. B. nach markFresh() während ein Sync-Download noch lief) einen
      // inzwischen echten, größeren Index auf Platte überschreibt.
      const disk = await this.readDiskState();
      // `disk === null` heißt: keine Disk-Wahrheit (korrupter Container/laufender Sync). Für
      // `live` ist das ein Abbruch; für `heal` bleibt es erlaubt, sonst könnte die
      // Auto-Heal-Kaskade einen defekten Container nie mehr überschreiben.
      if (disk === null) {
        if (reason === "live") {
          throw new PersistBlockedError("unreadable", "Persist verweigert: Der Index auf Platte ist gerade nicht lesbar (z. B. laufender Sync/Parallel-Schreibvorgang) — der gute Index bleibt unangetastet, ein erneuter Versuch folgt automatisch.");
        }
      } else {
        // Beide Guards bekommen `reason` und entscheiden SELBST, für wen sie gelten — hier wird
        // die Regel „reindex/heal sind explizit gewollt" nicht noch einmal formuliert. Der
        // Vergleich läuft gegen den Container, nie gegen `loadedManifest`/`buildIndex()` (die
        // können ein fremdes Modell tragen, sobald ein blockierter Persist den In-Memory-Stand
        // bereits umgeschrieben hat).
        const decision = assertSafeToPersist(disk.count, nextCount, reason);
        if (!decision.allowed) {
          throw new PersistBlockedError(decision.kind ?? "shrink", decision.message ?? "Persist verweigert.");
        }
        const modelDecision = assertModelSafeToPersist(disk.model, this.embeddingModel, reason);
        if (!modelDecision.allowed) {
          throw new PersistBlockedError(modelDecision.kind ?? "model-mismatch", modelDecision.message ?? "Persist verweigert.");
        }
        const dimDecision = assertDimSafeToPersist(disk.dim, this.dim, reason);
        if (!dimDecision.allowed) {
          throw new PersistBlockedError(dimDecision.kind ?? "dim-mismatch", dimDecision.message ?? "Persist verweigert.");
        }
      }
    }
    const paths = [...vectors.keys()].sort();
    const n = paths.length;
    const dim = this.dim;
    const i8 = new Int8Array(n * dim);
    for (let r = 0; r < n; r++) {
      const v = vectors.get(paths[r] ?? "");
      if (v) i8.set(quantizeInt8(v.length > dim ? v.subarray(0, dim) : v, INT8_SCALE), r * dim);
    }
    await this.adapter.mkdir(this.indexDir);
    const manifest = {
      schema_version: 1, // wird von encodeContainer auf CONTAINER_SCHEMA_VERSION gesetzt
      // Rein informativ, wird nirgends ausgewertet. Der Default war der Vault-Name des
      // Maintainers und landete so im Index jedes fremden Nutzers; der Indexer ist
      // obsidian-frei und kennt den echten Namen nicht — leer ist ehrlicher als fremd.
      vault: (this.loadedManifest as { vault?: string } | null)?.vault ?? "",
      embedding_model: stampModel ?? this.embeddingModel,
      source_dim: this.observedSourceDim ?? this.loadedSourceDim ?? dim,
      index_dim: dim,
      granularity: "note",
      aggregation: "mean",
      quant: "int8",
      scale: INT8_SCALE,
      count: n,
      source_commit: "",
      built_at: this.now().toISOString(),
    };
    // EIN Container statt drei Dateien — Sync kann keine Generationen mehr mischen (Spec 2026-07-29).
    await this.adapter.writeBinary(`${this.indexDir}/${CONTAINER_FILE}`,
      encodeContainer(manifest, paths, new Uint8Array(i8.buffer), this.stampsFor(paths, stamps)));
    this.ready = true;
  }

  /**
   * Vorabprüfung für **additive** Läufe, die erst embedden und dann persistieren
   * (`healVault` → `healMissing` → `persist("heal")`). Dieselbe Regel und dieselbe Disk-Wahrheit
   * wie in `persist()`, nur eben **vorher** gefragt: ein am Ende blockierter Heal ließe sonst die
   * fremden Vektoren in `noteVectors` zurück (nichts macht sie rückgängig), und ein späterer,
   * regulär erlaubter Persist schriebe sie in den Container. Nicht embedden ist billiger als
   * zurückrollen — deshalb fragt der Aufrufer, bevor er mutiert.
   *
   * Reine Frage, keine Mutation. `reindex` fragt gar nicht erst (Voll-Ersatz ist der Ausweg).
   *
   * **Strenger als `persist()` in genau einem Punkt:** kein lesbarer Container (`unreadable`)
   * verbietet hier den Lauf, während `persist("heal")` ihn durchlässt. Das ist Absicht: dort
   * ist der Fall der Auto-Heal-Kaskade vorbehalten, die auf einer CRC-bewiesenen Backup-Basis
   * arbeitet und ihre Modell-Frage an dieser Basis stellt (`main.ts` → `attemptAutoHeal`).
   * Ein nutzergetriggertes „Index vervollständigen" hat keine solche Basis — ohne Disk-Wahrheit
   * gibt es nichts, gegen das sich additives Einmischen prüfen ließe.
   */
  async checkModelAgainstDisk(reason: PersistReason): Promise<PersistDecision> {
    if (reason === "reindex") return { allowed: true };
    const disk = await this.readDiskState();
    if (disk === null) {
      return {
        allowed: false,
        kind: "unreadable",
        message: "Der Index auf Platte ist gerade nicht lesbar (z. B. laufender Sync oder beschädigter Container) — ohne diese Wahrheit ist ein additiver Lauf nicht abzusichern.",
      };
    }
    const modelDecision = assertModelSafeToPersist(disk.model, this.embeddingModel, reason);
    if (!modelDecision.allowed) return modelDecision;
    return assertDimSafeToPersist(disk.dim, this.dim, reason);
  }

  /** Liest Notiz-Count UND Embedding-Modell direkt aus der Platte (nicht aus dem In-Memory-
   *  Zustand) — EINE Lesung für beide Guards.
   *  `null` = "Zustand unbekannt, sicherheitshalber blocken" (Container da, aber nicht lesbar/
   *  dekodierbar — z. B. während ein fremder Prozess/Sync ihn gerade neu schreibt, oder CRC/Magic
   *  nicht passt). Kein Container vorhanden gilt hingegen als legitim frisch (`count 0`, Modell
   *  leer = „nichts zu schützen") — `loadIndexStore` migriert Legacy-Tripel, bevor im
   *  Plugin-Lebenszyklus der erste Live-Persist laufen kann.
   *
   *  **Ein Container ohne Zeile gilt wie „kein Container"** (`count 0`, Modell leer, Dimension unbekannt): `count === 0`
   *  UND kein Pfad UND null Matrix-Bytes. Ein Endpunkt, der nie einen Vektor geliefert hat, darf kein Modell und keine
   *  Dimension festhalten — es gibt auf Platte nichts, was ein anderer Vektorraum beschädigen könnte (Welle 34; vorher
   *  sperrte so ein Container den Wechsel mit `model-mismatch`/`dim-mismatch`). Beide Guards in `persistVectors` und
   *  `checkModelAgainstDisk` lesen das hier und brauchen keine eigene Regel. Mit mindestens einer Zeile bleiben Modell
   *  und Dimension gesperrt.
   *
   *  **Ein Manifest, das seinem Körper widerspricht, ist keine Wahrheit** und liefert `null`: `count 0` mit Pfaden oder
   *  Matrix-Bytes, oder `count > 0` ohne Pfade. `decodeContainer` prüft das nicht (nur Magic, CRC, Header, Schema,
   *  `paths` als Strings), also steht die Prüfung hier. */
  private async readDiskState(): Promise<{ count: number; model: string; dim: number | undefined; paths: readonly string[] } | null> {
    const containerPath = `${this.indexDir}/${CONTAINER_FILE}`;
    let exists: boolean;
    try { exists = await this.adapter.exists(containerPath); } catch { return null; }
    if (!exists) return { count: 0, model: "", dim: undefined, paths: [] };
    try {
      const { manifest, paths, matrix } = decodeContainer(await this.adapter.readBinary(containerPath));
      if (typeof manifest.count !== "number") return null;
      if (manifest.count === 0) {
        if (paths.length > 0 || matrix.byteLength > 0) return null;
        return { count: 0, model: "", dim: undefined, paths: [] };
      }
      if (paths.length === 0) return null;
      const model = (manifest as { embedding_model?: unknown }).embedding_model;
      const dim = (manifest as { index_dim?: unknown }).index_dim;
      return { count: manifest.count, model: typeof model === "string" ? model : "", dim: typeof dim === "number" ? dim : undefined, paths };
    } catch { return null; }
  }
}
