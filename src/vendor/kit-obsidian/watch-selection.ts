// vendored from obsidian-kit@0.178.0, src/obsidian/watch-selection.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** watch-selection — die Markierung im Editor mitschreiben, solange der Fokus nicht im eigenen Panel liegt (Welle 41, aus lingotuner `src/main.ts` und vault-rag `src/main.ts`, die den Rumpf getrennt trugen).
 *
 *  Vertrag: hört auf `selectionchange` in jedem Dokument (Hauptfenster, offene Popouts und später geöffnete) und ruft `onChange` erst nach einer Pause von `delayMs` (Standard 150, code-kit `debounced`, Zeitgeber über `window`). Liegt im Dokument der Bewegung das aktive
 *  Element in `ignoreInside` (CSS-Selektor des eigenen Panels), zählt die Bewegung nicht: sie ist keine Auswahl im Editor, und ein Neuzeichnen zöge dem Feld unter dem Cursor den Boden weg. Abmeldung und verworfener Zeitgeber hängen an
 *  `plugin.register`/`registerDomEvent`. Was mit der Auswahl geschieht, liest der Verbraucher selbst (`captureSelection`). Aufrufort: `onload`, auch wenn der Start erst nach dem Layout läuft. */
import type { Plugin } from "obsidian";
import { debounced } from "../kit/debounce";
import { openDocuments } from "./open-documents";

export interface WatchSelectionOptions {
  /** CSS-Selektor eines Bereichs, dessen Bewegungen nicht zählen (das eigene Panel). */
  ignoreInside?: string;
  /** Pause nach der letzten Bewegung in Millisekunden, Standard 150. */
  delayMs?: number;
}

export function watchSelection(plugin: Plugin, onChange: () => void, options: WatchSelectionOptions = {}): void {
  const later = debounced(onChange, options.delayMs ?? 150, { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (id) => { window.clearTimeout(id); } });
  const heard = new Set<Document>();
  const listen = (doc: Document): void => {
    if (heard.has(doc)) return;
    heard.add(doc);
    plugin.registerDomEvent(doc, "selectionchange", () => {
      const active = doc.activeElement;
      if (options.ignoreInside !== undefined && active !== null && active.closest(options.ignoreInside) !== null) return;
      later.schedule();
    });
  };
  for (const doc of openDocuments(plugin.app)) listen(doc);
  plugin.registerEvent(plugin.app.workspace.on("window-open", (_window, win) => { listen(win.document); }));
  plugin.register(() => { later.dispose(); });
}
