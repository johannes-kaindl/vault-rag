// vendored from obsidian-kit@0.160.0, src/apps/vault-retrieval/core/pending_queue.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { readTextOrPrev, replaceTextSafely, type ReplaceFileAdapter } from "../../../kit-obsidian/replace-file-safely";

export class PendingQueue {
  private pending = new Set<string>();

  constructor(private adapter: ReplaceFileAdapter, private dir: string) {}

  async load(): Promise<void> {
    try {
      // Lesen mit `readTextOrPrev`: ein Abbruch mitten im Ersetzen lässt nur `.prev` stehen, und die Liste gälte sonst als leer.
      const raw = await readTextOrPrev(this.adapter, `${this.dir}/pending.json`);
      if (raw === null) { this.pending = new Set(); return; }
      const arr = JSON.parse(raw) as string[];
      this.pending = new Set(arr);
    } catch { this.pending = new Set(); }
  }

  async add(path: string): Promise<void> {
    this.pending.add(path);
    await this.save();
  }

  /** Mehrere Pfade in EINEM Write. `pending.json` liegt im gesyncten Index-Ordner —
   *  ein `add()` je Pfad wäre dort ein Sync-Ereignis je Pfad. */
  async addMany(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    for (const p of paths) this.pending.add(p);
    await this.save();
  }

  has(path: string): boolean { return this.pending.has(path); }

  /** Schreibt den AKTUELLEN Stand nach `pending.json` — anders als `clear()` bleiben Pfade, die seit `drain()` neu hineinkamen.
   *  `drain()` leert nur den Speicher; wer einen Drain erfolgreich beendet hat, ruft das einmal auf (die Datei liegt im
   *  gesyncten Index-Ordner: kein Schreiben je Pfad). */
  async flush(): Promise<void> { await this.save(); }

  drain(): string[] {
    const paths = [...this.pending];
    this.pending.clear();
    return paths;
  }

  async clear(): Promise<void> {
    this.pending.clear();
    await this.write("[]");
  }

  get size(): number { return this.pending.size; }

  private async save(): Promise<void> {
    await this.write(JSON.stringify([...this.pending]));
  }

  /** Den Index-Ordner legt sonst erst der erste Indexlauf an; bis dahin scheiterte jedes Vormerken. Ein Schreibfehler wird gemeldet, nicht geworfen:
   *  die Pfade stehen weiter im Speicher, und die Aufrufer sind Datei-Ereignisse, bei denen niemand eine Ausnahme fängt. */
  private async write(data: string): Promise<void> {
    try {
      // Abbruchsicher ersetzen (Kit B9, legt den Ordner an): `adapter.write` kürzt die Datei vor dem Schreiben auf 0 Bytes.
      const r = await replaceTextSafely(this.adapter, `${this.dir}/pending.json`, data);
      if (!r.ok) console.warn("vault-rag: pending.json nicht geschrieben", r.message);
    } catch (e) { console.warn("vault-rag: pending.json nicht geschrieben", e); }
  }
}
