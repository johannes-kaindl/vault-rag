// vendored from obsidian-kit@0.170.0, src/obsidian/write-ports.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: 3d-codeblocks `src/obsidian/write-ports.ts` (gehoben 2026-11-02, nur der Import auf
// `../pure/block-writer` ist angepasst).
// Die Obsidian-Seite der Schreib-Ports aus `block-writer.ts`. Bewusst winzig:
// alle Entscheidungen liegen im testbaren Schreiber, hier ist nur der Zugriff.
import { MarkdownView, TFile, type App, type Editor } from "obsidian";
import { getLang } from "../kit/i18n";
import { mainMarkdownView } from "./main-markdown-view";
import { noteQuiet, saveSeen } from "./note-settled";
import type { EditorHandle, WritePorts } from "../kit/block-writer";

/** Der Quell-Editor der Notiz `path`: ein Markdown-Blatt, das sie im Quellmodus (Live-Vorschau zählt dazu) zeigt, sonst `null`. Zeigen mehrere sie, gilt das mit ungesichertem Text (`dirty`, nicht in
 *  Obsidians Typen), dann das zuletzt benutzte, dann das erste: Obsidian gleicht die Ansichten erst nach einigen Millisekunden ab, und bis dahin überschriebe die eine das Getippte der anderen.
 *  Die eine Suche des Kits (Welle 48, D6).
 *  Zusammen mit `editAtomic`/`readNoteText` aus `../pure/note-edit` ist das „Editor, wenn offen, sonst `vault.process`, als eine Transaktion“. */
export function sourceEditor(app: App, path: string): Editor | null {
  const open: MarkdownView[] = [];
  for (const leaf of app.workspace.getLeavesOfType("markdown")) {
    const view = leaf.view;
    // `getMode() === "source"` ist nicht optional: im Lesemodus existiert
    // `view.editor`, ist aber nicht der Puffer, den Obsidian anzeigt und
    // speichert. Ein `replaceRange` darauf verpufft LAUTLOS — kein Wurf,
    // kein Fehler, der Aufrufer meldet "View saved" und die Notiz bleibt
    // unveraendert. Ohne den Modus-Check ist das Speichern im Lesemodus
    // also kaputt und sieht dabei aus wie Erfolg. Mit dem Check faellt es
    // auf `vault.process` zurueck, das genau dafuer gebaut ist.
    //
    // Nicht abbrechen, wenn ein Blatt im Lesemodus passt: dieselbe Notiz
    // kann in zwei Blaettern offen sein (eins lesend, eins bearbeitend) —
    // dann gehoert der Editor-Pfad dem bearbeitenden.
    if (view instanceof MarkdownView && view.file?.path === path && view.getMode() === "source") open.push(view);
  }
  const [first, ...more] = open;
  if (first === undefined || more.length === 0) return first?.editor ?? null;
  const unsaved = open.filter((view) => (view as { dirty?: unknown }).dirty === true);
  const among = unsaved.length > 0 ? unsaved : open;
  const used = mainMarkdownView(app)?.view;
  return (among.find((view) => view === used) ?? among[0] ?? first).editor;
}

/** Die Meldung, wenn Obsidian die Notiz auch nach dem Warten noch lädt oder sichert; in der Sprache des Plugins, mit dem Namen der Notiz. */
export function noteBusyText(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
  return getLang() === "de"
    ? `„${name}“ wird noch geladen oder gesichert; nichts geschrieben. Versuch es gleich noch einmal.`
    : `“${name}” is still being loaded or saved; nothing was written. Try again in a moment.`;
}

export function obsidianWritePorts(app: App): WritePorts {
  return {
    editorFor(path: string): EditorHandle | null {
      return sourceEditor(app, path);
    },
    settled: (path) => noteQuiet(app, path),
    busyText: noteBusyText,
    async save(path, editor): Promise<void> {
      for (const leaf of app.workspace.getLeavesOfType("markdown")) {
        const { view } = leaf;
        if (view instanceof MarkdownView && view.file?.path === path && view.editor === editor) await saveSeen(app, view);
      }
    },
    vault: {
      async read(path: string): Promise<string> {
        const file = app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) throw new Error(`Note not found: ${path}`);
        return app.vault.read(file);
      },
      async process(path: string, fn: (text: string) => string): Promise<void> {
        const file = app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) throw new Error(`Note not found: ${path}`);
        // `vault.process` liest, ruft `fn` und schreibt selbst atomar (siehe obsidian.d.ts:
        // "Atomically read, modify, and save"). Nicht vorher selbst lesen und den Text hier
        // festhalten — das waere ein Schnappschuss, der zwischen Aufbau und Aufruf veralten
        // kann. Ein Wurf in `fn` propagiert unveraendert (kein try/catch): das ist Absicht,
        // `writeBlockBody` faengt `BlockChangedError` gezielt ab, alles andere zeigt `save()`
        // in `block-child.ts` als generischen Fehler an.
        await app.vault.process(file, fn);
      },
    },
  };
}
