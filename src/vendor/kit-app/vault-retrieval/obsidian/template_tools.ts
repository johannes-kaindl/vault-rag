// vendored from obsidian-kit@0.176.0, src/apps/vault-retrieval/obsidian/template_tools.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Befehle rund um Vorlagen: „Vorlage annotieren“ (Modell liefert die Sätze, `template-annotate` setzt sie ein) und „Vorlage aus Notizen ableiten“ (ohne Modell, `template-derive`). Geschrieben wird nur nach der Vorschau.
import { Notice, parseYaml, type App, type TFile } from "obsidian";
import { editConfirmed } from "../../../kit/edit-confirmed";
import { readNoteText, sameNoteText, swappedText } from "../../../kit/note-edit";
import type { WritePorts } from "../../../kit/block-writer";
import { annotateTemplate, annotationKeepsOriginal, annotationMessages, annotationSlots, parseAnnotationReply } from "../../../kit/template-annotate";
import { deriveTemplate } from "../../../kit/template-derive";
import { isFolderNote } from "../../../kit/vault-path";
import { locateFrontmatter, parseFrontmatter } from "../../../kit/frontmatter";
import { createNote } from "../../../kit-obsidian/create-note";
import { NoteNotSavedError } from "../../../kit-obsidian/edit-note";
import { noteName } from "../../../kit/rel-path";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { t } from "../../../kit/i18n";
import { isTruncated } from "../../../kit/sampling-profiles";
import { errorMessage } from "../../../kit/error-message";
import { templateFilesUnder } from "../core/template_matcher";
import { MODE_SMART_APPLY } from "../core/request_profile";
import type { ChatClient } from "./chat_client";
import { newTurnId } from "./lab_client";
import { ReformatPreviewModal } from "./reformat_preview_modal";

export interface TemplateToolDeps {
  app: App;
  templateFolder: () => Promise<string>;
  ports: () => WritePorts;
  /** Verbindung und Modellwahl wie bei Smart Apply. */
  client: () => Pick<ChatClient, "stream">;
  model: () => string;
  /** Kennung für `filename-sanitizer` beim Anlegen. */
  pluginId: string;
  /** Ausgeschlossen (eigene Liste oder Obsidians „Ausgeschlossene Dateien“): solche Notizen liest „Ableiten“ nicht. */
  excluded: (path: string) => boolean;
}

/** Obsidians YAML-Leser hat das letzte Wort: liest er den Kopf vorher und nachher nicht gleich (oder gar nicht), wird nichts geschrieben. */
function yamlKeeps(original: string, annotated: string): boolean {
  const head = (text: string): string => locateFrontmatter(text.replace(/^\uFEFF/, ""))?.raw ?? "";
  const before = head(original);
  const after = head(annotated);
  if (before === after) return true;
  try { return JSON.stringify(parseYaml(before)) === JSON.stringify(parseYaml(after)); } catch { return false; }
}

/** Tauscht `expected` gegen `next` in einem Zug; `false`, wenn die Notiz inzwischen anders lautet. Wirft, wenn der Text nicht nachweislich gesichert ist. Bei unverändertem Stand wird `next` Byte für Byte geschrieben
 *  (`swapNote` des Kits gliche bei gemischten Zeilenenden auch Zeilen an, an denen nichts eingefügt ist). */
async function swapExact(deps: TemplateToolDeps, path: string, expected: string, next: string): Promise<boolean> {
  const r = await editConfirmed(deps.ports(), path, (current) => {
    if (current === expected) return { outcome: true, next };
    return sameNoteText(current, expected) ? { outcome: true, next: swappedText(current, next) } : { outcome: false, next: null };
  });
  if (r.kind === "error") throw new Error(errorMessage(r.error));
  if (!r.persisted) throw new NoteNotSavedError(path);
  return r.outcome;
}

/** Der Text der Notiz, oder `null` mit einer Meldung, die sie nennt (Obsidian lädt oder sichert sie noch, oder sie ist nicht lesbar). */
async function readOrTell(deps: TemplateToolDeps, path: string): Promise<string | null> {
  try { return await readNoteText(deps.ports(), path); } catch (e) { new Notice(errorMessage(e)); return null; }
}

export async function applyWithUndo(deps: TemplateToolDeps, path: string, original: string, next: string): Promise<void> {
  try {
    if (!(await swapExact(deps, path, original, next))) { new Notice(t("template.changed")); return; }
    actionNotice(t("template.annotated"), [{
      label: t("smartApply.undo"),
      run: async () => {
        try {
          if (!(await swapExact(deps, path, next, original))) new Notice(t("template.undoChanged"));
        } catch (e) { new Notice(t("template.writeFailed", errorMessage(e))); }
      },
    }]);
  } catch (e) {
    new Notice(t("template.writeFailed", errorMessage(e)));
  }
}

export async function annotateActiveTemplate(deps: TemplateToolDeps, file: TFile): Promise<void> {
  const folder = await deps.templateFolder();
  if (templateFilesUnder([file.path], folder).length === 0) { new Notice(t("template.notATemplate", folder)); return; }
  const original = await readOrTell(deps, file.path);
  if (original === null) return;
  const slots = annotationSlots(original);
  if (slots.headings.length + slots.keys.length === 0) { new Notice(t("template.nothingToAnnotate")); return; }
  new ReformatPreviewModal(deps.app, {
    title: t("template.previewTitle"),
    original,
    stream: async (_onToken, signal) => {
      // Der Strom ist rohes JSON: die Vorschau zeigt nur die fertige Vorlage.
      const model = deps.model();
      const { content, finishReason } = await deps.client().stream(
        annotationMessages(t("template.annotatePrompt"), original, slots),
        () => undefined, () => undefined, signal,
        { model, mode: MODE_SMART_APPLY, restoreContent: "json", trace: { feature: "template-annotate", app: deps.app, contextPaths: [file.path], turnId: newTurnId() } },
      );
      const sentences = parseAnnotationReply(content);
      const result = sentences ? annotateTemplate(original, sentences) : null;
      if (!result || result.insertions.length === 0) throw new Error(t(isTruncated(finishReason) ? "reformatPreview.truncated" : "template.noSentences"));
      if (!annotationKeepsOriginal(original, result) || !yamlKeeps(original, result.text)) throw new Error(t("template.originalNotKept"));
      return { text: result.text, ...(finishReason !== undefined ? { finishReason } : {}) };
    },
    onApply: (next) => void applyWithUndo(deps, file.path, original, next),
  }).open();
}

const MIN_NOTES = 3;

const typeOf = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/** Die Notizen dieses Typs, ohne Vorlagenordner und Folder Notes; der Cache sortiert vor, damit nicht der ganze Vault gelesen wird. */
async function notesOfType(deps: TemplateToolDeps, type: string): Promise<{ path: string; text: string }[]> {
  const files = deps.app.vault.getMarkdownFiles();
  const templates = new Set(templateFilesUnder(files.map((f) => f.path), await deps.templateFolder()));
  const out: { path: string; text: string }[] = [];
  for (const f of files) {
    if (templates.has(f.path) || isFolderNote(f.path) || deps.excluded(f.path)) continue;
    const fm: Record<string, unknown> | undefined = deps.app.metadataCache.getFileCache(f)?.frontmatter;
    if (typeOf(fm?.["type"]) !== type) continue;
    out.push({ path: f.path, text: await deps.app.vault.cachedRead(f) });
  }
  return out;
}

export async function deriveTemplateFromActive(deps: TemplateToolDeps, file: TFile): Promise<void> {
  const own = await readOrTell(deps, file.path);
  if (own === null) return;
  const type = typeOf(parseFrontmatter(own.replace(/^\uFEFF/, ""), { comments: true }).data["type"]);
  if (type === "") { new Notice(t("template.noType")); return; }
  const notes = await notesOfType(deps, type);
  if (notes.length < MIN_NOTES) { new Notice(t("template.tooFewNotes", type, String(notes.length), String(MIN_NOTES))); return; }
  const folder = await deps.templateFolder();
  new ReformatPreviewModal(deps.app, {
    title: t("template.derivePreviewTitle"),
    originalLabel: t("template.deriveSources", String(notes.length)),
    original: notes.map((n) => noteName(n.path)).join("\n"),
    stream: () => Promise.resolve({ text: deriveTemplate(notes.map((n) => n.text), type) }),
    onApply: (content) => void (async () => {
      // `createNote` überschreibt nie: ist der Name belegt, entsteht „Name 2“.
      const made = await createNote(deps.app, { folder, name: type, content, caller: deps.pluginId, origin: "own" });
      if (!made.ok) { new Notice(t("template.writeFailed", made.message)); return; }
      new Notice(t("template.created", made.path));
      await deps.app.workspace.getLeaf(true).openFile(made.file);
    })(),
  }).open();
}
