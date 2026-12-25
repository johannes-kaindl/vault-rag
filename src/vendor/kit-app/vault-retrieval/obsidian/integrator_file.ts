// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/obsidian/integrator_file.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { readTextOrPrev, replaceTextSafely, type ReplaceFileAdapter } from "../../../kit-obsidian/replace-file-safely";
import { IntegratorStore } from "../core/integrator_store";

/** Datei-I/O des Integrators (Ablehnungs-Gedächtnis ist aus dem Index nicht neu berechenbar): Schreiben, Lesen und Löschen gehören zum selben abbruchsicheren Weg (Kit B9). */
export type IntegratorFileAdapter = ReplaceFileAdapter;

/** Lädt den Speicher; `null`, wenn weder Datei noch `.prev` da sind. Ein Lesefehler und kaputtes JSON werden geworfen (nicht still leer starten, CORE-DATA-01). */
export async function readIntegratorStore(adapter: Pick<ReplaceFileAdapter, "exists" | "readBinary">, path: string): Promise<IntegratorStore | null> {
  const raw = await readTextOrPrev(adapter, path);
  return raw === null ? null : new IntegratorStore(IntegratorStore.parse(raw));
}

/** Schreibt den Speicher abbruchsicher; wirft bei einem Fehler (die Zieldatei bleibt dann unberührt). */
export async function writeIntegratorStore(adapter: IntegratorFileAdapter, path: string, store: IntegratorStore): Promise<void> {
  const r = await replaceTextSafely(adapter, path, store.serialize());
  if (!r.ok) throw new Error(r.message);
}
