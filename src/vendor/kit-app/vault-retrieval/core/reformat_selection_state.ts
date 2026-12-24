// vendored from obsidian-kit@0.167.0, src/apps/vault-retrieval/core/reformat_selection_state.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { TransformDef, MechanicalTransform, LlmTransform } from "./reformat_transforms";
import { t } from "../../../kit/i18n";
import { capText } from "../../../kit/text-clip";

/** Ob ein Transform gerade laufen kann — und wenn nein, warum nicht. Die Gründe tragen die Namen des Kits (`captureSelection`: `no-note`, `reading-mode`, `no-selection`);
 *  lingotuner (`core/source.ts`) hat dieselben und dazu `empty-text`, weil es drei Quellen kennt (Auswahl, ganze Notiz, freier Text) und Zeichenzahl und Notizname mitführt: der einzige benannte Unterschied. */
export type ReformatReadiness =
  | { kind: "ready"; text: string }
  | { kind: "reading-mode" }
  | { kind: "no-selection" }
  | { kind: "no-note" };

/** Klartext-Grund für den blockierten Zustand — EINE Wahrheit für die Notice (Command)
 *  und die Panel-Kopfzeile. Bei "ready" leer: dort zeigt das Panel die Auswahl-Vorschau. */
export function readinessMessage(r: ReformatReadiness): string {
  switch (r.kind) {
    case "ready": return "";
    case "reading-mode": return t("reformat.readingMode");
    case "no-selection": return t("reformat.noSelection");
    case "no-note": return t("reformat.noEditor");
  }
}

export function canRun(r: ReformatReadiness): boolean {
  return r.kind === "ready";
}

export interface SelectionPreview { snippet: string; lines: number }

/** Ein-Zeilen-Vorschau der Auswahl + Zeilenzahl für die Panel-Kopfzeile. */
export function selectionPreview(text: string, maxLen = 60): SelectionPreview {
  const t = text.trim();
  if (t === "") return { snippet: "", lines: 0 };
  const lines = t.split("\n");
  const first = lines[0]!;
  const snippet = capText(first, maxLen);
  return { snippet, lines: lines.length };
}

export interface TransformGroups { mechanical: MechanicalTransform[]; llm: LlmTransform[] }

/** Teilt die Registry in die zwei Panel-Gruppen. Jeder Eintrag landet in genau einer —
 *  dadurch kann kein Transform aus dem Panel fallen. */
export function groupTransforms(defs: TransformDef[]): TransformGroups {
  const mechanical: MechanicalTransform[] = [];
  const llm: LlmTransform[] = [];
  for (const d of defs) {
    if (d.kind === "mechanical") mechanical.push(d);
    else llm.push(d);
  }
  return { mechanical, llm };
}
