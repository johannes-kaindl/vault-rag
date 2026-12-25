// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/obsidian/reformat_picker.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { TransformDef, transformLabel } from "../core/reformat_transforms";
import { t } from "../../../kit/i18n";
import { promptText } from "../../../kit-obsidian/prompt-text";
import { pickItem } from "../../../kit-obsidian/pick-note";

/** Öffnet den Fuzzy-Picker über die Transform-Registry; gewählter TransformDef oder null. */
export function pickTransform(app: App, items: TransformDef[]): Promise<TransformDef | null> {
  return pickItem(app, { items, itemText: transformLabel, placeholder: t("picker.transform.placeholder") });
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
