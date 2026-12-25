// vendored from obsidian-kit@0.171.1, src/apps/vault-retrieval/core/index_reload.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Entscheidet, ob `maybeReload` den Index von der Platte neu lädt (obsidian-frei, in Node getestet).
 *
 * Warum es das gibt (Welle 27, V2): `maybeReload` lädt neu, sobald `index.bin` eine andere mtime trägt als die zuletzt
 * gesehene. Das Plugin schreibt die Datei aber selbst — jeder `persist` (Live-Update, Drain, Heilung, Voll-Reindex) und
 * die Zwischenstände von `LiveIndexer.reindexAll` (`persistCheckpoint`, alle 250 Notizen) ändern die mtime. Ohne
 * Nachziehen hielt der Wächter jedes eigene Schreiben nach höchstens 30 s für eine fremde Änderung und rief `loadIndex`
 * auf, samt den Meldungen über veraltete und unbrauchbare Zeilen und dem Fenster „Index vervollständigen“.
 *
 * Zwei Regeln: (1) Jedes eigene Schreiben zieht die mtime nach, und nur das (`trackOwnWrites`). (2) Solange ein eigener
 * Lauf schreiben kann (`busy`), lädt der Wächter nicht neu. Kommt währenddessen eine fremde Datei an und der Lauf schreibt
 * nicht (gesperrt, abgebrochen), bleibt sie „neu“ und wird danach geladen (`foreignWaiting`). Bis Welle 50 zog schon das
 * Ende eines Laufs die mtime nach: Das Gerät hielt den fremden Index dann für den eigenen und stand auf „beschädigt“.
 */
import type { VaultAdapter } from "./index";

export interface ReloadWatchDeps {
  /** mtime der Container-Datei auf der Platte; `null`, wenn es sie nicht gibt. */
  mtime(): Promise<number | null>;
  /** `true`, solange ein eigener Lauf (Live-Update, Drain, Heilung, Voll-Reindex) `index.bin` schreiben kann. */
  busy(): boolean;
}

export class IndexReloadWatch {
  private seen = 0;

  constructor(private readonly deps: ReloadWatchDeps) {}

  /** Die zuletzt gesehene mtime (Rückfall für den Zeitstempel eines Snapshots). */
  get lastSeen(): number { return this.seen; }

  /** Merkt den Stand, den ein Ladevorgang gesehen hat. */
  note(mtime: number): void { this.seen = mtime; }

  /** Zieht die mtime der Platte als „gesehen“ nach — nach einem eigenen Schreiben oder dem Ende eines eigenen Laufs. */
  async adoptOwnWrite(): Promise<void> {
    const m = await this.deps.mtime();
    if (m !== null) this.seen = m;
  }

  /** Liegt gerade eine Datei auf der Platte, die weder geladen noch selbst geschrieben ist? Fragt nur, auch mitten in einem eigenen Lauf. */
  async foreignWaiting(): Promise<boolean> {
    const m = await this.deps.mtime();
    return m !== null && m !== this.seen;
  }

  /** `true`, wenn jemand anderes die Datei geändert hat und neu geladen werden soll; merkt den Stand dann als gesehen. */
  async foreignChange(): Promise<boolean> {
    if (this.deps.busy()) return false;
    const m = await this.deps.mtime();
    if (m === null || m === this.seen) return false;
    this.seen = m;
    return true;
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
