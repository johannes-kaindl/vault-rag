// vendored from obsidian-kit@0.172.0, src/apps/vault-retrieval/core/dead_rows.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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
 *
 * Kommt eine Zeile auch nach dem zweiten Fegen zurück, gibt es die Notiz auf einem anderen Gerät wohl wirklich (ein Ordner, den dieses Gerät nicht abgleicht). Dann wächst der Abstand: einen Tag,
 * zwei, vier. Sonst schrieben beide Geräte jede Stunde den ganzen Index neu, und dieses meldete es jedes Mal (gemessen 2026-12-25: 46 Schreibvorgänge in 23 Stunden).
 */
import { isRecord } from "../../../kit/is-record";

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

/** `first`: seit wann die Datei fehlt; `sweeps`, `last`: wie oft und wann zuletzt die Zeile gefegt wurde. */
interface Gone { first: number; sweeps: number; last: number }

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
    const after: Record<string, Gone> = {};
    const current = new Set(missing);
    for (const [p, g] of Object.entries(before)) if (!current.has(p) && t - g.first < DEAD_ROW_MEMORY_MS && !exists(p)) after[p] = g;
    const due: string[] = [];
    for (const p of missing) {
      const g = before[p] ?? { first: t, sweeps: 0, last: 0 };
      after[p] = g;
      if (t - g.first >= this.graceMs && (g.sweeps < 2 || t - g.last >= this.graceMs * 2 ** (g.sweeps - 2))) due.push(p);
    }
    this.save(after);
    return { due, waiting: missing.length - due.length };
  }

  /** Fehlt die Datei zu einer Zeile hier schon länger als die Frist? */
  overdue(): (path: string) => boolean {
    const map = this.load(), t = this.now();
    return (p) => t - (map[p]?.first ?? t) >= this.graceMs;
  }

  /** Diese Zeilen sind gefegt und der Index ist geschrieben. */
  swept(paths: readonly string[]): void {
    const map = this.load(), t = this.now();
    for (const p of paths) { const g = map[p]; if (g) map[p] = { first: g.first, sweeps: g.sweeps + 1, last: t }; }
    this.save(map);
  }

  private load(): Record<string, Gone> {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return {};
      const out: Record<string, Gone> = {};
      for (const [p, v] of Object.entries(parsed)) {
        const [first, sweeps = 0, last = 0] = (Array.isArray(v) ? v : [v]) as unknown[];
        if ([first, sweeps, last].every((x) => Number.isFinite(x))) out[p] = { first, sweeps, last } as Gone;
      }
      return out;
    } catch { return {}; }
  }

  /** Eine nie gefegte Zeile steht als bloße Zahl da, wie vor Welle 50. */
  private save(map: Record<string, Gone>): void {
    try { this.storage.setItem(this.key, JSON.stringify(Object.fromEntries(Object.entries(map).map(([p, g]) => [p, g.sweeps === 0 ? g.first : [g.first, g.sweeps, g.last]])))); }
    catch (e) { console.warn("vault-rag: Merkliste der toten Zeilen nicht gespeichert", e); }
  }
}
