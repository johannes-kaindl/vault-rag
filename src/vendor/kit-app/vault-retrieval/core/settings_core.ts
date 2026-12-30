// vendored from obsidian-kit@0.172.0, src/apps/vault-retrieval/core/settings_core.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { RequestSettings } from "../../../kit/sampling-profiles";
import { LEGACY_SAMPLING_KEYS } from "./request_profile";
import type { ApplyMode } from "./note_restructurer";
import type { EndpointConfig } from "./endpoint_config";
import { t as uebersetze } from "../../../kit/i18n";
import { VAULT_RETRIEVAL_STRINGS_EN as EN, VAULT_RETRIEVAL_STRINGS_DE as DE } from "../strings";
import { effectivePrompt, isShippedPrompt } from "../../../kit/prompt-override";
import type { EndpointChoice } from "../../../kit/endpoint-source";
import { DEFAULT_LLM_ENDPOINT_URL, functionChoice, sanitizeFunctionChoices, withFunctionChoice, type FunctionChoices } from "../../../kit/llm-settings";
import { canonVaultDir } from "../../../kit/vault-path";
import { readReformatPrompts, type ReformatPrompts } from "./reformat_prompts";

/** Obsidian-freie Settings-Wahrheit: Interface, Defaults, Endpoint-Migration.
 *  Von settings.ts (Plugin-UI) re-exportiert und vom MCP-Server (src/mcp/) direkt
 *  importiert — dieses Modul darf NIE obsidian importieren. */

// Endpunkt-Wahrheit (Struktur, Auth, Modellwahl, Migration) lebt in endpoint_config.ts und wird
// von dort importiert — bewusst NICHT durchgereicht: eine öffentliche Fläche pro Wahrheit.

/** Eine selbst angelegte Umformatier-Funktion: Titel (Knopf/Picker) und Anweisung an das Modell. */
export interface ReformatPreset { id: string; title: string; prompt: string }

export interface VaultRagSettings {
  k: number;
  minSim: number;
  indexDir: string;
  hideIndexFolder: boolean;
  exclude: string[];
  /** `true`, wenn die ausgeschlossenen Pfade verloren sind (mit Standardwerten neu begonnen, oder `exclude` war nicht lesbar). Bis die Person die jetzigen bestätigt, geht keine Notiz an den Endpunkt (`EmbeddingPause`). */
  excludeUnconfirmed: boolean;
  embeddingEndpoints: EndpointConfig[];
  /** Wahl gegenueber dem LLM Endpoint Manager (Endpunkt-ID + Modell); leer = automatisch.
   *  Gilt nur, solange der Manager installiert ist — die lokale Liste bleibt der Rueckfall. */
  embeddingChoice: EndpointChoice;
  showStatusBar: boolean;
  /** Meldung, wenn der Endpunkt für die Suche nicht antwortet oder nicht nutzbar ist. */
  endpointNotices: boolean;
  debounceMs: number;
  /** Pause zwischen den Embedding-Anfragen des Indexers als Vielfaches der Dauer der letzten Anfrage ("0", "0.5", "1", "2"; Vorgabe "1").
   *  Ein geteilter Ollama bedient sein Embedding-Modell mit einem Slot: ohne Pause warten kurze Anfragen anderer Geräte hinter einem Reindex. */
  embedThrottle: string;
  chatEndpoints: EndpointConfig[];
  chatChoice: EndpointChoice;
  chatK: number;
  contextCharBudget: number;
  chatSystemPrompt: string;
  chatInputPosition: "bottom" | "top";
  /** Aufbau der Einstellungsseite (`jump` | `pages` | `single`). */
  settingsLayout: string;
  enterSends: boolean;
  /** Ordner der vergangenen Chats im Vault; leer = `<Plugin-Name>/Chats` (der Speicher prüft ihn, Kit `chat-archive`). */
  chatFolder: string;
  /** Wie viele vergangene Chats bleiben (0 bis 500; 0 = kein Verlauf, Neu fragt dann zurück). Vorgabe 0 (Entscheidung Johannes 2026-11-01), nicht die 50 des Kits. */
  chatKeep: number;
  /** Linkschutz der Chat-Antworten (Kit `domGuard`, Default aus): `obsidian://`-Links behalten ihr Ziel, Bilder aus dem Vault werden gezeigt. */
  allowObsidianLinks: boolean;
  allowLocalImages: boolean;
  smartApplyEnabled: boolean;
  /** Vorlagen-Ordner für Smart Apply. Leer = der Vorlagenordner von Obsidian (Regel „keine Doppelungen“, E10); ein gespeicherter Wert übersteuert ihn. */
  templateDir: string;
  /** Eigene Wahl je Funktion (`smart-apply`: Endpunkt und Modell; `reformat`: Modell). Fehlt der Eintrag, gilt die Wahl des Chats; ohne Manager bleibt der Endpunkt ohne Wirkung. */
  functions?: FunctionChoices;
  /** Budget des PLUGINS fuer Smart Apply (`max_tokens`); das Kit kann es auf die Reserve der
   *  Familie anheben. Die uebrigen Sampling-Werte stehen in `request`. */
  smartApplyMaxTokens: number;
  smartApplyDefaultMode: ApplyMode;
  // Integrator (Spec 2026-09-07, §5)
  /** Eigene LLM-Funktionen der Umformatieren-Leiste (Titel + Anweisung); die eingebauten bleiben fest und stehen nicht hier. */
  reformatPresets: ReformatPreset[];
  /** Eigene Texte für die Grundanweisung und die vier eingebauten Formate; leer = der ausgelieferte Text (`readReformatPrompts`). */
  reformatPrompts: ReformatPrompts;
  /** Vorschau vor dem Einsetzen eines LLM-Ergebnisses beim Umformatieren (Standard an). Aus: ein vollständiges Ergebnis wird direkt eingesetzt; ein abgeschnittenes oder von der Link-Zählung beanstandetes öffnet die Vorschau trotzdem. Die Sofort-Transforms ohne LLM haben nie eine. */
  reformatPreview: boolean;
  integratorEnabled: boolean;
  /** Pfad-Praefixe wie `exclude`. Leer = automatischer Ausloeser aus, nur Kommandos. */
  integratorFolders: string[];
  linkTarget: "section" | "frontmatter";
  /** Wird UNUEBERSETZT in die Notiz geschrieben (dieselbe Grenze wie UEBRIG_HEADING). */
  linkHeading: string;
  linkField: string;
  linkK: number;
  linkMinSim: number;
  mcpEnabled: boolean;
  mcpPort: number;
  mcpToken: string;
  /** Salz der Schlüsselbund-Kennung (`ensureVaultSalt`) und die Kennungen des MCP-Tokens (`adoptLinkedSecret`); keine Geheimnisse. */
  vaultSalt: string;
  mcpTokenSecretId: string;
  mcpTokenPreviousSecretId: string;
  /** Anfrage-Profile (Kit `sampling-profiles`): Ueberschreibungen je Modus × Familie, Denk-Stufe
   *  je Modus, Stufenwahl im Chat. Ersetzt die Regler `chatTemperature`, `suppressThinking`,
   *  `smartApplyTemperature` und `smartApplySuppressThinking`. */
  request: RequestSettings;
}

/**
 * Der Chat-System-Prompt, wie er bis 0.25.0 als Auslieferungs-Default ausgeliefert wurde.
 *
 * Bleibt als Konstante bestehen, obwohl er kein Default mehr ist: Bestandsnutzer haben ihn
 * woertlich in ihrer `data.json` stehen (beim ersten Speichern aus DEFAULT_SETTINGS
 * hineinkopiert), und `effectiveSystemPrompt` erkennt daran, dass es sich um einen
 * uebernommenen Default handelt und NICHT um eine bewusste Anpassung.
 */
export const LEGACY_SYSTEM_PROMPT =
  "Du beantwortest Fragen gegroundet in den bereitgestellten Notizen des Nutzers. " +
  "Wenn die Antwort nicht aus ihnen hervorgeht, sag das offen. Antworte knapp und auf Deutsch.";

/**
 * Der wirksame System-Prompt einer Chat-Anfrage.
 *
 * Warum es diese Funktion gibt und der Default nicht einfach ein anderer Satz ist: ein
 * fertiger Satz in `DEFAULT_SETTINGS` wird auf **Modul-Ebene** ausgewertet — vor
 * `setLang()` im `onload` — und ist damit in einer Sprache eingefroren, egal was der Nutzer
 * eingestellt hat. Genau das war der Fehler: der Default verlangte woertlich „Antworte
 * knapp und auf Deutsch.", und eine englische Oberflaeche bekam auf englische Fragen
 * deutsche Antworten. Dieselbe Regel wie bei `labelKey` und `HubPanel.label`, nur dass der
 * Text hier nicht in die Oberflaeche geht, sondern ins Modell — weshalb ihn weder der
 * Sink-Waechter noch der Modul-Ebenen-Check sehen konnten.
 *
 * Leer (oder der alte deutsche Default) heisst „nicht angepasst" und wird zur ANFRAGEZEIT
 * uebersetzt. Ein eigener Prompt bleibt unangetastet, in jeder Sprache.
 */
/**
 * Einmalige Migration beim Laden: der alte deutsche Default wird geraeumt.
 *
 * Warum zusaetzlich zu `effectiveSystemPrompt`: das Einstellungs-Feld zeigt den
 * GESPEICHERTEN Wert. Bliebe der alte Satz dort stehen, laese ein Bestandsnutzer weiter
 * "Antworte knapp und auf Deutsch." und bekaeme trotzdem englische Antworten — ein
 * sichtbarer Widerspruch, den niemand sich erklaeren koennte. Nach der Migration ist das
 * Feld leer, und leer heisst sichtbar "der Default gilt".
 *
 * Ein selbst geschriebener Prompt bleibt unangetastet: nur eine woertliche ausgelieferte Fassung
 * (Alt-Default oder eine der vier heutigen, `SHIPPED_SYSTEM_PROMPT_VARIANTS`) gilt als uebernommen.
 */
export function migrateSystemPrompt(stored: string): string {
  return isShippedPrompt(stored, SHIPPED_SYSTEM_PROMPT_VARIANTS) ? "" : stored;
}

/** Jeder je ausgelieferte Text des Chat-Prompts: die Altvorgabe und die vier heutigen Fassungen (EN/DE, mit und ohne Kontext). Als `legacy` des Kit-Bausteins
 *  `prompt-override` gilt jede davon als „nicht angepasst“: Wer den mitgelieferten Text ins Feld lädt und stehen lässt oder ihn in einer anderen Sprache
 *  zurückkopiert, friert weder die Sprache noch die Kontext-Fassung ein (Welle 38, Umstieg auf `system-prompt-setting`). */
export const SHIPPED_SYSTEM_PROMPT_VARIANTS: readonly string[] = [...new Set([
  LEGACY_SYSTEM_PROMPT,
  EN["chat.systemPrompt.default"], EN["chat.systemPrompt.defaultNoContext"],
  DE["chat.systemPrompt.default"], DE["chat.systemPrompt.defaultNoContext"],
])];

/** Der ausgelieferte Text in der Oberflächensprache — mit Kontext (der, den das Einstellungsfeld als Platzhalter zeigt) oder ohne. */
export function shippedSystemPrompt(hasContext = true): string {
  return uebersetze(hasContext ? "chat.systemPrompt.default" : "chat.systemPrompt.defaultNoContext");
}

/** Der wirksame Chat-Prompt. Ein selbst geschriebener bleibt in jedem Fall unverändert; der Default richtet sich nach dem
 *  tatsächlich mitgeschickten Kontext (Spec 2026-09-17, E8): nur mit Notizen verspricht er Antworten aus ihnen. */
export function effectiveSystemPrompt(stored: string, hasContext = true): string {
  return effectivePrompt(stored, shippedSystemPrompt(hasContext), SHIPPED_SYSTEM_PROMPT_VARIANTS);
}

/** Prä-0.31-Schlüssel, die `mergeSettings` aus einer alten data.json mitkopiert (Object.assign
 *  kennt keine Schemagrenze). Nach `fillMissingRowModels` (Kit, `main.ts`) gehören sie weg — sonst liefe die
 *  Migration bei JEDEM Start erneut und füllte ein bewusst geleertes Zeilen-Modell still wieder
 *  aus dem Altwert. Gemessen 2026-09-07 am laufenden Plugin. */
export const LEGACY_GLOBAL_MODEL_KEYS = ["embeddingModel", "chatModel"] as const;
export function stripLegacyGlobalModels<T extends object>(settings: T): T {
  const s = settings as Record<string, unknown>;
  for (const k of LEGACY_GLOBAL_MODEL_KEYS) delete s[k];
  return settings;
}

/** Entfernt die vier Alt-Regler aus den geladenen Einstellungen — `mergeSettings` kopiert sie aus
 *  einer alten data.json mit (Object.assign kennt keine Schemagrenze), und nach
 *  `migrateLegacySampling` haengen sie sonst bis zum naechsten Speichern herum. */
export function stripLegacySampling<T extends object>(settings: T): T {
  const s = settings as Record<string, unknown>;
  for (const k of LEGACY_SAMPLING_KEYS) delete s[k];
  return settings;
}

/** Die zwei Einstellungen des Verlaufs nach dem Laden prüfen. `clamp` ist `clampChatKeep` des Kits (liegt in einem Modul mit `obsidian`-Import und kann deshalb nicht
 *  hier stehen): es begrenzt eine Zahl auf 0 bis 500, macht aber aus allem anderen die 50 des Kits. Ein Eintrag, der keine Zahl ist, wird hier die Vorgabe dieses Plugins (0,
 *  Verlauf aus), nie ein stilles „Verlauf an“. Ein Ordner, der kein Text ist, wird leer (= Vorgabeordner). */
export function normalizeChatArchiveSettings(s: VaultRagSettings, clamp: (value: unknown) => number): void {
  s.chatKeep = typeof s.chatKeep === "number" && Number.isFinite(s.chatKeep) ? clamp(s.chatKeep) : 0;
  if (typeof s.chatFolder !== "string") s.chatFolder = "";
}

/** Erlaubte Stufen der Indexer-Pause (Schlüssel der Auswahl, Wert = Faktor). */
export const EMBED_THROTTLE_STEPS: Readonly<Record<string, number>> = { "0": 0, "0.5": 0.5, "1": 1, "2": 2 };

/** Der Faktor der Indexer-Pause. Ein gespeicherter Wert, der keine der vier Stufen ist, gilt als die Vorgabe 1 (nie als „aus“). */
export function embedThrottleFactor(s: Pick<VaultRagSettings, "embedThrottle">): number {
  const key = String(s.embedThrottle);
  return Object.prototype.hasOwnProperty.call(EMBED_THROTTLE_STEPS, key) ? EMBED_THROTTLE_STEPS[key]! : 1;
}

/** Eine gespeicherte Stufe, die keine der vier ist (Schlüssel fehlt, anderer Typ, von Hand geändert), wird die Vorgabe "1"; sonst zeigte die Auswahl einen Wert, der nicht wirkt. */
export function normalizeEmbedThrottle(s: VaultRagSettings): void {
  if (typeof s.embedThrottle !== "string" || !Object.prototype.hasOwnProperty.call(EMBED_THROTTLE_STEPS, s.embedThrottle)) s.embedThrottle = "1";
}

export const DEFAULT_SETTINGS: VaultRagSettings = {
  k: 20,
  minSim: 0.3,
  indexDir: "_vaultrag",
  hideIndexFolder: true,
  exclude: ["Templates/", "Archive/"],
  excludeUnconfirmed: false,
  // `127.0.0.1` aus demselben Grund wie `DEFAULT_LLM_ENDPOINT_URL`. Gespeicherte Adressen schreibt niemand um.
  embeddingEndpoints: [{ url: "http://127.0.0.1:11434", model: "qwen3-embedding:8b" }],
  embeddingChoice: {},
  showStatusBar: true,
  endpointNotices: true,
  debounceMs: 3000,
  embedThrottle: "1",
  chatEndpoints: [{ url: DEFAULT_LLM_ENDPOINT_URL, model: "qwen3" }],
  chatChoice: {},
  chatK: 5,
  contextCharBudget: 12000,
  chatSystemPrompt: "",
  chatInputPosition: "bottom",
  enterSends: true,
  settingsLayout: "jump",
  chatFolder: "",
  chatKeep: 0,
  allowObsidianLinks: false,
  allowLocalImages: false,
  smartApplyEnabled: false,
  templateDir: "",
  smartApplyMaxTokens: 4096,
  smartApplyDefaultMode: "deterministisch",
  reformatPresets: [],
  reformatPrompts: readReformatPrompts(undefined),
  reformatPreview: true,
  integratorEnabled: false,
  integratorFolders: [],
  linkTarget: "section",
  linkHeading: "Verwandte Notizen",
  linkField: "related",
  linkK: 5,
  linkMinSim: 0.5,
  mcpEnabled: false,
  mcpPort: 8123,
  mcpToken: "",
  vaultSalt: "",
  mcpTokenSecretId: "",
  mcpTokenPreviousSecretId: "",
  request: { overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false },
};

/** Vorlagen-Ordner normalisieren: getrimmt, mit Trailing-Slash (leer bleibt leer). */
export function normalizeTemplateDir(input: string): string {
  const trimmed = input.trim();
  if (trimmed === "") return "";
  return trimmed.endsWith("/") ? trimmed : trimmed + "/";
}

/** Der Vorlagenordner, der für Smart Apply gilt: die Übersteuerung, sonst der Ordner von Obsidian (`readTemplatesFolder`), sonst der Ordner „Templates/“ (die frühere Vorgabe: wer in Obsidian
 *  keinen Vorlagenordner eingestellt hat, behält, was bisher galt). Immer mit Schrägstrich am Ende. */
export function effectiveTemplateDir(stored: string, obsidianFolder: string): string {
  const own = normalizeTemplateDir(stored);
  if (own !== "") return own;
  return normalizeTemplateDir(obsidianFolder) || "Templates/";
}

/** Was in `data.json` stehen soll, wenn der Nutzer `typed` einträgt, und beim Laden für den gespeicherten Wert: ein Wert, der dem Ordner von Obsidian gleicht, wird geleert (das Plugin folgt Obsidian; beim Laden war es nur die frühere Vorgabe), alles andere bleibt als Übersteuerung. Ist Obsidians Ordner unbekannt, bleibt jeder Wert stehen. */
export function templateDirToStore(typed: string, obsidianFolder: string): string {
  const norm = normalizeTemplateDir(typed);
  if (norm === "") return "";
  return obsidianFolder !== "" && canonVaultDir(norm) === canonVaultDir(obsidianFolder) ? "" : norm;
}

/** Wie viele Pfade die Ausschlüsse treffen: dieselbe Regel wie beim Indexieren (`mayEmbed`: Präfix, Groß- und Kleinschreibung zählt; leere Einträge zählen nicht, ein leeres Präfix träfe sonst alles).
 *  `paths` sind alle Markdown-Pfade des Tresors, nicht die schon gefilterten des Indexes. */
export function countExcluded(paths: readonly string[], entries: readonly string[]): number {
  const prefixes = entries.map((e) => e.trim()).filter((e) => e !== "");
  if (prefixes.length === 0) return 0;
  let n = 0;
  for (const p of paths) if (prefixes.some((e) => p.startsWith(e))) n++;
  return n;
}

/** Kennungen der Funktionen mit eigener Modellwahl (`VaultRagSettings.functions`). */
export const FUNCTION_SMART_APPLY = "smart-apply";
export const FUNCTION_REFORMAT = "reformat";

/** Die früheren Felder. Sie bleiben in `data.json` als Spiegel von `functions["smart-apply"]` ({@link smartApplyMirror}), solange Geräte
 *  mit älterer Version dieselbe Datei lesen und schreiben. */
type LegacySmartApply = { smartApplyEndpoint?: unknown; smartApplyModel?: unknown };

export function smartApplyMirror(functions: FunctionChoices | undefined): { smartApplyEndpoint: string; smartApplyModel: string } {
  const choice = functionChoice(functions, FUNCTION_SMART_APPLY);
  return { smartApplyEndpoint: choice.endpointId ?? "", smartApplyModel: choice.model ?? "" };
}

/** Liest die Wahl je Funktion. Trägt die Datei eines der früheren Felder, gewinnen sie über `functions["smart-apply"]`: diese Version
 *  schreibt beide immer gleich, ein Unterschied stammt also von einem Gerät mit älterer Version. Im Speicher werden die Altfelder
 *  entfernt. Ändert `settings` an Ort und Stelle. */
export function adoptFunctionChoices(settings: VaultRagSettings): void {
  const legacy = settings as VaultRagSettings & LegacySmartApply;
  let functions = sanitizeFunctionChoices(legacy.functions);
  const { smartApplyEndpoint, smartApplyModel } = legacy;
  if (typeof smartApplyEndpoint === "string" || typeof smartApplyModel === "string") {
    functions = withFunctionChoice(functions, FUNCTION_SMART_APPLY, {
      endpointId: typeof smartApplyEndpoint === "string" ? smartApplyEndpoint : "",
      model: typeof smartApplyModel === "string" ? smartApplyModel : "",
    });
  }
  delete legacy.smartApplyEndpoint;
  delete legacy.smartApplyModel;
  if (functions === undefined) delete legacy.functions;
  else legacy.functions = functions;
}
