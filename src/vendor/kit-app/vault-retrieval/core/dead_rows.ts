// vendored from obsidian-kit@0.131.0, src/apps/vault-retrieval/core/dead_rows.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Tote Zeilen im Index: Zeilen, deren Notiz nicht mehr im Vault liegt (verschoben, umbenannt oder gelöscht, während kein Ereignis ankam: Obsidian war zu, der Embedder
 * nicht erreichbar, ein Programm hat die Datei außerhalb von Obsidian bewegt). Gemessen 2026-11-12 im Pallas-Index (Kopie): 3.113 von 14.990 Zeilen (20,8 %).
 *
 * Der Index-Ordner ist gesynct, die Notizen sind es auch, aber nicht im selben Takt: kommt `index.bin` von einem anderen Gerät vor den Notizen, fehlt dort für Stunden die Datei zu einer
 * LEBENDEN Zeile. Eine Zeile gilt deshalb erst als tot, wenn ihre Datei auf DIESEM Gerät bei zwei Beobachtungen im Abstand von mindestens `graceMs` gefehlt hat, durchgehend (kommt
 * die Datei dazwischen zurück, beginnt die Frist von vorn). Die Beobachtungen liegen im Speicher des Geräts (nicht gesynct), nicht im Index.
 *
 * Das Gedächtnis überlebt die Fegung: Schreibt ein anderes Gerät seinen alten Index zurück (`index.bin` ist gesynct, der letzte Schreiber gewinnt), sind die schon gefegten Zeilen wieder da.
 * Begänne die Frist dann von vorn, kämen sie bei jedem Rückfall für einen weiteren Tag zurück (gemessen 2026-12-02: in einem Vault pendelte der Index zwischen 31 und 1.260 Zeilen ohne
 * Datei, die Merkliste war jedes Mal frisch). Solange die Datei weiter fehlt, bleibt der erste Zeitpunkt darum auch für Zeilen, die gerade nicht im Index stehen, bis `DEAD_ROW_MEMORY_MS`.
 */

/** Frist, die eine Datei durchgehend fehlen muss, bevor ihre Zeile entfernt wird: ein Tag deckt einen Sync-Rückstand über Nacht. */
export const DEAD_ROW_GRACE_MS = 24 * 60 * 60 * 1000;

/** So lange nach dem ersten Fehlen bleibt eine Zeile gemerkt, die gerade nicht im Index steht (begrenzt die Merkliste; danach beginnt für einen Rückkehrer die Frist neu). */
export const DEAD_ROW_MEMORY_MS = 30 * DEAD_ROW_GRACE_MS;

/** Was der Speicher des Geräts können muss (`window.localStorage` passt). */
export interface DeadRowStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface DeadRowObservation {
  /** Zeilen, deren Datei seit mindestens der Frist durchgehend fehlt: sie dürfen entfernt werden. */
  due: string[];
  /** Zeilen ohne Datei, deren Frist noch läuft. */
  waiting: number;
}

export class DeadRowGrace {
  constructor(
    private readonly storage: DeadRowStorage,
    private readonly key: string,
    private readonly graceMs: number = DEAD_ROW_GRACE_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Eine Beobachtung: `missing` sind die Zeilen des Index, deren Datei jetzt fehlt, `exists` sagt, ob eine Datei inzwischen wieder da ist. Wer fehlt, behält seinen ersten Zeitpunkt; wer wieder
   *  da ist, fällt aus der Merkliste. Eine gemerkte Zeile, die gerade nicht im Index steht (gefegt, oder ein fremder Stand ohne sie), bleibt, solange ihre Datei fehlt. */
  observe(missing: readonly string[], exists: (path: string) => boolean): DeadRowObservation {
    const before = this.load();
    const t = this.now();
    const after: Record<string, number> = {};
    const current = new Set(missing);
    for (const [p, first] of Object.entries(before)) if (!current.has(p) && t - first < DEAD_ROW_MEMORY_MS && !exists(p)) after[p] = first;
    const due: string[] = [];
    for (const p of missing) {
      const first = before[p] ?? t;
      after[p] = first;
      if (t - first >= this.graceMs) due.push(p);
    }
    this.save(after);
    return { due, waiting: missing.length - due.length };
  }

  private load(): Record<string, number> {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
      const out: Record<string, number> = {};
      for (const [p, v] of Object.entries(parsed)) if (typeof v === "number" && Number.isFinite(v)) out[p] = v;
      return out;
    } catch { return {}; }
  }

  private save(map: Record<string, number>): void {
    try { this.storage.setItem(this.key, JSON.stringify(map)); }
    catch (e) { console.warn("vault-rag: Merkliste der toten Zeilen nicht gespeichert", e); }
  }
}
