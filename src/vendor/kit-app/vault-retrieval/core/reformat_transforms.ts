// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/core/reformat_transforms.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ChatMessage } from "../obsidian/chat_client";
import { transposeMarkdownTable, markdownTableToList } from "../../../kit/markdown-table";
import { removeLineBreaks } from "../../../kit/join-soft-breaks";
import { wrapCallout } from "../../../kit/callout";
import { buildTransformMessages, transformPromptTemplate, type LlmFormat, type ReformatPrompts } from "./reformat_prompts";
import type { ReformatPreset } from "./settings_core";
import { t } from "../../../kit/i18n";

export interface MechanicalTransform {
  id: string;
  labelKey: string;
  kind: "mechanical";
  /** null = Auswahl passt strukturell nicht (z.B. Transpose auf Nicht-Tabelle). */
  run: (text: string) => string | null;
}

export interface LlmTransform {
  id: string;
  labelKey: string;
  kind: "llm";
  /** Nur bei selbst angelegten Funktionen: der Titel des Nutzers statt eines Schlüssels (`labelKey` ist dort leer). */
  label?: string;
  /** true nur bei selbst angelegten Funktionen (Titel + feste Anweisung aus den Einstellungen). */
  custom?: boolean;
  /** true nur für "Eigene Anweisung": erfordert eine Freitext-Instruktion. */
  freetext?: boolean;
  buildMessages: (text: string, instruction?: string) => ChatMessage[];
  /** Stabiler Prompt-Anteil fuer llm-labs `promptTemplate` — s. transformPromptTemplate. */
  promptTemplate: () => string;
}

export type TransformDef = MechanicalTransform | LlmTransform;

const MECHANICAL: readonly MechanicalTransform[] = [
  { id: "transpose", labelKey: "transform.transpose", kind: "mechanical", run: transposeMarkdownTable },
  { id: "table-to-list", labelKey: "transform.tableToList", kind: "mechanical", run: markdownTableToList },
  { id: "wrap-callout", labelKey: "transform.wrapCallout", kind: "mechanical", run: (text) => wrapCallout("", text, "note") },
  { id: "remove-line-breaks", labelKey: "transform.removeLineBreaks", kind: "mechanical", run: removeLineBreaks },
];

/** Die eingebauten Formate mit Modell und ihre Beschriftung, in der Reihenfolge der Leiste. */
export const LLM_FORMATS: readonly { format: Exclude<LlmFormat, "freetext">; labelKey: string }[] = [
  { format: "to-list", labelKey: "transform.toList" },
  { format: "to-prose", labelKey: "transform.toProse" },
  { format: "to-table", labelKey: "transform.toTable" },
  { format: "to-mermaid", labelKey: "transform.toMermaid" },
];

/** Anzeigetext eines Transforms: der Titel des Nutzers bei eigenen Funktionen, sonst die Übersetzung des Schlüssels
 *  (zur Anzeigezeit aufgelöst, nie zur Definitionszeit — die Tabellen oben sind Modul-Konstanten). */
export function transformLabel(def: TransformDef): string {
  return def.kind === "llm" && def.label ? def.label : t(def.labelKey);
}

/** Eigene Funktion nur, wenn Titel UND Anweisung etwas enthalten — eine halb ausgefüllte Zeile in den Einstellungen wird nicht angeboten. */
function usable(p: ReformatPreset | null | undefined): p is ReformatPreset {
  return !!p && typeof p.id === "string" && typeof p.title === "string" && typeof p.prompt === "string"
    && p.title.trim() !== "" && p.prompt.trim() !== "";
}

/** Einzige Wahrheit über die verfügbaren Transforms — Picker (Anzeige) und Dispatch lesen sie: die mechanischen, die eingebauten Formate, die eigenen Funktionen aus den Einstellungen, und
 *  "Eigene Anweisung" (freetext) bleibt die letzte. Eine eigene Funktion läuft wie freetext, nur mit der gespeicherten Anweisung.
 *  `prompts` liest die eigenen Prompt-Texte je Lauf: die Leiste im offenen Hub behält ihre Transforms, auch wenn der Nutzer den Text danach ändert. */
export function buildTransforms(presets: ReformatPreset[] = [], prompts: () => ReformatPrompts | undefined = () => undefined): TransformDef[] {
  const llm = (id: string, labelKey: string, format: LlmFormat): LlmTransform => ({
    id, labelKey, kind: "llm",
    buildMessages: (text, instruction) => buildTransformMessages(format, text, instruction, prompts()),
    promptTemplate: () => transformPromptTemplate(format, prompts()),
  });
  const custom = presets.filter(usable).map((p): LlmTransform => ({
    ...llm(`preset:${p.id}`, "", "freetext"),
    label: p.title.trim(),
    custom: true,
    buildMessages: (text) => buildTransformMessages("freetext", text, p.prompt, prompts()),
    // Die Anweisung ist je Funktion fest und gehört deshalb in die Fassung, die llm-lab hasht.
    promptTemplate: () => transformPromptTemplate("freetext", prompts(), p.prompt),
  }));
  return [
    ...MECHANICAL,
    ...LLM_FORMATS.map(({ format, labelKey }) => llm(format, labelKey, format)),
    ...custom,
    { ...llm("freetext", "transform.freetext", "freetext"), freetext: true },
  ];
}
