// vendored from obsidian-kit@0.178.0, src/obsidian/open-documents.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** open-documents — alle Dokumente, in denen Obsidian gerade etwas zeigt: Hauptfenster und jedes Popout mit einem Blatt (Welle 47, F12).
 *
 *  Ein Popout hat ein eigenes `document`; was am Hauptfenster hängt (Kopier-Handler, Beobachter, Stylesheets), gilt dort nicht. Neue Fenster nach dem Aufruf meldet `workspace.on("window-open")`, das bleibt beim Plugin.
 *
 *  Vertrag: `openDocuments(app) → Document[]`, jedes einmal, das Hauptfenster zuerst. Ein Blatt ohne geladene Ansicht oder ohne Wurzelelement zählt nicht und wirft nicht.
 *
 *  Träger: svg-studio `obsidian/embed-button.ts:54` (bestes Exemplar, tolerant gegen ein Blatt ohne `containerEl`), pseudonymizer `obsidian/windows.ts:5`. Ohne Grund verschieden war das Startdokument (`activeDocument` gegen `workspace.containerEl.ownerDocument`): hier beide, denn das zweite ist immer das Hauptfenster, das erste das Fenster mit dem Fokus. */
import type { App } from "obsidian";

export function openDocuments(app: Pick<App, "workspace">): Document[] {
  const docs = new Set<Document>([app.workspace.containerEl.ownerDocument, activeDocument]);
  app.workspace.iterateAllLeaves((leaf) => {
    const doc = (leaf.view as { containerEl?: { ownerDocument?: Document } } | undefined)?.containerEl?.ownerDocument;
    if (doc !== undefined) docs.add(doc);
  });
  return [...docs];
}
