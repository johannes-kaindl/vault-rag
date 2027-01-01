// vendored from obsidian-kit@0.178.0, src/apps/vault-retrieval/core/index_reload.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Entscheidet, ob `maybeReload` den Index von der Platte neu lädt (obsidian-frei, in Node getestet).
 *
 * Warum es das gibt (Welle 27, V2): `maybeReload` lädt neu, sobald `index.bin` eine andere mtime trägt als die zuletzt
 * gesehene. Das Plugin schreibt die Datei aber selbst — jeder `persist` (Live-Update, Drain, Heilung, Voll-Reindex) und
 * die Zwischenstände von `LiveIndexer.reindexAll` (`persistCheckpoint`, alle 250 Notizen) ändern die mtime. Ohne
 * Nachziehen hielt der Wächter jedes eigene Schreiben nach höchstens 30 s für eine fremde Änderung und rief `loadIndex`
 * auf, samt den Meldungen über veraltete und unbrauchbare Zeilen und dem Fenster „Index vervollständigen“.
 *
 * Drei Regeln: (1) Jedes eigene Schreiben zieht die mtime nach, und nur das (`trackOwnWrites`). (2) Eine fremde Datei gilt
 * erst als gesehen, wenn sie geladen ist (`loadForeign`), und solange sie wartet, schreibt keine laufende Änderung darüber
 * (`persistLive`). (3) Während eines Voll-Reindex (`busy`) gilt
 * beides nicht: Sein Ergebnis gewinnt.
 */
import type { VaultAdapter } from "./index";
import { PersistBlockedError } from "../../../kit/index-guard";
import type { LiveIndexer } from "../../../kit/live-indexer";

export interface ReloadWatchDeps {
  /** mtime der Container-Datei auf der Platte; `null`, wenn es sie nicht gibt oder sie sich nicht erfragen lässt. */
  mtime(): Promise<number | null>;
  /** `true`, solange ein Voll-Reindex läuft. */
  busy(): boolean;
}

export class IndexReloadWatch {
  private seen = 0;

  constructor(private readonly deps: ReloadWatchDeps) {}

  /** mtime der Datei auf der Platte, jetzt. */
  mtime(): Promise<number | null> { return this.deps.mtime(); }

  /** Die zuletzt gesehene mtime (Rückfall für den Zeitstempel eines Snapshots). */
  get lastSeen(): number { return this.seen; }

  /** Merkt den Stand, den ein Ladevorgang gelesen hat: die mtime von VOR dem Lesen. Eine spätere gehörte womöglich schon zur nächsten Datei. */
  note(mtime: number): void { this.seen = mtime; }

  /** Zieht die mtime der Platte als „gesehen“ nach, nach einem eigenen Schreiben. */
  async adoptOwnWrite(): Promise<void> {
    const m = await this.deps.mtime();
    if (m !== null) this.seen = m;
  }

  /** Liegt gerade eine Datei auf der Platte, die weder geladen noch selbst geschrieben ist? Fragt nur, auch mitten in einem eigenen Lauf. */
  async foreignWaiting(): Promise<boolean> {
    const m = await this.deps.mtime();
    return m !== null && m !== this.seen;
  }

  /** Muss eine laufende Änderung mit dem Schreiben warten, bis die fremde Datei geladen ist? */
  async mergeFirst(): Promise<boolean> {
    return !this.deps.busy() && await this.foreignWaiting();
  }

  /** Ruft `load`, wenn eine fremde Datei wartet, und merkt sie erst danach als gesehen. Auch wenn `load` wirft: Dieselbe unbrauchbare Datei würde sonst alle 30 Sekunden wieder geladen. */
  async loadForeign(load: () => Promise<void>): Promise<boolean> {
    if (this.deps.busy()) return false;
    const before = this.seen, m = await this.deps.mtime();
    if (m === null || m === before) return false;
    try { await load(); } finally { if (this.seen === before) this.seen = m; }
    return true;
  }
}

/** Die Sperre aus `persistLive`. Eigene Klasse: Fragt der Aufrufer nach dem Grund, kann die Datei schon geladen sein, und die Sperre sähe wie ein Schaden aus. */
export class UnreadIndexError extends PersistBlockedError {
  constructor() { super("shrink", "Persist verweigert: Ein anderes Gerät hat den Index auf Platte ersetzt, und er ist noch nicht geladen."); }
}

/** `li.persist("live")`, aber nie über eine Datei, die ein anderes Gerät geschickt hat und die hier noch niemand gelesen hat. Ein Indexer, der nicht bereit ist, lehnt selbst ab, mit dem eigentlichen Grund. */
export async function persistLive(li: LiveIndexer, watch: IndexReloadWatch): Promise<void> {
  if (li.isReady() && await watch.mergeFirst()) throw new UnreadIndexError();
  await li.persist("live");
}

/** Notizen, deren Ereignis (gespeichert, umbenannt) gerade im Index nachgezogen wird. Lädt es dafür erst einen fremden Index, sieht der Vergleich mit dem Vault sie weder als Befund noch als gelöscht. */
export class PathsInWork {
  private readonly counts = new Map<string, number>();   // dieselbe Notiz kann in zwei Ereignissen stecken

  has(path: string): boolean { return this.counts.has(path); }

  async during<T>(paths: readonly string[], run: () => Promise<T>): Promise<T> {
    for (const p of paths) this.counts.set(p, (this.counts.get(p) ?? 0) + 1);
    try { return await run(); } finally {
      for (const p of paths) { const left = (this.counts.get(p) ?? 1) - 1; if (left > 0) this.counts.set(p, left); else this.counts.delete(p); }
    }
  }
}

/** Derselbe Adapter für den Indexer, der nach jedem Schreiben von `index.bin` Bescheid gibt, mit dem Pfad. Kein `Object.create`: Obsidians Adapter hält seine Warteschlange an `this`. */
export function trackOwnWrites(adapter: VaultAdapter, written: (path: string) => Promise<void>): VaultAdapter {
  return {
    exists: (p) => adapter.exists(p),
    read: (p) => adapter.read(p),
    readBinary: (p) => adapter.readBinary(p),
    write: (p, data) => adapter.write(p, data),
    writeBinary: async (p, data) => { await adapter.writeBinary(p, data); await written(p); },
    mkdir: (p) => adapter.mkdir(p),
    remove: (p) => adapter.remove(p),
  };
}
