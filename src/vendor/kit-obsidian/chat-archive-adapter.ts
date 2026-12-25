// vendored from obsidian-kit@0.168.0, src/obsidian/chat-archive-adapter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der Adapter für `createChatArchive`: der des Vaults, nur dass Gelöschtes in den Papierkorb geht (`trashPath`). Die frühere Festlegung „Löschen bleibt endgültig“ (Welle 28, F-G4) begründete sich mit der
 *  Rückfrage im Dialog. Die Aufbewahrung löscht aber ohne Rückfrage, sobald die eingestellte Zahl überschritten ist; dort gab es keinen Weg zurück. */
import type { App } from "obsidian";
import type { ChatArchiveAdapter } from "../kit/chat-archive-store";
import { trashPath } from "./trash-path";

export function chatArchiveAdapter(app: App): ChatArchiveAdapter {
  // Je Aufruf gelesen: der Vault kann seinen Adapter wechseln (Tests), der Speicher lebt so lange wie das Plugin.
  const a = () => app.vault.adapter;
  return {
    exists: (path) => a().exists(path),
    mkdir: (path) => a().mkdir(path),
    list: (path) => a().list(path),
    read: (path) => a().read(path),
    write: (path, data) => a().write(path, data),
    remove: (path) => trashPath(app, path),
  };
}
