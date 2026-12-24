// vendored from obsidian-kit@0.167.0, src/obsidian/function-models-setting.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/* Die zugeklappte Gruppe „Modell je Funktion“. Das Kit zeichnet nur Rahmen und Zeilen; die Modellwahl jeder Zeile (Liste,
 * Rückfall „wie Plugin“) zeichnet der Aufrufer in `render`, die Wahl selbst liegt in `LlmSettings.functions`
 * (`pure/llm-settings`). Ein Plugin mit nur einer Funktion bekommt nichts: dort ist die Wahl des Plugins schon die je Funktion. */
import { Setting } from "obsidian";
import { collapsibleSection, type CollapsibleStorage } from "./collapsible";

export interface FunctionModelRow {
  /** Stabile Kennung, dieselbe wie in LLM Lab und in `LlmSettings.functions`. */
  id: string;
  name: string;
  desc?: string;
  render(setting: Setting): void;
}

export interface FunctionModelsOptions {
  title: string;
  desc?: string;
  rows: readonly FunctionModelRow[];
}

/** Der Auf/Zu-Zustand lebt für die Laufzeit: ein Neuzeichnen der Seite klappt die Gruppe sonst wieder zu. */
const memoryStorage: CollapsibleStorage = (() => {
  const m = new Map<string, boolean>();
  return { getCollapsed: (k) => m.get(k), setCollapsed: (k, c) => { m.set(k, c); } };
})();

/** Zeichnet die Gruppe in `host`; `false`, wenn es weniger als zwei Funktionen gibt und nichts gezeichnet wurde.
 *  Der Konsument braucht `COLLAPSIBLE_CSS` (`obsidian/collapsible`). */
export function renderFunctionModels(host: HTMLElement, opts: FunctionModelsOptions): boolean {
  if (opts.rows.length < 2) return false;
  const body = collapsibleSection(host.createDiv({ cls: "okit-function-models" }), { title: opts.title, key: "function-models", storage: memoryStorage });
  if (opts.desc) body.createEl("p", { cls: "setting-item-description", text: opts.desc });
  for (const row of opts.rows) {
    const setting = new Setting(body).setName(row.name);
    if (row.desc) setting.setDesc(row.desc);
    row.render(setting);
  }
  return true;
}
