// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/core/index_migrate.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { VaultAdapter } from "./index";
import { normalizeFolder } from "../../../kit/folder-hide";
import { CONTAINER_FILE } from "../../../kit/index-container";
import { readTextOrPrev, replaceTextSafely, REPLACE_TMP_SUFFIX, REPLACE_PREV_SUFFIX, type ReplaceFileAdapter } from "../../../kit-obsidian/replace-file-safely";
import { ensureDir, type DirStore } from "../../../kit/ensure-dir";
import { baseName } from "../../../kit/rel-path";

const INDEX_BINARY_FILES = [CONTAINER_FILE, "notes.i8"];
// manifest.json bewusst zuletzt (Reload-Trigger-Konvention, vgl. live_indexer.persist)
const INDEX_TEXT_FILES = ["paths.json", "pending.json", "manifest.json"];

/** Alle Index-Dateien als Basenames — für Migration und Cleanup-Sicherheitscheck. */
export const INDEX_ALL_FILES: string[] = [...INDEX_BINARY_FILES, ...INDEX_TEXT_FILES];

/** Zum LADEN nötig: der Container. (Legacy-Vollständigkeit prüft hasAllRequiredFiles.) */
export const INDEX_REQUIRED_FILES = [CONTAINER_FILE];

const LEGACY_REQUIRED_FILES = ["notes.i8", "paths.json", "manifest.json"];

/**
 * Kopiert die Index-Dateien von `from` nach `to` (Copy, kein Move) — kein Reindex,
 * kein In-Memory-Risiko. Fehlende Dateien werden still übersprungen. Der Zielordner entsteht samt Eltern über `ensureDir`
 * (code-kit): ein Index-Ordner wie `a/b` braucht `a`, und `adapter.mkdir` ist nicht auf jeder Plattform rekursiv. `exists` kommt aus `DirStore`,
 * nicht aus dem `VaultAdapter`-Kerninterface (das bleibt unberührt); Obsidians Adapter hat beides.
 */
export async function migrateIndex(adapter: VaultAdapter & DirStore & ReplaceFileAdapter, from: string, to: string): Promise<void> {
  const src = normalizeFolder(from);
  const dst = normalizeFolder(to);
  if (dst === "" || src === dst) return;
  await ensureDir(adapter, dst);
  for (const f of INDEX_BINARY_FILES) {
    try { await adapter.writeBinary(`${dst}/${f}`, await adapter.readBinary(`${src}/${f}`)); }
    catch { /* fehlende Datei überspringen */ }
  }
  for (const f of INDEX_TEXT_FILES) {
    try {
      if (f === "pending.json") {
        // Die Warteschlange schreibt abbruchsicher (Kit B9): gelesen wird mit `.prev`-Rückfall, geschrieben auf demselben Weg, sonst geht eine nach einem Abbruch liegengebliebene Liste verloren.
        const text = await readTextOrPrev(adapter, `${src}/${f}`);
        if (text !== null) await replaceTextSafely(adapter, `${dst}/${f}`, text);
      } else await adapter.write(`${dst}/${f}`, await adapter.read(`${src}/${f}`));
    }
    catch { /* fehlende Datei überspringen */ }
  }
}

/** Schmale Verzeichnis-I/O — bewusst NICHT im VaultAdapter-Kerninterface (das bleibt unberührt). */
export interface DirRemoveIo {
  rmdir(path: string, recursive: boolean): Promise<void>;
}

/**
 * Entfernt ein Verzeichnis samt Inhalt — EIN Aufruf, `recursive: true`.
 *
 * Warum nicht „Dateien einzeln löschen, dann rmdir(dir, false)": Obsidians Adapter setzt
 * `rmdir(path, false)` intern auf `fs.rm()` OHNE `recursive` um, und das wirft auf jedem
 * Verzeichnis `ERR_FS_EISDIR` — auch auf einem leeren. Gemessen 2026-08-03; in dieser Form
 * hat der Aufruf über Wochen 1309 leere Backup-Ordner hinterlassen, weil ein `catch` den
 * Fehler schluckte. Fehler werden hier bewusst NICHT gefangen: der Aufrufer entscheidet.
 */
export async function removeDirDeep(io: DirRemoveIo, dir: string): Promise<void> {
  await io.rmdir(dir, true);
}

/**
 * True, wenn ein Verzeichnis-Listing ausschließlich bekannte Index-Dateien (Basenames)
 * und keine Unterordner enthält → sicher zu löschen. `files`/`folders` sind volle Pfade
 * (Obsidian `DataAdapter.list`-Format).
 */
export function onlyContainsIndexFiles(files: string[], folders: string[]): boolean {
  if (folders.length > 0) return false;
  // Reste des abbruchsicheren Schreibens (`.tmp`, `.prev`) gehören zum Index-Ordner.
  const known = new Set(INDEX_ALL_FILES.flatMap((f) => [f, `${f}${REPLACE_TMP_SUFFIX}`, `${f}${REPLACE_PREV_SUFFIX}`]));
  return files.every(p => known.has(baseName(p)));
}

/**
 * True, wenn `files` (volle Pfade, Obsidian `DataAdapter.list`-Format) einen ladbaren
 * Index-Bestand beschreiben: Container vorhanden ODER Legacy-Tripel (Prä-0.18-Backup)
 * komplett. Verhindert, dass eine durch eine Race abgebrochene `migrateIndex`-Kopie
 * (z. B. Quelldatei wird währenddessen von Sync überschrieben) als gültiges Backup
 * gezählt wird.
 */
export function hasAllRequiredFiles(files: string[]): boolean {
  const present = new Set(files.map(p => baseName(p)));
  if (present.has(CONTAINER_FILE)) return true;
  return LEGACY_REQUIRED_FILES.every(f => present.has(f));
}
