// vendored from obsidian-kit@0.149.0, src/apps/vault-retrieval/obsidian/reformat_picker.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, FuzzySuggestModal } from "obsidian";
import { TransformDef, transformLabel } from "../core/reformat_transforms";
import { t } from "../../../kit/i18n";
import { promptText } from "../../../kit-obsidian/prompt-text";

class TransformPicker extends FuzzySuggestModal<TransformDef> {
  private settled = false;
  constructor(app: App, private items: TransformDef[], private done: (d: TransformDef | null) => void) {
    super(app);
    this.setPlaceholder(t("picker.transform.placeholder"));
  }
  private settle(d: TransformDef | null): void { if (!this.settled) { this.settled = true; this.done(d); } }
  getItems(): TransformDef[] { return this.items; }
  getItemText(d: TransformDef): string { return transformLabel(d); }
  onChooseItem(d: TransformDef): void { this.settle(d); }
  onClose(): void {
    super.onClose();
    // Abbruch (null) erst nach einem Tick: onChooseItem + onClose feuern bei einer Auswahl
    // gemeinsam; so gewinnt die Auswahl unabhängig von der Reihenfolge (Muster aus note_picker.ts).
    window.setTimeout(() => this.settle(null), 0);
  }
}

/** Öffnet den Fuzzy-Picker über die Transform-Registry; gewählter TransformDef oder null. */
export function pickTransform(app: App, items: TransformDef[]): Promise<TransformDef | null> {
  return new Promise(resolve => new TransformPicker(app, items, resolve).open());
}

/** Freitext-Anweisung über den Kit-Dialog `promptText` (Textfeld, Strg/Cmd+Enter bestätigt, leer bleibt offen); getrimmter Text oder null (abgebrochen). */
export function promptInstruction(app: App): Promise<string | null> {
  return promptText(app, {
    title: t("picker.instruction.title"),
    placeholder: t("picker.instruction.placeholder"),
    multiline: true,
    rows: 3,
    okLabel: t("picker.reformat"),
    cancelLabel: t("picker.cancel"),
  });
}
