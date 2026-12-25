// vendored from obsidian-kit@0.171.1, src/apps/vault-retrieval/core/pending_queue.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { readTextOrPrev, replaceTextSafely, type ReplaceFileAdapter } from "../../../kit-obsidian/replace-file-safely";

/** Die Liste von vor Welle 50: im abgeglichenen Index-Ordner, für alle Geräte dieselbe. `imported` gehört in den Gerätespeicher. */
export interface SharedQueue {
  file: string;
  imported: { get(): boolean; set(done: boolean): unknown };
}

/**
 * Notizen, die noch eingebettet werden müssen. Jedes Gerät führt seine eigene Liste, mit seiner Kennung im Dateinamen und im Plugin-Ordner: Obsidian Sync lässt sie dort liegen, und nimmt ein anderer
 * Abgleich (iCloud, Syncthing, Git) den ganzen Ordner mit, überschreibt trotzdem kein Gerät die Liste eines anderen. Bis Welle 50 lag eine gemeinsame `pending.json` im Index-Ordner. Sie wanderte bei
 * jedem Vormerken über alle Geräte, und der letzte Schreiber ersetzte, was auf den anderen wartete.
 *
 * Tragen zwei Geräte dieselbe Kennung (geklontes Benutzerkonto), überschreiben sie einander höchstens die Datei. Das ist unschädlich: Der Vergleich beim Start findet geänderte und fehlende Notizen auch
 * ohne Liste, und was schon eingebettet ist, überspringt der Drain am Zeitstempel.
 */
export class PendingQueue {
  private pending = new Set<string>();
  /** Von `drain()` herausgegeben und noch nicht per `settle()` erledigt: sie stehen weiter in der Datei, ein Abbruch mitten im Drain verliert keinen Pfad. */
  private inflight = new Set<string>();

  constructor(private adapter: ReplaceFileAdapter, private file: string, private shared?: SharedQueue) {}

  /** Liest die eigene Liste, beim allerersten Mal dazu die gemeinsame von früher. Danach nie wieder: Ein Gerät mit altem Stand schreibt sie weiter, und ihr Inhalt gilt nur für jenes. */
  async load(): Promise<void> {
    this.pending = new Set(await this.read(this.file) ?? []);
    if (!this.shared || this.shared.imported.get()) return;
    const old = await this.read(this.shared.file);
    if (old === null) return;   // der Abgleich schreibt sie gerade: beim nächsten Start noch einmal
    for (const p of old) this.pending.add(p);
    if (old.length === 0 || await this.save()) this.shared.imported.set(true);
  }

  /** `null`: Es gibt eine Datei, aber sie lässt sich nicht lesen. */
  private async read(file: string): Promise<string[] | null> {
    try {
      // Lesen mit `readTextOrPrev`: ein Abbruch mitten im Ersetzen lässt nur `.prev` stehen, und die Liste gälte sonst als leer.
      const raw = await readTextOrPrev(this.adapter, file);
      return raw === null ? [] : JSON.parse(raw) as string[];
    } catch { return null; }
  }

  async add(path: string): Promise<void> {
    this.pending.add(path);
    await this.save();
  }

  /** Mehrere Pfade in EINEM Write. */
  async addMany(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    for (const p of paths) this.pending.add(p);
    await this.save();
  }

  has(path: string): boolean { return this.pending.has(path) || this.inflight.has(path); }

  /** Die Pfade sind erledigt (Index geschrieben oder nichts zu tun): aus der Datei streichen. Was seit `drain()` neu vorgemerkt wurde, bleibt.
   *  Gebündelt aufrufen, kein Schreiben je Pfad. */
  async settle(paths: readonly string[]): Promise<void> {
    for (const p of paths) this.inflight.delete(p);
    await this.save();
  }

  /** Diese Pfade sind ohne eigenen Drain erledigt. Was ein laufender gerade hält, bleibt seine Sache. */
  async remove(paths: readonly string[]): Promise<void> {
    if (paths.filter((p) => this.pending.delete(p)).length > 0) await this.save();
  }

  /** Alles Vorgemerkte samt dem, was ein laufender Drain gerade hält. */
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

  private save(): Promise<boolean> {
    return this.write(JSON.stringify([...new Set([...this.inflight, ...this.pending])]));
  }

  /** Ein Schreibfehler wird gemeldet, nicht geworfen: die Pfade stehen weiter im Speicher, und die Aufrufer sind Datei-Ereignisse, bei denen niemand eine Ausnahme fängt. */
  private async write(data: string): Promise<boolean> {
    try {
      // Abbruchsicher ersetzen (Kit B9, legt den Ordner an): `adapter.write` kürzt die Datei vor dem Schreiben auf 0 Bytes.
      const r = await replaceTextSafely(this.adapter, this.file, data);
      if (!r.ok) console.warn("vault-rag: Warteliste nicht geschrieben", r.message);
      return r.ok;
    } catch (e) { console.warn("vault-rag: Warteliste nicht geschrieben", e); return false; }
  }
}
