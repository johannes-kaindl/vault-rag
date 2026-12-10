// vendored from obsidian-kit@0.145.0, src/obsidian/chat-input-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Setting } from "obsidian";
import type { SettingDefinitionControl } from "obsidian";

/** Die zwei Einstellungszeilen der Eingabe eines Chat-Fensters (E2, Welle 42 Runde B): „Eingabe-Position“ (unten oder oben) und „Enter sendet“. Herkunft: vault-rag
 *  `src/settings.ts` (`chatGroup`) mit den Texten aus `src/i18n/strings.ts`; die Zeilen wirken auf `buildChatWindow` (`inputPosition`, `enterSends`) und auf eigene Eingaben.
 *  Vorgabe: Enter sendet, Eingabe unten (`CHAT_INPUT_DEFAULTS`).
 *
 *  **Die Schlüssel nennt der Aufrufer** (`keys`): ein Plugin behält die Namen seiner Einstellungen (vault-rag `chatInputPosition`, `enterSends`), keine Datenwanderung.
 *  `chatInputSettingDefinitions` liefert deklarative Control-Zeilen (Floor 1.15.1: Obsidian liest und schreibt über `getControlValue`/`setControlValue` des Tabs), `buildChatInputSettings`
 *  dieselben Zeilen für einen Tab mit `display()`, ein Modal oder ein Panel.
 *
 *  Verdrahtung: das Chat-Fenster bekommt **Getter** (`enterSends: () => s.enterSends`, `inputPosition: () => s.chatInputPosition`). `enterSends` liest es je Taste; die Position setzt es beim
 *  Öffnen und bei `win.refresh()` um (der Text der Zeile sagt „beim nächsten Öffnen“; wer nach dem Speichern `refresh()` ruft, überlagert `inputPositionDesc`). */
export type ChatInputPosition = "bottom" | "top";

/** Die Namen der beiden Werte in den Einstellungen des Aufrufers. */
export interface ChatInputSettingKeys<K extends string = string> {
  inputPosition: K;
  enterSends: K;
}

/** Die Vorgabe (E2): Eingabe unten, Enter sendet. */
export const CHAT_INPUT_DEFAULTS: { readonly inputPosition: ChatInputPosition; readonly enterSends: boolean } = { inputPosition: "bottom", enterSends: true };

export interface ChatInputSettingStrings {
  inputPositionName: string;
  inputPositionDesc: string;
  inputPositionBottom: string;
  inputPositionTop: string;
  enterSendsName: string;
  enterSendsDesc: string;
}

export interface ChatInputSettingStringsOverride extends Partial<ChatInputSettingStrings> {
  lang?: "en" | "de";
}

export const CHAT_INPUT_SETTING_STRINGS_EN: ChatInputSettingStrings = {
  inputPositionName: "Input position",
  inputPositionDesc: "Where the chat input sits (applies the next time the panel is opened)",
  inputPositionBottom: "Bottom",
  inputPositionTop: "Top",
  enterSendsName: "Enter sends",
  enterSendsDesc: "On: Enter sends, Shift+Enter makes a new line. Off: reversed.",
};

export const CHAT_INPUT_SETTING_STRINGS_DE: ChatInputSettingStrings = {
  inputPositionName: "Eingabe-Position",
  inputPositionDesc: "Wo die Chat-Eingabe sitzt (greift beim nächsten Öffnen des Panels)",
  inputPositionBottom: "Unten",
  inputPositionTop: "Oben",
  enterSendsName: "Enter sendet",
  enterSendsDesc: "An: Enter sendet, Shift+Enter macht eine neue Zeile. Aus: umgekehrt.",
};

/** Default der Sprache (EN ohne Angabe), Feld für Feld von `override` überlagert; ein ausdrückliches `undefined` überschreibt nichts. */
export function resolveChatInputSettingStrings(override?: ChatInputSettingStringsOverride): ChatInputSettingStrings {
  const base = override?.lang === "de" ? CHAT_INPUT_SETTING_STRINGS_DE : CHAT_INPUT_SETTING_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<ChatInputSettingStrings>) };
}

const positionOf = (v: unknown): ChatInputPosition => (v === "top" ? "top" : "bottom");

export interface ChatInputSettingDefinitionsOptions<K extends string = string> {
  keys: ChatInputSettingKeys<K>;
  strings?: ChatInputSettingStringsOverride;
}

/** Die zwei Zeilen als deklarative Control-Definitionen für `getSettingDefinitions()`, Position vor Enter. */
export function chatInputSettingDefinitions<K extends string = string>(opts: ChatInputSettingDefinitionsOptions<K>): SettingDefinitionControl<K>[] {
  const s = resolveChatInputSettingStrings(opts.strings);
  return [
    {
      name: s.inputPositionName,
      desc: s.inputPositionDesc,
      control: { type: "dropdown", key: opts.keys.inputPosition, defaultValue: CHAT_INPUT_DEFAULTS.inputPosition, options: { bottom: s.inputPositionBottom, top: s.inputPositionTop } },
    },
    { name: s.enterSendsName, desc: s.enterSendsDesc, control: { type: "toggle", key: opts.keys.enterSends, defaultValue: CHAT_INPUT_DEFAULTS.enterSends } },
  ];
}

export interface ChatInputSettingsOptions<K extends string = string> extends ChatInputSettingDefinitionsOptions<K> {
  /** Der gespeicherte Wert; alles außer `"top"` gilt als unten. */
  inputPosition: unknown;
  /** Der gespeicherte Wert; alles außer `false` gilt als an. */
  enterSends: unknown;
  /** Eine Zeile wurde geändert: Schlüssel des Aufrufers und neuer Wert. Der Aufrufer speichert. */
  onChange: (key: K, value: ChatInputPosition | boolean) => void | Promise<void>;
}

/** Dieselben zwei Zeilen unter `containerEl` (`display()`, Modal, Panel). Gibt die Zeilen zurück (für Tests und `setDisabled` im Plugin). */
export function buildChatInputSettings<K extends string = string>(containerEl: HTMLElement, opts: ChatInputSettingsOptions<K>): { inputPosition: Setting; enterSends: Setting } {
  const s = resolveChatInputSettingStrings(opts.strings);
  const inputPosition = new Setting(containerEl).setName(s.inputPositionName).setDesc(s.inputPositionDesc).addDropdown((d) => {
    d.addOption("bottom", s.inputPositionBottom).addOption("top", s.inputPositionTop)
      .setValue(positionOf(opts.inputPosition))
      .onChange((v) => { void opts.onChange(opts.keys.inputPosition, positionOf(v)); });
  });
  const enterSends = new Setting(containerEl).setName(s.enterSendsName).setDesc(s.enterSendsDesc).addToggle((t) => {
    t.setValue(opts.enterSends !== false).onChange((v) => { void opts.onChange(opts.keys.enterSends, v); });
  });
  return { inputPosition, enterSends };
}
