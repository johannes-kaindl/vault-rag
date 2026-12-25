// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/core/pending_queue.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { readTextOrPrev, replaceTextSafely, type ReplaceFileAdapter } from "../../../kit-obsidian/replace-file-safely";

export class PendingQueue {
  private pending = new Set<string>();
  /** Von `drain()` herausgegeben und noch nicht per `settle()` erledigt: sie stehen weiter in `pending.json`, ein Abbruch mitten im Drain verliert keinen Pfad. */
  private inflight = new Set<string>();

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

  has(path: string): boolean { return this.pending.has(path) || this.inflight.has(path); }

  /** Die Pfade sind erledigt (Index geschrieben oder nichts zu tun): aus `pending.json` streichen. Was seit `drain()` neu vorgemerkt wurde, bleibt.
   *  Gebündelt aufrufen: die Datei liegt im gesyncten Index-Ordner, kein Schreiben je Pfad. */
  async settle(paths: readonly string[]): Promise<void> {
    for (const p of paths) this.inflight.delete(p);
    await this.save();
  }

  /** Alles Vorgemerkte samt dem, was ein laufender Drain gerade hält (Wechsel des Index-Ordners). */
  all(): string[] { return [...new Set([...this.inflight, ...this.pending])]; }

  /** Wartet etwas, das jetzt dran ist? Ohne das, was ein laufender Drain hält. */
  anyDue(due: (path: string) => boolean): boolean { return [...this.pending].some(due); }

  /** Gibt heraus, was jetzt dran ist; der Rest wartet weiter. */
  drain(due: (path: string) => boolean = () => true): string[] {
    const paths = [...this.pending].filter(due);
    for (const p of paths) { this.inflight.add(p); this.pending.delete(p); }
    return paths;
  }

  async clear(): Promise<void> {
    this.pending.clear();
    this.inflight.clear();
    await this.write("[]");
  }

  get size(): number { return this.pending.size; }

  private async save(): Promise<void> {
    await this.write(JSON.stringify([...new Set([...this.inflight, ...this.pending])]));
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
