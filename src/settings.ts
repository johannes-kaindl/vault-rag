import { App, ButtonComponent, Modal, Notice, Plugin, PluginSettingTab, Setting, setIcon } from "obsidian";
import type { SettingDefinitionItem, SettingDefinitionGroup, SettingDefinitionRender } from "obsidian";
import type { ChatClient } from "./chat_client";
import { resolveCapabilities } from "./capabilities";
import type { LlmConnection } from "./vendor/kit-obsidian/llm-connection";
import { isDotPath } from "./index_dir";
import { normalizeFolder } from "./vendor/kit/folder-hide";
import { confirmAction } from "./vendor/kit-obsidian/confirm";
import { copyToClipboard } from "./vendor/kit-obsidian/clipboard";
import { FolderSuggest } from "./vendor/kit-obsidian/folder-suggest";
import { githubHelpUrls, helpSettingDefinition } from "./vendor/kit-obsidian/help-setting";
import { renderSettingDefinitions, settingBodyHost, refreshSettingsTab } from "./vendor/kit-obsidian/settings_walker";
import { DEFAULT_SETTINGS, type ReformatPreset, normalizeTemplateDir, type VaultRagSettings, SHIPPED_SYSTEM_PROMPT_VARIANTS, shippedSystemPrompt } from "./settings_core";
import { systemPromptSettingDefinition } from "./vendor/kit-obsidian/system-prompt-setting";
import { splitList } from "./vendor/kit/split-list";
import type { EmbeddingConnection } from "./vendor/kit-obsidian/embedding-connection";
import type { EndpointListStrings } from "./vendor/kit-obsidian/endpoint-list";
import { resolveLlmConnectionStrings } from "./vendor/kit-obsidian/llm-connection-strings";
import { resolveModelChoice, type ModelHintKey } from "./vendor/kit/model-choice";
import { renderModelPicker } from "./vendor/kit-obsidian/model-picker";
import { createModelListCache, type ModelListCache } from "./vendor/kit/model-list-cache";
import { MCP_CLIENTS, buildClientSnippet, maskToken, type McpClientId } from "./mcp/client_snippets";
import { describeStartError, type SelfCheckResult, type StartErrorReason } from "./mcp/mcp_diagnostics";
import { getLang, t } from "./vendor/kit/i18n";
import type { StampGapView } from "./stamp_gap";
import { linkSettingDefinitions, resolveLinkSettingsStrings, type LinkSettingKey } from "./vendor/kit-obsidian/link-settings";
import { chatArchiveSettingDefinitions } from "./vendor/kit-obsidian/chat-archive-settings";
import { resolveChatArchiveStrings } from "./vendor/kit/chat-archive-strings";

export { DEFAULT_SETTINGS };
export type { VaultRagSettings };
// Endpunkt-Helfer werden hier NICHT durchgereicht: sie kommen direkt aus `endpoint_config.ts`
// (eine öffentliche Fläche pro Wahrheit).

/** Roter/destruktiver Button, versionssicher: setDestructive() ab Obsidian 1.13, sonst die
 *  mod-warning-DOM-Klasse (kein deprecated setWarning, kein Lint-Warning, roter Look überall).
 *  Der Cast auf einen anonymen Typ nimmt `obsidianmd/no-unsupported-api` die Sicht auf
 *  ButtonComponent.setDestructive (1.13-only). */
export function applyDestructive(b: ButtonComponent): ButtonComponent {
  const bx = b as unknown as { setDestructive?: () => void };
  if (typeof bx.setDestructive === "function") bx.setDestructive();
  else b.buttonEl.addClass("mod-warning");
  return b;
}

type Caps = { vision: string; thinking: { support: string; confidence: string } };

/** Die Plugin-Oberfläche, die der Settings-Tab nutzt — getypt statt `any`. */
export interface VaultRagPluginHost extends Plugin {
  settings: VaultRagSettings;
  /** Embedding-Modell des geladenen Index — genutzt, um das Modell einer Endpunkt-Zeile
   *  gegen den Index abzugleichen (`modelFits` in `buildEndpointList`). Schmaler Getter statt
   *  öffentlichem `index`-Feld: die UI braucht nur diesen String. */
  readonly indexEmbeddingModel: string | undefined;
  /** Die Embedding-Anbindung (Kit): zeichnet den Abschnitt „Embedding-Endpunkte“. */
  readonly emb: EmbeddingConnection;
  chatClient: ChatClient;
  /** Die Chat-Anbindung (Kit `createLlmConnection`): zeichnet die Abschnitte „Endpunkte“ und „Anfrage“. */
  readonly llm: LlmConnection;
  /** Der offene Tab hängt hier die Zeilen ein, die dem aufgelösten Chat-Endpunkt folgen (Modelldetails, Fähigkeiten). */
  chatResolvedHook: (() => void) | null;
  /** Modell, das Chat-Anfragen tatsächlich mitschicken (Zeilen-Modell des aktiven
   *  Endpunkts — seit 0.31.0 die einzige Quelle) — siehe main.ts. */
  chatModelInUse: string;
  activeEmbeddingEndpoint: string | null;
  activeChatEndpoint: string | null;
  embeddingProgress: { isEmbedding: boolean; embeddedNotes: number; pendingNotes: number };
  saveSettings(): Promise<void>;
  refresh(): void;
  refreshSmartApplyRanking(): void;
  /** Die Aufbewahrung der vergangenen Chats hat sich geändert: offene Chat-Fenster zeichnen den Verlauf-Knopf nach. */
  refreshChatArchive(): void;
  refreshReformatTransforms(): void;
  resolveAndReconnectEmbedder(): Promise<void>;
  resolveAndReconnectChat(): Promise<void>;
  embedderReady(): Promise<boolean>;
  setStatusBarVisible(visible: boolean): void;
  embeddingPaused(): boolean;
  setEmbeddingPaused(paused: boolean): void;
  reindexVault(): Promise<void>;
  healVault(): Promise<void>;
  refreshIndexFolderHiding(): void;
  changeIndexDir(newDir: string): Promise<void>;
  listBackups(): Promise<{ name: string; count: number }[]>;
  restoreBackup(name: string): Promise<void>;
  indexHealthReadout(embedded: number, total: number, healthy: boolean, emptyCount?: number, stampGap?: StampGapView): string;
  indexDelta(): { embedded: number; total: number; healthy: boolean; emptyCount: number; stampGap: StampGapView };
  mcpServerRunning(): boolean;
  mcpServerAddress(): string | null;
  restartMcpServer(): Promise<void>;
  ensureMcpToken(): string;
  mcpStartError(): StartErrorReason | null;
  rotateMcpToken(): Promise<void>;
  mcpSelfCheck(): Promise<SelfCheckResult>;
}

export class RestoreBackupModal extends Modal {
  constructor(app: App, private entries: { name: string; count: number }[], private onPick: (name: string) => void) { super(app); }
  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: t("settings.robustness.restoreBackup.name") });
    if (this.entries.length === 0) { contentEl.createEl("p", { text: t("settings.restore.empty") }); return; }
    for (const e of this.entries) {
      const row = new Setting(contentEl).setName(t("settings.recentNoteCount", e.count.toLocaleString())).setDesc(e.name);
      row.addButton(b => applyDestructive(b.setButtonText(t("settings.restore.button"))).onClick(() => { this.close(); this.onPick(e.name); }));
    }
  }
  onClose(): void { this.contentEl.empty(); }
}

/**
 * Settings-Tab. `getSettingDefinitions()` liefert die deklarative Struktur (8 Gruppen); einfache
 * Zeilen sind reine `control`-Definitionen, dynamische Zeilen (Endpoint-Listen, Modell-Dropdowns,
 * Status-Polls, MCP-Sektion) sind `render`-Hatches. Querverweise zwischen Zeilen (Modelldetails↔
 * Budget-Slider, Suppress-Test↔Fähigkeiten) laufen über Render-State-Felder (`lastCaps`,
 * `infoValue`, `capSetting`, `updateBudgetMax`), die render-Hatches beim Zeichnen neu setzen.
 */
/** Rollen-, Status- und Warnungstexte der Embedding-Liste: das Kit-Bündel (dasselbe Vokabular wie
 *  die Chat-Liste). Seit obsidian-kit 0.52.0 trägt es auch die reicheren Statustexte
 *  (`timeout`, `not-an-llm-api`, `unknown` ohne Strich), die hier bis dahin überschrieben waren.
 *  Eine Überschreibung bleibt: der Modell-Guard nennt den Index („skipped-model"), das Kit sagt nur
 *  „Modell passt nicht" (UI-STANDARD §10: die reichere Fassung gewinnt). Sprachneutrale Codes rein,
 *  Text raus; `klartext` des Kits wird nie gelesen. */
export function embeddingListTexts(lang: "en" | "de"): Pick<EndpointListStrings, "statusTooltip" | "role" | "warnings"> {
  const base = resolveLlmConnectionStrings({ lang }).endpointList;
  return {
    statusTooltip: (status) => base.statusTooltip(status),
    role: (role) => (role.kind === "skipped-model" ? t("endpointRole.skippedModel") : base.role(role)),
    warnings: (warnings) => base.warnings(warnings),
  };
}

export class VaultRagSettingTab extends PluginSettingTab {
  private mcpPortRestartTimer: number | null = null;
  private showMcpToken = false;
  private mcpClient: McpClientId = "claude-code";
  private lastCaps: Caps = { vision: "no", thinking: { support: "none", confidence: "no" } };
  private updateBudgetMax: (maxChars: number) => void = () => {};
  private infoValue: HTMLElement | null = null;
  private capSetting: Setting | null = null;
  // Von render-Hatches gestartete Status-Polls (z.B. renderEmbeddingStatus) — Cleanup läuft primär
  // über die von den Hatches zurückgegebene Cleanup-Funktion (render-Cleanup); hide() räumt
  // zusätzlich defensiv alle hier gesammelten Intervalle ab (API garantiert Cleanup beim
  // Fenster-Zerstören nicht).
  private pollIntervals: number[] = [];
  // Cleanup-Funktion des letzten renderSettingDefinitions()-Laufs (Kit-Walker, settings_walker.ts).
  // Ab 1.13 ruft das Framework sie vor dem Zerlegen einer Zeile selbst auf; renderImperative()
  // muss denselben Vertrag einhalten und sie vor jedem Rebuild abräumen (siehe dort).
  private cleanupPrevious: () => void = () => {};
  // Einmal pro Tab-Öffnen (nicht pro Re-Render) Embedder+Chat re-resolven — ersetzt das
  // resolvedOnOpen-Gate aus dem alten display(). getSettingDefinitions() läuft sowohl im
  // nativen Pfad (Framework ruft pro update() erneut auf) als auch im Fallback
  // (renderImperative() pro Rebuild) — das Flag macht in beiden EINMAL pro Öffnen daraus;
  // hide() setzt es zurück, damit das nächste Öffnen wieder re-resolved.
  private resolvedOnOpen = false;
  /** Modell-Listen je Endpunkt (Schlüssel = normalizeEndpoint(url)) samt Generationszähler:
   *  eine Antwort aus einer alten Generation wird verworfen, sonst schriebe eine langsame
   *  Antwort in eine Zeile, die inzwischen einen anderen Endpunkt zeigt.
   *  Überlebt bewusst refreshUi() — der Tab wird bei JEDEM URL-Commit neu gebaut, und
   *  reconnect() pingt dabei jeden Endpunkt (bis 5 s); ohne Cache zöge jedes Tippen an einer
   *  URL sämtliche Modell-Listen erneut. Stirbt in hide().
   *
   *  Kommt seit der Rückadoption aus `vendor/kit/model-list-cache` — jenes Modul IST die
   *  Extraktion genau dieser Felder aus diesem Repo (Kit-Docstring: „Herkunft: vault-rag/
   *  src/settings.ts (loadModelList/invalidateModelList/modelListGeneration, 0.19.x)").
   *  Instanz statt Modul-Singleton: der Cache gehört zur Lebensdauer EINES Settings-Tabs.
   *
   *  Holt die Modell-Liste eines Endpunkts (mit Cache). Sparsam: eine nicht leere Liste
   *  beweist die Erreichbarkeit bereits — nur bei leerer Liste wird zusätzlich geprobt, um
   *  „offline" von „gibt keine Liste heraus" zu trennen. */
  private modelCache: ModelListCache = createModelListCache();

  constructor(app: App, private plugin: VaultRagPluginHost) { super(app, plugin); }

  // ── Deklarative Settings-API (Obsidian 1.13) ────────────────────────────
  // Fundament für die schrittweise Migration von display() auf
  // getSettingDefinitions(): Lese-/Schreibschicht mit Coercion (exclude
  // string↔string[], templateDir-Normalisierung) + Seiteneffekten (refresh,
  // setStatusBarVisible, refreshIndexFolderHiding, refreshSmartApplyRanking).
  getControlValue(key: string): unknown {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    if (key === "exclude") return (s.exclude as string[]).join(", ");
    if (key === "integratorFolders") return (s.integratorFolders as string[]).join(", ");
    if (key === "embeddingPaused") return this.plugin.embeddingPaused();   // Zustand dieses Geräts, nicht data.json
    return s[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    if (key === "embeddingPaused") { this.plugin.setEmbeddingPaused(value === true); return; }   // nicht in data.json
    if (key === "exclude") s.exclude = splitList(value as string);
    else if (key === "integratorFolders") s.integratorFolders = splitList(value as string);
    else if (key === "templateDir") s.templateDir = normalizeTemplateDir(value as string);
    else if (key === "linkField" || key === "linkHeading") {
      const trimmed = (value as string).trim();
      s[key] = trimmed === "" ? (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key] : trimmed;
    }
    else s[key] = value;
    await this.plugin.saveSettings();
    switch (key) {
      case "k": case "minSim": this.plugin.refresh(); break;
      case "showStatusBar": this.plugin.setStatusBarVisible(s.showStatusBar as boolean); break;
      case "hideIndexFolder": this.plugin.refreshIndexFolderHiding(); break;
      case "templateDir": this.plugin.refreshSmartApplyRanking(); break;
    }
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // Hilfe-Zeile (UI-STANDARD §8): ERSTES Element, keine Gruppe. Unter 1.13 ruft der Host display()
    // nie; der Walker-Fallback zeichnet sie darunter von selbst.
    const help = helpSettingDefinition({
      ...githubHelpUrls("vault-rag"),
      texts: {
        name: t("settings.help.name"),
        desc: t("settings.help.desc"),
        openDocs: t("settings.help.openDocs"),
        reportIssue: t("settings.help.reportIssue"),
      },
    });
    return [help, this.searchGroup(), this.embeddingGroup(), this.indexGroup(), this.robustnessGroup(), this.mcpGroup(), this.chatGroup(), this.chatArchiveGroup(), this.linksGroup(), this.reformatGroup(), this.smartApplyGroup(), this.integratorGroup()];
  }

  /** Einmal-pro-Öffnen die aktiven Endpunkte auflösen. An ein echtes Render-Signal (erster
   *  render-Hatch) gehängt statt an getSettingDefinitions() — Letzteres enumeriert die native
   *  1.13-Settings-Suche auch ohne unser Tab anzuzeigen, was das Gate zu früh verbrauchen würde.
   *  Läuft in beiden Pfaden (nativ: Framework ruft den Hatch beim Anzeigen; Fallback: renderImperative). */
  private ensureResolvedOnOpen(): void {
    if (this.resolvedOnOpen) return;
    this.resolvedOnOpen = true;
    // Re-Render NACH Abschluss beider Resolver — sonst zeigt eine Zeile (z.B. Status-Icon +
    // Rollen-Text) noch den Stand von vor dem Resolve, während main.ts activeEmbeddingEndpoint/
    // activeChatEndpoint längst umgeschaltet hat: eine Zeile behauptet "aktiv", während eine
    // andere per Live-Status "verbunden" meldet — genau die Diskrepanz, die die Rollen-Zeile
    // verhindern soll. Kein Loop: resolvedOnOpen ist zu diesem Zeitpunkt bereits true, der
    // Rebuild ruft ensureResolvedOnOpen() erneut auf, das dort sofort returned.
    void Promise.all([
      this.plugin.resolveAndReconnectEmbedder(),
      this.plugin.resolveAndReconnectChat(),
    ]).then(() => this.refreshUi());
  }

  // ── Imperativer Fallback (Obsidian < 1.13) ──────────────────────────────
  // Ab 1.13 ruft der Host getSettingDefinitions() selbst auf und display() wird nie
  // aufgerufen; auf ≤1.12 fehlt getSettingDefinitions als Renderpfad, dort ruft der Host
  // stattdessen display(). renderImperative() liest DIESELBE Struktur und zeichnet sie mit
  // der klassischen Setting-API — eine Wahrheit, kein zweiter Definitionsbaum.
  display(): void { this.renderImperative(); }

  private renderImperative(): void {
    // Vorherigen Durchlauf abräumen, bevor die Zeilen zerlegt werden — sonst laufen z.B. die
    // 2s-Polls von renderEmbeddingStatus bei jedem refreshUi()-Rebuild unbegrenzt weiter (Leak).
    this.cleanupPrevious();
    this.containerEl.empty();
    this.cleanupPrevious = renderSettingDefinitions(
      this.containerEl,
      this.getSettingDefinitions(),
      this,
      this.app,
    );
  }

  /** Re-Render des Tabs. Ab 1.13 exponiert das deklarative Framework update(); auf dem <1.13-Fallback
   *  existiert die Methode nicht → renderImperative() erneut laufen. */
  private refreshUi(): void {
    refreshSettingsTab(this, () => this.renderImperative());
  }

  /** Übersetzt den sprachfreien Hinweis-Schlüssel des Kit-Pickers (i18n Teil 3: das Kit
   *  liefert Codes, wir formulieren). Eine Wahrheit für Endpunkt-Zeilen und Smart-Apply-Feld. */
  private modelHint(key: ModelHintKey): string {
    return key === "unreachable" ? t("modelChoice.hintUnreachable")
         : key === "no-list" ? t("modelChoice.hintNoList")
         : "";
  }

  private searchGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.search.group"), items: [
      { name: t("settings.search.count.name"),
        desc: t("settings.search.count.desc"),
        control: { type: "slider", key: "k", min: 5, max: 50, step: 1,
          displayFormat: (v: number) => String(v) } },
      { name: t("settings.search.minSim.name"),
        desc: t("settings.search.minSim.desc"),
        control: { type: "slider", key: "minSim", min: 0, max: 0.9, step: 0.05,
          displayFormat: (v: number) => `${Math.round(v * 100)} %` } },
      { name: t("settings.search.exclude.name"),
        desc: t("settings.search.exclude.desc"),
        control: { type: "text", key: "exclude", placeholder: "Templates/, Archive/" } },   // i18n-exempt: Pfad-Beispiel, sprachneutral (Ordnernamen)
    ] };
  }

  private embeddingGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.embedding.group"), items: [
      { name: t("settings.embeddingEndpoints.label"), desc: "", render: this.renderEmbeddingEndpoints },
      { name: t("settings.embeddingStatus.name"), desc: "", render: this.renderEmbeddingStatus },
      { name: t("settings.embedding.pause.name"), desc: t("settings.embedding.pause.desc"),
        control: { type: "toggle", key: "embeddingPaused" } },
      { name: t("settings.embedding.debounce.name"), desc: t("settings.embedding.debounce.desc"),
        control: { type: "slider", key: "debounceMs", min: 500, max: 10000, step: 500,
          displayFormat: (v: number) => `${v / 1000} s` } },
      { name: t("settings.embedding.throttle.name"), desc: t("settings.embedding.throttle.desc"),
        control: { type: "dropdown", key: "embedThrottle",
          options: { "0": t("settings.embedding.throttle.off"), "0.5": "0.5 ×", "1": "1 ×", "2": "2 ×" } } },   // i18n-exempt: Faktor-Zahlen, sprachneutral
      { name: t("settings.embedding.statusBar.name"), desc: t("settings.embedding.statusBar.desc"),
        control: { type: "toggle", key: "showStatusBar" } },
    ] };
  }

  private indexGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.index.group"), items: [
      { name: t("settings.indexFolder.name"), desc: "", render: this.renderIndexDir },
      { name: t("settings.index.hideFolder.name"),
        desc: t("settings.index.hideFolder.desc"),
        control: { type: "toggle", key: "hideIndexFolder" } },
    ] };
  }

  /** „Vault neu indizieren" lebt bewusst hier statt in der Index-Sektion (Config): Robustheit
   *  bündelt alle Wiederherstellungs-Aktionen (Zustand, Delta-Heal, Backup, Voll-Reindex) an
   *  einer Stelle — kein zweiter Reindex-Button mehr in „Index". */
  private robustnessGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.robustness.group"), items: [
      { name: t("settings.indexHealth.name"), desc: "", render: this.renderIndexHealth },
      { name: t("settings.robustness.restoreBackup.name"),
        desc: t("settings.robustness.restoreBackup.desc"),
        action: () => { void (async () => {
          new RestoreBackupModal(this.app, await this.plugin.listBackups(), (n) => void this.plugin.restoreBackup(n)).open();
        })(); } },
      { name: t("command.reindexVault"),
        desc: t("settings.robustness.reindex.desc"),
        action: () => {
          void confirmAction(this.app, {
            title: t("settings.robustness.reindexConfirm.title"),
            message: t("settings.robustness.reindexConfirm.message"),
            confirmLabel: t("settings.robustness.reindexConfirm.confirmLabel"),
            cancelLabel: t("settings.robustness.reindexConfirm.cancelLabel"),
          }).then((ok) => { if (ok) void this.plugin.reindexVault(); });
        } },
    ] };
  }

  /** Die MCP-Sektion ist zustandsreich (bedingte Zeilen bei mcpEnabled, Token-Toggle,
   *  Port-Debounce-Restart, Client-Dropdown, Snippet-`<pre>`) — deshalb EIN render-Hatch statt
   *  einzelner Controls, der den kompletten bisherigen buildMcpSection-Body zeichnet. */
  private mcpGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.mcp.group"), items: [
      { name: t("settings.mcp.row.name"), desc: "", render: this.renderMcpSection },
    ] };
  }

  /** Chat-Gruppe: Endpunkte/Modelldetails/Fähigkeiten/Budget bleiben render-Hatches
   *  (Cross-Referenzen über lastCaps/infoValue/capSetting, Budget-Max ans Modell-Fenster
   *  gekoppelt). „Thinking testen“ war ein Button IN der Toggle-Zeile — jetzt eigene
   *  Action-Zeile, das Toggle selbst ist deklarativ. */
  private chatGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.chat.group"), items: [
      { name: t("settings.chatEndpoints.label"), desc: "", render: this.renderChatConnection },
      { name: t("settings.modelDetails.name"), desc: "", render: this.renderModelDetails },
      { name: t("settings.capabilities.name"), desc: "", render: this.renderCapsRow },
      { name: t("settings.chat.contextNotes.name"), desc: t("settings.chat.contextNotes.desc"),
        control: { type: "slider", key: "chatK", min: 0, max: 20, step: 1, displayFormat: (v: number) => (v === 0 ? t("settings.chat.contextNotes.off") : String(v)) } },
      { name: t("settings.chat.contextBudget.name"), desc: "", render: this.renderBudget },
      this.systemPromptRow(),
      { name: t("settings.chat.inputPosition.name"), desc: t("settings.chat.inputPosition.desc"),
        control: { type: "dropdown", key: "chatInputPosition", options: { bottom: t("settings.chat.inputPosition.optionBottom"), top: t("settings.chat.inputPosition.optionTop") } } },
      { name: t("settings.chat.enterSends.name"), desc: t("settings.chat.enterSends.desc"),
        control: { type: "toggle", key: "enterSends" } },
    ] };
  }

  /** Systemprompt-Zeile aus dem Kit (`system-prompt-setting`, UI-STANDARD §8): leer heißt ausgeliefert, Laden, Kopieren, Zurücksetzen über die Zwischenablage.
   *  Als Platzhalter steht der Text mit Kontext in der Oberflächensprache; welcher ausgelieferte Text beim Senden gilt (mit oder ohne Kontext), entscheidet
   *  `effectiveSystemPrompt`. Jede ausgelieferte Fassung gilt als „nicht angepasst“ (`SHIPPED_SYSTEM_PROMPT_VARIANTS`). Die Beschreibung bleibt die eigene:
   *  sie sagt, dass der Notiz-Kontext angehängt wird und die Vorgabe der Sprache folgt (Fachwissen, das der Kit-Text nicht kennt). */
  private systemPromptRow(): SettingDefinitionRender {
    return systemPromptSettingDefinition({
      value: this.plugin.settings.chatSystemPrompt,
      shipped: shippedSystemPrompt(true),
      legacy: SHIPPED_SYSTEM_PROMPT_VARIANTS,
      onChange: async (v) => { this.plugin.settings.chatSystemPrompt = v; await this.plugin.saveSettings(); },
      strings: { lang: getLang(), desc: t("settings.chat.systemPrompt.desc") },
    });
  }

  /** „Vergangene Chats“ (Kit `chat-archive-settings`): Ordner im Vault und Aufbewahrung. Texte und die Prüfung des Ordners kommen aus dem Kit; ein ungültiger Ordner wird nicht
   *  gespeichert. Die Aufbewahrung bestimmt, ob der Verlauf-Knopf des Chat-Fensters da ist (0 = aus, die Vorgabe): die offenen Fenster zeichnen nach. */
  private chatArchiveGroup(): SettingDefinitionGroup {
    return { type: "group", heading: resolveChatArchiveStrings({ lang: getLang() }).settingsHeading, items: chatArchiveSettingDefinitions({
      app: this.app,
      folder: this.plugin.settings.chatFolder,
      keep: this.plugin.settings.chatKeep,
      defaultFolder: `${this.plugin.manifest.name}/Chats`,
      configDir: this.app.vault.configDir,
      strings: { lang: getLang() },
      onChange: async (key, value) => {
        if (key === "folder") this.plugin.settings.chatFolder = String(value);
        else this.plugin.settings.chatKeep = Number(value);
        await this.plugin.saveSettings();
        if (key === "keep") this.plugin.refreshChatArchive();
      },
    }) };
  }

  /** „Links und Bilder in Antworten“ (Kit `link-settings`, UI-STANDARD §8): zwei Schalter, beide aus. Das Chat-Fenster liest sie je Antwort über einen Getter
   *  (`main.ts`, `domGuard`), ein Umlegen wirkt also auf die nächste Antwort ohne Neuaufbau. */
  private linksGroup(): SettingDefinitionGroup {
    const strings = { lang: getLang() };
    return { type: "group", heading: resolveLinkSettingsStrings(strings).heading, items: linkSettingDefinitions({
      allowObsidianLinks: this.plugin.settings.allowObsidianLinks,
      allowLocalImages: this.plugin.settings.allowLocalImages,
      strings,
      onChange: async (key: LinkSettingKey, value: boolean) => { this.plugin.settings[key] = value; await this.plugin.saveSettings(); },
    }) };
  }

  /** Smart-Apply-Gruppe: fast vollständig deklarativ. „Verbindung" ist eine reine Info-Zeile
   *  (kein control/render/action — Smart Apply teilt sich den Chat-Endpoint, kein eigener nötig).
   *  templateDir ist ein natives folder-Control (Vault-Ordner-Suggester); die Trailing-Slash-
   *  Normalisierung passiert bereits in setControlValue (Task 2). Nur das Modell-Dropdown bleibt
   *  ein render-Hatch (Cross-Referenz auf plugin.chatClient, Online/Offline-Fallback). */
  /** Umformatieren: eigene LLM-Funktionen (Titel + Anweisung) neben den eingebauten. */
  private reformatGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.reformat.group"), items: [
      { name: t("settings.reformat.preview.name"), desc: t("settings.reformat.preview.desc"),
        control: { type: "toggle", key: "reformatPreview" } },
      { name: t("settings.reformat.presets.name"), desc: t("settings.reformat.presets.desc"), render: this.renderReformatPresets },
    ] };
  }

  /** render-Hatch: Liste der eigenen Umformatier-Funktionen. Eine Zeile: Titel, Anweisung, Löschen. Jede Eingabe speichert und
   *  baut die Leiste im offenen Hub neu auf; halb ausgefüllte Zeilen werden dort nicht angeboten (`buildTransforms`).
   *  Vorbild: die Preset-Liste in obsidian-transmute (`settings-tab.ts`, Name/Muster/…, eine Zeile je Preset). */
  private renderReformatPresets = (setting: Setting): void => {
    const host = settingBodyHost(setting).createDiv({ cls: "vault-rag-reformat-presets" });
    host.createDiv({ cls: "setting-item-name", text: t("settings.reformat.presets.name") });
    host.createDiv({ cls: "setting-item-description", text: t("settings.reformat.presets.desc") });
    const list = host.createDiv();
    const changed = async (): Promise<void> => { await this.plugin.saveSettings(); this.plugin.refreshReformatTransforms(); };
    const renderRow = (preset: ReformatPreset): void => {
      const row = new Setting(list);
      row.addText(txt => txt.setPlaceholder(t("settings.reformat.presetTitle")).setValue(preset.title)
        .onChange(async (v: string) => { preset.title = v; await changed(); }));
      row.addTextArea(ta => {
        ta.setPlaceholder(t("settings.reformat.presetPrompt")).setValue(preset.prompt)
          .onChange(async (v: string) => { preset.prompt = v; await changed(); });
        ta.inputEl.rows = 3;
      });
      row.addExtraButton(b => b.setIcon("trash").setTooltip(t("settings.reformat.presetDelete")).onClick(async () => {
        this.plugin.settings.reformatPresets = this.plugin.settings.reformatPresets.filter(p => p.id !== preset.id);
        await changed();
        this.refreshUi();
      }));
    };
    for (const p of this.plugin.settings.reformatPresets) renderRow(p);
    new Setting(host).addButton(b => b.setButtonText(t("settings.reformat.presetAdd")).onClick(async () => {
      this.plugin.settings.reformatPresets = [...this.plugin.settings.reformatPresets, { id: `p${Date.now()}-${this.plugin.settings.reformatPresets.length}`, title: "", prompt: "" }];
      await changed();
      this.refreshUi();
    }));
  };

  private smartApplyGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.smartApply.group"), items: [
      { name: t("settings.smartApply.enable.name"),
        desc: t("settings.smartApply.enable.desc"),
        control: { type: "toggle", key: "smartApplyEnabled" } },
      { name: t("settings.smartApply.connection.name"),
        desc: t("settings.smartApply.connection.desc") },
      { name: t("settings.smartApply.templateDir.name"),
        desc: t("settings.smartApply.templateDir.desc"),
        control: { type: "folder", key: "templateDir", placeholder: "Templates/" } },   // i18n-exempt: Pfad-Beispiel, sprachneutral (Ordnername)
      { name: t("settings.smartApplyModel.name"), desc: t("settings.smartApply.modelRow.desc"),
        render: this.renderSmartApplyModel },
      { name: t("settings.smartApply.maxTokens.name"),
        desc: t("settings.smartApply.maxTokens.desc"),
        control: { type: "slider", key: "smartApplyMaxTokens", min: 512, max: 16384, step: 512, displayFormat: (v: number) => String(v) } },
      { name: t("settings.smartApply.defaultMode.name"),
        desc: t("settings.smartApply.defaultMode.desc"),
        control: { type: "dropdown", key: "smartApplyDefaultMode",
          options: { deterministisch: t("settings.smartApply.defaultMode.optionDeterministic"), additiv: t("settings.smartApply.defaultMode.optionAdditive") } } },
    ] };
  }

  /** Integrator-Gruppe: vollstaendig deklarativ. Die beiden Textfelder tragen Werte, die in den
   *  VAULT geschrieben werden — bewusst kein t() auf ihrem Default (Spec §5). */
  private integratorGroup(): SettingDefinitionGroup {
    return { type: "group", heading: t("settings.integrator.group"), items: [
      { name: t("settings.integrator.enable.name"), desc: t("settings.integrator.enable.desc"),
        control: { type: "toggle", key: "integratorEnabled" } },
      { name: t("settings.integrator.folders.name"), desc: t("settings.integrator.folders.desc"),
        control: { type: "text", key: "integratorFolders", placeholder: "Inbox/, Daily/" } },   // i18n-exempt: Pfad-Beispiel
      { name: t("settings.integrator.target.name"), desc: t("settings.integrator.target.desc"),
        control: { type: "dropdown", key: "linkTarget",
          options: { section: t("settings.integrator.target.optionSection"), frontmatter: t("settings.integrator.target.optionFrontmatter") } } },
      { name: t("settings.integrator.heading.name"), desc: t("settings.integrator.heading.desc"),
        control: { type: "text", key: "linkHeading", placeholder: "Verwandte Notizen" } },   // i18n-exempt: Vault-Inhalt
      { name: t("settings.integrator.field.name"), desc: t("settings.integrator.field.desc"),
        control: { type: "text", key: "linkField", placeholder: "related" } },   // i18n-exempt: Frontmatter-Schluessel
      { name: t("settings.integrator.k.name"), desc: t("settings.integrator.k.desc"),
        control: { type: "slider", key: "linkK", min: 1, max: 20, step: 1, displayFormat: (v: number) => String(v) } },
      { name: t("settings.integrator.minSim.name"), desc: t("settings.integrator.minSim.desc"),
        control: { type: "slider", key: "linkMinSim", min: 0, max: 1, step: 0.05, displayFormat: (v: number) => v.toFixed(2) } },
    ] };
  }

  /** render-Hatch: Embedding-Endpunkte. Das Kit zeichnet Quelle (Manager oder lokale Liste mit Schlüsselbund) und Liste in
   *  einem Zug; die Texte sind unsere (Rollen-Text des Modell-Guards nennt den Index), hier bleibt der eigene Host-Container:
   *  `renderSettings` leert ihn beim Neuzeichnen. */
  private renderEmbeddingEndpoints = (setting: Setting): void => {
    this.ensureResolvedOnOpen();
    const host = settingBodyHost(setting).createDiv();
    const embeddingLabel = t("settings.embeddingEndpoints.label");
    this.plugin.emb.renderSettings(host, {
      lang: getLang(),
      listLabel: embeddingLabel,
      listDesc: t("settings.embeddingEndpoints.desc"),
      listPlaceholder: "http://localhost:11434",   // i18n-exempt: URL-Beispiel, sprachneutral
      endpointSource: this.sourceStrings("settings.source.managedDescEmbedding"),
      endpointList: this.endpointStrings(embeddingLabel),
    });
  };

  /** render-Hatch: Embedding-Status-Zeile mit 2s-Poll. Das Intervall wird in pollIntervals
   *  gesammelt und als Cleanup-Funktion zurückgegeben — hide() räumt pollIntervals defensiv ab. */
  private renderEmbeddingStatus = (setting: Setting): (() => void) => {
    const host = settingBodyHost(setting);
    const s = new Setting(host).setName(t("settings.embeddingStatus.name"));
    const val = s.controlEl.createSpan({ cls: "vault-rag-info-value" });
    const dot = val.createSpan({ cls: "vault-rag-conn-dot" });
    const text = val.createSpan();
    let connected: boolean | null = null;
    const render = (): void => {
      dot.toggleClass("is-checking", connected === null);
      dot.toggleClass("is-ok", connected === true);
      dot.toggleClass("is-error", connected === false);
      // Form (Icon) trägt den Status, Farbe nur sekundär — lesbar auch bei Farbsehschwäche (WCAG 1.4.1).
      setIcon(dot, connected === null ? "loader" : connected ? "circle-check" : "circle-x");
      const active = this.plugin.activeEmbeddingEndpoint;
      const conn = connected === null ? t("settings.conn.checking") : connected ? (active ? t("settings.conn.connectedVia", active) : t("settings.conn.connected")) : t("settings.conn.offline");
      const p = this.plugin.embeddingProgress as { isEmbedding: boolean; embeddedNotes: number; pendingNotes: number } | undefined;
      // Nur die eingebettete Zahl hier — der echte Rückstand (fehlende Notizen) lebt als EINE
      // Wahrheit in der Index-Zustand-Zeile (Index-Robustheit). „pending" war die transiente
      // Offline-Queue und kollidierte optisch mit dem Deckungs-Delta.
      const counts = p ? t("settings.conn.embeddedCount", p.embeddedNotes.toLocaleString()) : "";
      const act = p?.isEmbedding ? t("settings.conn.embedding") : "";
      text.setText([conn, act, counts].filter(Boolean).join(" · "));
    };
    render();
    // Status-Poll stützt sich auf dieselbe Reachability-Logik wie main.ts (ping → Re-Resolve → ping).
    void this.plugin.embedderReady().then((ok: boolean) => { connected = ok; render(); });
    const interval = window.setInterval(render, 2000);
    this.pollIntervals.push(interval);
    return () => { window.clearInterval(interval); };
  };

  /** render-Hatch: Index-Ordner-Pfad + „Übernehmen". */
  private renderIndexDir = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const s = new Setting(host);
    let typed = this.plugin.settings.indexDir;
    s.setName(t("settings.indexFolder.name"))
      .setDesc(t("settings.indexFolder.desc"))
      .addText(t => {
        t.setPlaceholder("_vaultrag").setValue(this.plugin.settings.indexDir);   // i18n-exempt: Ordnername-Beispiel, sprachneutral
        t.onChange((v: string) => { typed = v; });
        new FolderSuggest(this.app, t.inputEl).onSelect((path: string) => { typed = path; t.setValue(path); });
      })
      .addButton(b => b.setButtonText(t("settings.button.apply")).onClick(async () => {
        const norm = normalizeFolder(typed);
        if (norm === "" || norm === normalizeFolder(this.plugin.settings.indexDir)) return;
        if (isDotPath(norm)) new Notice(t("settings.indexFolder.dotWarning"));
        b.setButtonText(t("settings.indexFolder.moving")); b.setDisabled(true);
        try {
          await this.plugin.changeIndexDir(norm);
          new Notice(t("settings.indexFolder.moved", norm));
        } finally { b.setButtonText(t("settings.button.apply")); b.setDisabled(false); }
        this.refreshUi();
      }));
  };

  /** render-Hatch: Index-Zustand-Zeile (dynamische Desc via indexHealthReadout +
   *  „Vervollständigen"-Button); indexDelta() wird bei jedem Render/update() frisch geholt. */
  private renderIndexHealth = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const { embedded, total, healthy, emptyCount, stampGap } = this.plugin.indexDelta();
    new Setting(host)
      .setName(t("settings.indexHealth.name"))
      .setDesc(this.plugin.indexHealthReadout(embedded, total, healthy, emptyCount, stampGap))
      .addButton(b => b
        .setButtonText(t("settings.button.complete"))
        .setDisabled(!healthy || embedded >= total)
        .onClick(() => { void this.plugin.healVault(); }));
  };

  /** render-Hatch: komplette MCP-Sektion. Bedingte Zeilen (nur bei mcpEnabled) und der
   *  Client-Snippet-`<pre>`-Block sitzen alle in diesem einen Hatch. */
  private renderMcpSection = (setting: Setting): void => {
    const containerEl = settingBodyHost(setting);
    new Setting(containerEl)
      .setName(t("settings.mcpEnable.name"))
      .setDesc(t("settings.mcpEnable.desc"))
      .addToggle(t => t.setValue(this.plugin.settings.mcpEnabled).onChange(async (v: boolean) => {
        this.plugin.settings.mcpEnabled = v;
        if (v) this.plugin.ensureMcpToken();
        await this.plugin.saveSettings();
        await this.plugin.restartMcpServer();
        this.refreshUi();
      }));

    new Setting(containerEl)
      .setName(t("settings.mcpPort.name"))
      .setDesc(t("settings.mcpPort.desc"))
      .addText(t => t.setPlaceholder("8123").setValue(String(this.plugin.settings.mcpPort))
        .onChange(async (v: string) => {
          const n = parseInt(v, 10);
          if (!Number.isFinite(n) || n < 1 || n > 65535) return;
          this.plugin.settings.mcpPort = n;
          await this.plugin.saveSettings();
          // Debounce (Fix 2): sonst würde jeder Tastendruck einen eigenen Server-Restart
          // auslösen (mirrors scheduleEmbed's Debounce-Idee in main.ts) — Speichern bleibt
          // sofort, nur der Neustart wartet ~800ms auf Tipp-Ruhe.
          if (this.mcpPortRestartTimer !== null) window.clearTimeout(this.mcpPortRestartTimer);
          this.mcpPortRestartTimer = window.setTimeout(() => {
            this.mcpPortRestartTimer = null;
            void this.plugin.restartMcpServer().then(() => this.refreshUi());
          }, 800);
        }));

    const startError = this.plugin.mcpStartError();
    const detail = startError ? describeStartError(startError) : null;
    const status = this.plugin.mcpServerRunning()
      ? t("settings.mcp.running", this.plugin.mcpServerAddress() ?? "")
      : (this.plugin.settings.mcpEnabled ? t("settings.mcp.offWithDetail", detail ?? t("settings.mcp.startFailed")) : t("settings.mcp.off"));
    new Setting(containerEl).setName(t("settings.mcpStatus.name")).setDesc(status);

    if (!this.plugin.settings.mcpEnabled) return;

    const token = this.plugin.settings.mcpToken;

    new Setting(containerEl)
      .setName(t("settings.mcpToken.name"))
      .setDesc(this.showMcpToken ? token : maskToken(token))
      .addButton(b => b.setButtonText(this.showMcpToken ? t("settings.button.hide") : t("settings.button.show"))
        .onClick(() => { this.showMcpToken = !this.showMcpToken; this.refreshUi(); }))
      .addButton(b => applyDestructive(b.setButtonText(t("settings.button.regenerate")))
        .onClick(async () => {
          await this.plugin.rotateMcpToken();
          new Notice(t("settings.mcpToken.regenerated"));
          this.refreshUi();
        }));

    new Setting(containerEl)
      .setName(t("settings.mcpTestConnection.name"))
      .setDesc(t("settings.mcpTestConnection.desc"))
      .addButton(b => b.setButtonText(t("settings.button.testConnection"))
        .onClick(async () => {
          b.setDisabled(true);
          const res = await this.plugin.mcpSelfCheck();
          b.setDisabled(false);
          const msg = res === "ok" ? t("settings.mcp.selfTest.ok")
            : res === "unauthorized" ? t("settings.mcp.selfTest.unauthorized")
            : res === "unreachable" ? t("settings.mcp.selfTest.unreachable")
            : t("settings.mcp.selfTest.badResponse");
          new Notice(t("settings.mcpSelfTest", msg));
        }));

    new Setting(containerEl)
      .setName(t("settings.mcpTools.name"))
      .setDesc(t("settings.mcpTools.desc"));

    const url = this.plugin.mcpServerAddress() ?? `http://127.0.0.1:${this.plugin.settings.mcpPort}/mcp`;

    new Setting(containerEl)
      .setName(t("settings.mcpClientSetup.name"))
      .setDesc(t("settings.mcpClientSetup.desc"))
      .addDropdown(d => {
        for (const c of MCP_CLIENTS) d.addOption(c.id, t(c.labelKey));
        d.setValue(this.mcpClient);
        d.onChange((v: string) => { this.mcpClient = v as McpClientId; this.refreshUi(); });
      })
      .addButton(b => b.setButtonText(t("settings.button.copy"))
        .onClick(() => {
          void copyToClipboard(buildClientSnippet(this.mcpClient, { url, token }), {
            copiedMessage: t("settings.mcpConfigCopied"),
            failedMessage: t("settings.mcpConfigCopyFailed"),
          });
        }));

    const pre = containerEl.createEl("pre", { cls: "vault-rag-mcp-snippet" });
    pre.setText(buildClientSnippet(this.mcpClient, { url, token: maskToken(token) }));
  };

  /** render-Hatch: die Chat-Anbindung. Das Kit zeichnet Quelle (Manager oder lokale Liste mit
   *  Schlüsselbund), Endpunkt-Liste und den Abschnitt „Anfrage“ (alle drei Modi) in einem Zug; die
   *  Texte kommen von dort (`lang`), hier bleibt nur der eigene Host-Container: `renderSettings`
   *  leert ihn beim Neuzeichnen und darf nie den ganzen Tab bekommen. */
  private renderChatConnection = (setting: Setting): void => {
    const host = settingBodyHost(setting).createDiv();
    // Eine Auflösung, die das Kit selbst anstößt (Liste, Wahl), ändert das Modell: die Zeilen darunter folgen ihr.
    this.plugin.chatResolvedHook = () => { this.showInfo(this.plugin.chatModelInUse); this.showCaps(this.plugin.chatModelInUse); };
    this.plugin.llm.renderSettings(host, { lang: getLang() });
  };

  /** Texte des Kit-Bausteins „Endpunkte vom Manager". `managedDesc` unterscheidet sich je Rolle:
   *  beim Embedding steht der Rand dabei, dass ein Modell-Mismatch den Endpunkt nur für die Suche
   *  behält (Task „Kein Endpunkt als aktiv markiert, wenn keiner zum Index-Modell passt"). */
  private sourceStrings(descKey: "settings.source.managedDescEmbedding") {
    return {
      managed: t("settings.source.managed"), managedDesc: t(descKey), openManager: t("settings.source.openManager"),
      pickEndpoint: t("settings.source.pickEndpoint"), automatic: t("settings.source.automatic"), model: t("settings.source.model"),
      importLocal: t("settings.source.importLocal"),
      imported: (r: { added: string[]; merged: string[] }) => t("settings.source.imported", String(r.added.length), String(r.merged.length)),
      importFailed: t("settings.source.importFailed"),
      modelHint: (key: ModelHintKey) => this.modelHint(key),
      savedSuffix: t("modelChoice.savedSuffix"), refreshModels: t("settings.button.fetchModels"),
      saveFailed: t("settings.endpointSaveFailed"),
    };
  }

  /** render-Hatch: Modelldetails-Zeile. Befüllt sich selbst über showInfo() mit dem Modell,
   *  das eine echte Anfrage bekäme (chatModelInUse) — seit 0.31.0 gibt es keine Chat-Modell-
   *  Zeile mehr, die das anstieß; eine Modelländerung in der Endpunkt-Zeile löst über deren
   *  `rerender` einen Neuaufbau aus und damit diesen Hatch. */
  private renderModelDetails = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const s = new Setting(host).setName(t("settings.modelDetails.name"));
    this.infoValue = s.controlEl.createSpan({ cls: "vault-rag-info-value", text: t("settings.loadingPlaceholder") });
    this.showInfo(this.plugin.chatModelInUse);
  };

  private renderCapsRow = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const s = new Setting(host).setName(t("settings.capabilities.name"));
    this.capSetting = s;
    this.renderCaps(s, this.lastCaps);
    this.showCaps(this.plugin.chatModelInUse);
  };

  /** render-Hatch: Kontext-Budget-Slider. Bleibt render-Hatch (nicht deklarativ), weil die
   *  Obergrenze modell-gekoppelt ist: updateBudgetMax() (aufgerufen aus showInfo, sobald das
   *  Modell-Fenster bekannt ist) klemmt Limits/Wert live nach. */
  private renderBudget = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const s = new Setting(host);
    s.setName(t("settings.contextBudget.name", this.plugin.settings.contextCharBudget.toLocaleString()))
      .setDesc(t("settings.contextBudget.desc"))
      .addSlider(sl => {
        // Obsidians `setValue` loest `onChange` aus (am Aufruf-Stack gemessen, 2026-08-04).
        // Ohne diesen Schalter wird jedes programmatische Nachziehen der Obergrenze zu einem
        // Schreibvorgang: Tab oeffnen genuegte, um `data.json` zu schreiben, ohne dass jemand
        // etwas geaendert hatte. Das zementiert einen fehlerhaften Speicherzustand sofort und
        // macht "data.json wurde geschrieben" als Diagnose-Signal wertlos.
        let programmatic = false;
        sl.setLimits(2000, 32000, 1000).setValue(this.plugin.settings.contextCharBudget)          .onChange(async (v: number) => {
            if (programmatic) return;
            this.plugin.settings.contextCharBudget = v;
            s.setName(t("settings.contextBudget.name", v.toLocaleString()));
            await this.plugin.saveSettings();
          });
        // Sobald das Modell-Fenster bekannt ist (showInfo): Slider-Max daran koppeln + Wert klemmen.
        this.updateBudgetMax = (maxChars: number): void => {
          const max = Math.max(8000, Math.round(maxChars / 1000) * 1000);
          sl.setLimits(2000, max, 1000);
          const val = Math.min(this.plugin.settings.contextCharBudget, max);
          programmatic = true;
          try { sl.setValue(val); } finally { programmatic = false; }
          s.setName(t("settings.contextBudget.nameWithMax", val.toLocaleString(), max.toLocaleString()));
          if (val !== this.plugin.settings.contextCharBudget) {
            // Eine echte Klemmung IST eine Aenderung und wird geschrieben — hier bewusst
            // ausserhalb des Schalters, damit der Wert nicht bei jedem Oeffnen zurueckspringt.
            this.plugin.settings.contextCharBudget = val;
            void this.plugin.saveSettings();
          }
        };
      });
  };

  /** render-Hatch: Smart-Apply-Modell. Der leere Wert ist bedeutungstragend (= Modell des
   *  aktiven Chat-Endpunkts), deshalb allowEmpty; das Label der Leer-Option setzt der Host,
   *  das Kit formuliert nicht. */
  private renderSmartApplyModel = (setting: Setting): void => {
    const host = settingBodyHost(setting);
    const s = new Setting(host).setName(t("settings.smartApplyModel.name"))
      .setDesc(t("settings.smartApplyModel.desc"));
    const gen = this.modelCache.generation();
    // Der Cache-Schlüssel ist der Endpunkt, den die Verbindung JETZT auflöst (nicht ein zweites,
    // womöglich veraltetes Feld): die Kit-Liste ändert die Auflösung, ohne uns zu fragen.
    const key = { value: "" };
    void this.plugin.llm.resolve().then((r) => { key.value = r.config?.url ?? ""; return this.modelCache.load(key.value, this.plugin.chatClient); }).then(({ models, reachable }) => {
      if (gen !== this.modelCache.generation()) return;
      const choice = resolveModelChoice({ reachable, models, current: this.plugin.settings.smartApplyModel, allowEmpty: true });
      const emptyLabel = t("settings.smartApplyModel.emptyLabel");
      renderModelPicker({
        setting: s,
        choice: { ...choice, options: choice.options.map(o => o.value === "" ? { ...o, label: emptyLabel } : o) },
        ariaLabel: t("settings.smartApplyModel.name"),
        placeholder: t("settings.smartApplyModel.placeholder"),
        hint: this.modelHint(choice.hintKey),
        savedSuffix: t("modelChoice.savedSuffix"),
        refreshTooltip: t("settings.button.fetchModels"),
        onPick: (v: string) => {
          this.plugin.settings.smartApplyModel = v;
          void this.plugin.saveSettings();
        },
        onRefresh: () => { this.modelCache.invalidate(key.value); this.refreshUi(); },
      });
    });
  };

  hide(): void {
    for (const id of this.pollIntervals) window.clearInterval(id);
    this.pollIntervals = [];
    if (this.mcpPortRestartTimer !== null) { window.clearTimeout(this.mcpPortRestartTimer); this.mcpPortRestartTimer = null; }
    this.cleanupPrevious();
    this.cleanupPrevious = () => {};
    this.resolvedOnOpen = false;
    this.modelCache.clear();
    this.plugin.llm.hideSettings();
    this.plugin.emb.hideSettings();
    this.plugin.chatResolvedHook = null;
    super.hide();
  }

  // ── Helpers ───────────────────────────────────────────────────────────

  /** Die Sprach-Hälfte des Kit-Endpunkt-Editors. Das Kit formuliert nichts selbst (sein
   *  Docstring: „Sprache, Tonfall und Übersetzung gehören dem Consumer") — hier liegt die
   *  Abbildung seiner 22 Textstellen auf unsere i18n-Schlüssel.
   *
   *  `label` ist Parameter und nicht aus `opts` abgeleitet, weil auf diesem Tab ZWEI Listen
   *  stehen (Embedding und Chat): ein gemeinsames Objekt gäbe allen URL-Feldern beider Listen
   *  dasselbe `aria-label`, und ein Screenreader könnte sie nicht auseinanderhalten. Genau
   *  dieser Fall ist im Kit-Vertrag namentlich als unserer dokumentiert.
   *
   *  Drei Stellen sind bewusst KEINE t()-Aufrufe, sondern unsere eigenen Übersetzer für
   *  Kit-Diagnose-Codes (i18n Teil 3 — die vendorten Module liefern Code UND fest deutschen
   *  Klartext; wir nehmen immer den Code): `statusTooltip`, `role`, `warnings`. */
  private endpointStrings(label: string): EndpointListStrings {
    // Texte der Schlüsselzeile (Schlüsselbund-Hook): trägt das Kit-Bündel in EN und DE.
    const kit = resolveLlmConnectionStrings({ lang: getLang() }).endpointList;
    const texts = embeddingListTexts(getLang());
    return {
      secretSaved: kit.secretSaved,
      secretChange: kit.secretChange,
      secretClear: kit.secretClear,
      secretUnavailable: kit.secretUnavailable,
      addPlaceholder: t("settings.endpoint.addPlaceholder"),
      // Platzhalter ist die Kit-Vorgabe (Welle 36): ein längerer Text wird im schmalen Feld abgeschnitten; „leer = lokaler Server“ steht in der Beschreibung der Liste.
      apiKeyPlaceholder: kit.apiKeyPlaceholder,
      modelPlaceholder: t("settings.endpoint.modelPlaceholder"),
      ariaUrl: t("settings.endpointRow.ariaUrl", label),
      ariaAdd: t("settings.endpointRow.ariaAdd", label),
      ariaApiKey: (url: string) => t("settings.endpoint.keyAria", url),
      ariaModel: (url: string) => t("settings.endpoint.modelAria", url),
      // Der Kit-Picker liefert einen sprachfreien Schlüssel statt eines fertigen Satzes —
      // dieselbe Regel, nach der unsere eigenen Diagnose-Funktionen Codes liefern.
      modelHint: (key) => this.modelHint(key),
      savedSuffix: t("modelChoice.savedSuffix"),
      refreshModels: t("settings.button.fetchModels"),
      moveToFront: t("settings.endpoint.moveToFrontTooltip"),
      remove: t("settings.endpoint.removeTooltip"),
      thirdParty: t("settings.endpoint.keyWarning"),
      probing: t("settings.conn.checking"),
      statusTooltip: texts.statusTooltip,
      role: texts.role,
      warnings: texts.warnings,
      presetTooltip: (preset) => t("settings.endpoint.addPreset", preset.url),
      presetLabel: (preset) => `+ ${preset.label}`,
      checkConnection: t("settings.button.checkConnection"),
      saveFailed: t("settings.endpointSaveFailed"),
    };
  }

  /** Capability-Chips (Lucide-Icons) in die controlEl der Fähigkeiten-Zeile. */
  private renderCaps(setting: Setting, c: Caps): void {
    const el = setting.controlEl; el.empty();
    const chip = (icon: string, text: string, dim: boolean): void => {
      const span = el.createSpan({ cls: dim ? "vault-rag-cap is-dim" : "vault-rag-cap" });
      setIcon(span.createSpan({ cls: "vault-rag-cap-icon" }), icon);
      span.createSpan({ text });
    };
    let any = false;
    if (c.vision !== "no") { chip("eye", c.vision === "confirmed" ? "Vision" : "Vision?", c.vision !== "confirmed"); any = true; }
    if (c.thinking.support !== "none") {
      const label = c.thinking.support === "always" ? t("settings.thinking.alwaysOn") : "Thinking";
      chip("brain", c.thinking.confidence === "confirmed" ? label : label + "?", c.thinking.confidence !== "confirmed");
      any = true;
    }
    if (!any) el.setText(t("settings.caps.none"));
  }

  private showInfo(model: string): void {
    // Tolerant gegenüber stale .then nach einem Re-Render (this.infoValue wird pro render-Hatch
    // neu gesetzt): der Null-Guard no-oppt dann; bei gleichem Modell ist der Inhalt idempotent.
    void this.plugin.chatClient?.modelInfo(model).then((info: { contextLength?: number; quantization?: string; state?: string } | null) => {
      if (!this.infoValue) return;
      if (info) {
        const ctx = info.contextLength ? t("settings.modelDetails.maxContext", info.contextLength.toLocaleString()) : "";
        this.infoValue.setText([ctx, info.quantization, info.state].filter(Boolean).join(" · ") || t("settings.caps.loaded"));
        // Budget-Obergrenze ans Modell-Fenster koppeln (~4 Zeichen/Token).
        if (info.contextLength) this.updateBudgetMax(info.contextLength * 4);
      } else {
        this.infoValue.setText(t("settings.caps.noDetails"));
      }
    });
  }

  private showCaps(model: string): void {
    void this.plugin.chatClient?.fetchCapabilities(model).then((meta: Parameters<typeof resolveCapabilities>[0]) => {
      this.lastCaps = resolveCapabilities(meta, model, {});
      if (this.capSetting) this.renderCaps(this.capSetting, this.lastCaps);
    });
  }
}
