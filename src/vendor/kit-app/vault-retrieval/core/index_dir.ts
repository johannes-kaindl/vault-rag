// vendored from obsidian-kit@0.127.1, src/apps/vault-retrieval/core/index_dir.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { normalizeFolder } from "../../../kit/folder-hide";

/** Pfade mit `.`-Präfix werden von Obsidian Sync ignoriert (außer `.obsidian`). */
export function isDotPath(raw: string): boolean {
  return normalizeFolder(raw).startsWith(".");
}
