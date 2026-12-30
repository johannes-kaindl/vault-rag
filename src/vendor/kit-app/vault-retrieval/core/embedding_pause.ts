// vendored from obsidian-kit@0.172.0, src/apps/vault-retrieval/core/embedding_pause.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Pause-Schalter für Embeddings (Spec 2026-09-17/18, Entscheidungen E2–E7): gilt pro Rechner (localStorage, alle Vaults),
 *  überlebt Neustarts und hält JEDEN Embedding-Aufruf an. Obsidian-frei; der Speicher wird injiziert, damit der Kern in Node
 *  testbar bleibt. Pause ist eine Entscheidung, kein Fehler: Aufrufer zeigen `paused`, nie `offline`.
 *
 *  Ein zweiter Grund (`held`) hält dieselben Stellen an, ohne im Speicher zu stehen: ausgeschlossene Pfade, die noch niemand bestätigt hat. `setPaused(false)` hebt ihn nicht auf. */

import type { Embedder } from "../../../kit/embeddings-client";
import { createSignal } from "../../../kit/typed-emitter";
import { errorMessage } from "../../../kit/error-message";

export const EMBEDDING_PAUSE_KEY = "vault-retrieval:embedding-paused";

export type PauseStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Schreiben in den gesperrten Speicher. Lesen wirft nie (gilt als nicht pausiert), Schreiben meldet sich typisiert. */
export class EmbeddingPauseStorageError extends Error {
  constructor(cause: unknown) {
    super(errorMessage(cause));
    this.name = "EmbeddingPauseStorageError";
  }
}

/** Ein Embedding-Aufruf ist an der Pause gescheitert, bevor eine Anfrage hinausging. */
export class EmbeddingPausedError extends Error {
  constructor() { super("Embedding is paused"); this.name = "EmbeddingPausedError"; }
}

/** Der Plan eines Schaltens: der Zielstand und ob er vom jetzigen abweicht. */
export interface PausePlan { paused: boolean; changes: boolean }

export class EmbeddingPause {
  private readonly changed = createSignal<boolean>({ onListenerError: (e) => { console.error("[vault-rag] embedding pause listener", e); } });
  private last: boolean;

  constructor(private readonly storage: PauseStorage | null, private readonly held: () => boolean = () => false) { this.last = this.isPaused(); }

  private read(): boolean {
    try { return this.storage?.getItem(EMBEDDING_PAUSE_KEY) === "1"; } catch { return false; }
  }

  isPaused(): boolean { return this.held() || this.read(); }

  /** Ruht es, bis die Person etwas bestätigt? Dann hebt das Fortsetzen allein die Pause nicht auf. */
  isHeld(): boolean { return this.held(); }

  /** Was `setPaused(value)` ändern würde, ohne zu schreiben. Der Probelauf am CLI gibt den Plan aus, der echte Lauf führt genau ihn aus. */
  plan(value: boolean): PausePlan {
    return { paused: value, changes: this.isPaused() !== value };
  }

  /** Setzt oder löscht die Pause und meldet Änderungen an die Abonnenten. */
  setPaused(value: boolean): void {
    if (!this.storage) throw new EmbeddingPauseStorageError("no storage");
    try {
      if (value) this.storage.setItem(EMBEDDING_PAUSE_KEY, "1"); else this.storage.removeItem(EMBEDDING_PAUSE_KEY);
    } catch (e) { throw new EmbeddingPauseStorageError(e); }
    this.refresh();
  }

  /** Fragt Speicher und `held` neu (z. B. nach einem `storage`-Event eines anderen Fensters) und meldet eine Änderung. */
  refresh(): void {
    const now = this.isPaused();
    if (now === this.last) return;
    this.last = now;
    this.changed.emit(now);
  }

  subscribe(fn: (paused: boolean) => void): () => void {
    return this.changed.on(fn);
  }

  /** Löst sich auf, sobald nicht (mehr) pausiert ist — sofort, wenn es nicht pausiert ist. */
  whenResumed(signal?: AbortSignal): Promise<void> {
    if (!this.isPaused() || signal?.aborted) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = (): void => { off(); signal?.removeEventListener("abort", done); resolve(); };
      const off = this.subscribe((paused) => { if (!paused) done(); });
      signal?.addEventListener("abort", done, { once: true });
    });
  }

  /** Die Garantie am Engpass (Spec 2026-09-17 §3.2 a): bei Pause geht KEINE Anfrage hinaus. `wait` hält den Aufruf an, bis es
   *  weitergeht (Indexer: ein Reindex steht an der Gruppengrenze, das Ergebnis ist danach Zeile für Zeile dasselbe wie ohne Pause);
   *  `throw` scheitert sofort mit `EmbeddingPausedError` (Abfragen, die eine Antwort brauchen). `beforeCall` läuft erst, wenn der
   *  Aufruf wirklich hinausgeht (Zähler). Methode statt freier Funktion: das Gate gehört zum Pause-Zustand, kein anderes Plugin hat einen. */
  gate(inner: () => Embedder, whenPaused: "wait" | "throw", beforeCall?: (texts: number) => void, abortSignal?: () => AbortSignal | undefined): Embedder {
    return {
      embed: async (texts, opts) => {
        if (this.isPaused()) {
          if (whenPaused === "throw") throw new EmbeddingPausedError();
          const signal = abortSignal?.();
          await this.whenResumed(signal);
          // Abgebrochen statt fortgesetzt: die Pause gilt weiter, also geht auch jetzt keine Anfrage hinaus.
          if (signal?.aborted) throw new EmbeddingPausedError();
        }
        beforeCall?.(texts.length);
        return inner().embed(texts, opts);
      },
    };
  }
}
