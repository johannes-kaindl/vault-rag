// vendored from obsidian-kit@0.173.0, src/apps/vault-retrieval/obsidian/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Modal, Notice, Plugin, PluginSettingTab, Setting, setIcon, PluginManifest, Platform, type TextComponent } from "obsidian";
import { adoptProfileSettingName, applyAdoptProfileSetting, canAdoptProfile, type AdoptProfileOptions } from "../../../kit-obsidian/adopt-profile";
import { errorMessage } from "../../../kit/error-message";
import type { LmStudioDetails } from "../../../kit/model-context";
import type { SettingDefinitionItem, SettingDefinitionRender } from "obsidian";
import type { ChatClient } from "./chat_client";
import type { FamilyId } from "../../../kit/sampling-profiles";
import { guessFromName, mergeCapability, modelTraits, type Capabilities } from "../../../kit/capabilities";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { isDotPath } from "../core/index_dir";
import { normalizeFolder } from "../../../kit/folder-hide";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { copyToClipboard } from "../../../kit-obsidian/clipboard";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import { settingBodyHost, refreshSettingsTab, installUpdateOnShow } from "../../../kit-obsidian/settings_walker";
import { settingsOverviewDefinitions, installSettingsOverviewRefresh, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { namedListSettingDefinition } from "../../../kit-obsidian/named-list-settings";
import { createConnectionTest, type ConnectionTest } from "../../../kit-obsidian/connection-test-setting";
import { folderHideSettingDefinition } from "../../../kit-obsidian/folder-hide";
import { applyNumberSetting, type NumberSettingOptions } from "../../../kit-obsidian/number-setting";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { readTemplatesFolder } from "../../../kit-obsidian/templates-folder";
import { capText } from "../../../kit/text-clip";
import { DEFAULT_SETTINGS, FUNCTION_REFORMAT, FUNCTION_SMART_APPLY, type ReformatPreset, countExcluded, templateDirToStore, type VaultRagSettings, SHIPPED_SYSTEM_PROMPT_VARIANTS, shippedSystemPrompt } from "../core/settings_core";
import { systemPromptSettingDefinition } from "../../../kit-obsidian/system-prompt-setting";
import { SHIPPED_REFORMAT_PROMPTS, type ReformatPromptKey } from "../core/reformat_prompts";
import { LLM_FORMATS } from "../core/reformat_transforms";
import type { EmbeddingConnection } from "../../../kit-obsidian/embedding-connection";
import type { EndpointListStrings } from "../../../kit-obsidian/endpoint-list";
import { resolveLlmConnectionStrings } from "../../../kit-obsidian/llm-connection-strings";
import { resolveModelChoice, type ModelHintKey } from "../../../kit/model-choice";
import { renderModelPicker } from "../../../kit-obsidian/model-picker";
import { functionChoiceStore, renderFunctionModelPicker, renderFunctionModels } from "../../../kit-obsidian/function-models-setting";
import { createModelListCache, type ModelListCache } from "../../../kit/model-list-cache";
import { MCP_CLIENTS, buildClientSnippet, maskToken, type McpClientId } from "../core/mcp/client_snippets";
import { debounced } from "../../../kit/debounce";
import { describeStartError, type SelfCheckResult, type StartErrorReason } from "./mcp/mcp_diagnostics";
import { tokenRotationNotice, type McpTokenRotation } from "../../../kit-obsidian/mcp-host";
import { getLang, t } from "../../../kit/i18n";
import type { StampGapView } from "../core/stamp_gap";
import { linkSettingDefinitions, type LinkSettingKey } from "../../../kit-obsidian/link-settings";
import { chatArchiveSettingDefinitions } from "../../../kit-obsidian/chat-archive-settings";
import { chatInputSettingDefinitions } from "../../../kit-obsidian/chat-input-settings";
import { applyDestructive } from "../../../kit-obsidian/confirm";

export { DEFAULT_SETTINGS };
export type { VaultRagSettings };
// Endpunkt-Helfer werden hier NICHT durchgereicht: sie kommen direkt aus `endpoint_config.ts`
// (eine öffentliche Fläche pro Wahrheit).

/** Platzhalter des Vorlagen-Ordners, wenn Obsidian keinen kennt: der Ordner, der dann gilt (`effectiveTemplateDir`). */
const DEFAULT_TEMPLATE_PLACEHOLDER = "Templates/";   // i18n-exempt: Pfad-Beispiel, sprachneutral (Ordnername)

/** Die Plugin-Oberfläche, die der Settings-Tab nutzt — getypt statt `any`. */
export interface VaultRagPluginHost {
  /** Das Plugin-Objekt: der Tab braucht es für den Konstruktor von `PluginSettingTab`. */
  readonly plugin: Plugin;
  readonly app: App;
  readonly manifest: PluginManifest;
  settings: VaultRagSettings;
  /** Embedding-Modell des geladenen Index — genutzt, um das Modell einer Endpunkt-Zeile
   *  gegen den Index abzugleichen (`modelFits` in `buildEndpointList`). Schmaler Getter statt
   *  öffentlichem `index`-Feld: die UI braucht nur diesen String. */
  readonly indexEmbeddingModel: string | undefined;
  /** Die Embedding-Anbindung (Kit): zeichnet den Abschnitt „Embedding-Endpunkte“. */
  readonly emb: EmbeddingConnection;
  chatClient: ChatClient;
  /** Verbindung, Client und „eigener Endpunkt?“ für Smart Apply (die Modell-Auswahl im Tab lädt die Liste dieses Endpunkts). */
  smartApplyModelChoice(): string;
  setSmartApplyModel(model: string): Promise<void>;
  /** Der gesendete Name des Smart-Apply-Modells (für „Ins Modellprofil übernehmen“); leer, solange keines feststeht. */
  smartApplyModelNames(): string[];
  followChatForSmartApply(): Promise<void>;
  smartApplyUnavailable(reason: string): string;
  smartApplyRoute(): { llm: LlmConnection; client: ChatClient; own: boolean };
  /** Die Chat-Anbindung (Kit `createLlmConnection`): zeichnet die Abschnitte „Endpunkte“ und „Anfrage“. */
  readonly llm: LlmConnection;
  /** Der offene Tab hängt hier die Zeilen ein, die dem aufgelösten Chat-Endpunkt folgen (Modelldetails, Fähigkeiten). */
  chatResolvedHook: (() => void) | null;
  /** Modell, das Chat-Anfragen tatsächlich mitschicken (Zeilen-Modell des aktiven
   *  Endpunkts — seit 0.31.0 die einzige Quelle) — siehe main.ts. */
  chatModelInUse: string;
  /** Familie eines Modells (vom aufgelösten Endpunkt bzw. aus dem Namen), für die Fähigkeits-Chips. */
  familyFor(model: string): FamilyId | null;
  activeEmbeddingEndpoint: string | null;
  activeChatEndpoint: string | null;
  embeddingProgress: { isEmbedding: boolean; embeddedNotes: number; pendingNotes: number };
  saveSettings(): Promise<void>;
  refresh(): void;
  refreshSmartApplyRanking(): void;
  /** Der Standardmodus hat sich geändert: ein offenes Smart Apply ohne eigene Wahl des Nutzers zieht nach. */
  refreshSmartApplyMode(): void;
  /** Die Aufbewahrung der vergangenen Chats hat sich geändert: offene Chat-Fenster zeichnen den Verlauf-Knopf nach. */
  refreshChatArchive(): void;
  refreshReformatTransforms(): void;
  resolveAndReconnectEmbedder(): Promise<void>;
  resolveAndReconnectChat(): Promise<void>;
  embedderAnswers(): Promise<boolean>;
  setStatusBarVisible(visible: boolean): void;
  embeddingPaused(): boolean;
  setEmbeddingPaused(paused: boolean): void;
  reindexVault(): Promise<boolean>;
  healVault(): Promise<void>;
  refreshIndexFolderHiding(): void;
  /** `true`: verlegt und geladen; `false`: nicht, gemeldet ist es schon. Wirft bei einem Fehler der Platte. */
  changeIndexDir(newDir: string): Promise<boolean>;
  listBackups(): Promise<{ name: string; count: number }[]>;
  restoreBackup(name: string): Promise<void>;
  indexHealthReadout(embedded: number, total: number, healthy: boolean, emptyCount?: number, stampGap?: StampGapView): string;
  /** Alle Markdown-Pfade des Vaults (Zählung der Ausschlüsse in den Einstellungen). */
  allMarkdownPaths(): string[];
  indexDelta(): { embedded: number; total: number; healthy: boolean; emptyCount: number; stampGap: StampGapView };
  mcpServerRunning(): boolean;
  mcpServerAddress(): string | null;
  restartMcpServer(opts?: { searchPorts?: boolean }): Promise<void>;
  ensureMcpToken(): string;
  mcpStartError(): StartErrorReason | null;
  rotateMcpToken(): Promise<McpTokenRotation>;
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
 * Settings-Tab. `getSettingDefinitions()` liefert die deklarative Struktur (Bereiche der Kit-Übersicht); einfache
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
  private mcpPortTabOpen = false;
  /** Port-Eingabe: der Neustart wartet auf Tipp-Ruhe. Beim Schließen der Einstellungen läuft er sofort, sonst bliebe der schon gespeicherte Port bis zum nächsten Start ohne Wirkung. */
  private readonly mcpPortRestart = debounced((): void => {
    void this.plugin.restartMcpServer().then(() => { if (this.mcpPortTabOpen) this.refreshUi(); });
  }, 800, window);
  private showMcpToken = false;
  private mcpClient: McpClientId = "claude-code";
  private lastCaps: Capabilities = { vision: "no", thinking: { support: "none", confidence: "no" } };
  private updateBudgetMax: (maxChars: number) => void = () => {};
  private infoValue: HTMLElement | null = null;
  private capSetting: Setting | null = null;
  // Von render-Hatches gestartete Status-Polls (z.B. renderEmbeddingStatus) — Cleanup läuft primär
  // über die von den Hatches zurückgegebene Cleanup-Funktion (render-Cleanup); hide() räumt
  // zusätzlich defensiv alle hier gesammelten Intervalle ab (API garantiert Cleanup beim
  // Fenster-Zerstören nicht).
  private pollIntervals: number[] = [];
  // Einmal pro Tab-Öffnen (nicht pro Re-Render) Embedder+Chat re-resolven: `update()` baut die Zeilen
  // beliebig oft neu, das Flag macht daraus EINMAL pro Öffnen; hide() setzt es zurück.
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

  /** Der Vorlagenordner von Obsidian (Platzhalter des Felds „Vorlagen-Ordner“, E10): beim Anlegen und bei jedem `hide()` neu gelesen, damit eine Änderung in Obsidians eigenen Einstellungen beim nächsten Öffnen da ist. */
  private obsidianTemplates = "";
  /** Selbsttest des MCP-Servers (Kit `createConnectionTest`): einmal je Tab, damit Ergebnis und laufender Test ein `update()` überleben. Ändern sich Port, Schalter oder Token, wird er zurückgesetzt. */
  private readonly mcpTest: ConnectionTest;
  /** Sind Embedding- und Chat-Endpunkt nach dem Öffnen aufgelöst? Vorher zeigt „Verbindung“ keine Warnung (kein Aufleuchten beim Laden). */
  private connectionResolved = false;

  constructor(app: App, private plugin: VaultRagPluginHost) {
    super(app, plugin.plugin);
    // Beim erneuten Zeigen die Definitionen neu lesen (gemessen an 1.15.1: sonst bleibt die alte Liste stehen): der Platzhalter des Vorlagenordners folgt Obsidians Einstellung auch dann, wenn sie zwischen zwei Besuchen geändert wurde.
    installUpdateOnShow(this);
    installSettingsOverviewRefresh(this, () => this.areas(), plugin.plugin);
    this.mcpTest = createConnectionTest({
      lang: getLang(),
      name: t("settings.mcpTestConnection.name"),
      desc: t("settings.mcpTestConnection.desc"),
      test: async () => {
        const res = await this.plugin.mcpSelfCheck();
        return { ok: res === "ok", message: res === "ok" ? t("settings.mcp.selfTest.ok")
          : res === "unauthorized" ? t("settings.mcp.selfTest.unauthorized")
          : res === "unreachable" ? t("settings.mcp.selfTest.unreachable")
          : t("settings.mcp.selfTest.badResponse") };
      },
      // Ein Ergebnis ändert nur die Zeile selbst; die Übersicht liest den Status des Bereichs nicht daraus.
    });
    this.loadObsidianTemplates();
  }

  private loadObsidianTemplates(): void {
    void readTemplatesFolder(this.app).then((folder) => {
      if (folder === this.obsidianTemplates) return;
      this.obsidianTemplates = folder;
      refreshSettingsTab(this);
    });
  }

  // ── Deklarative Settings-API (Obsidian 1.13) ────────────────────────────
  // Lese-/Schreibschicht der Definitionen mit Coercion (templateDir-Normalisierung) + Seiteneffekten (refresh,
  // refreshIndexFolderHiding, refreshSmartApplyRanking, MCP-Neustart). Zeilen mit Eingabefeld speichern und rufen kein `update()`.
  getControlValue(key: string): unknown {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    if (key === "embeddingPaused") return this.plugin.embeddingPaused();   // Zustand dieses Geräts, nicht data.json
    return s[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    if (key === "embeddingPaused") { this.plugin.setEmbeddingPaused(value === true); return; }   // nicht in data.json
    if (key === "mcpEnabled") { await this.setMcpEnabled(value === true); return; }
    // Native Zahl: außerhalb der Grenzen speichert Obsidian nichts; ein Rest wie 7.5 hier nicht.
    const range = key === "k" ? [5, 50] as const : key === "smartApplyMaxTokens" ? [512, 16384] as const : null;
    if (range && (typeof value !== "number" || !Number.isInteger(value) || value < range[0] || value > range[1])) return;
    if (key === "mcpPort") {
      // Native Zahl: außerhalb 1 bis 65535 speichert Obsidian nichts; ein Rest wie 80.5 hier nicht.
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) return;
      s.mcpPort = value;
      await this.plugin.saveSettings();
      this.mcpTest.reset();
      // Sonst löste jeder Tastendruck einen eigenen Server-Neustart aus: Speichern bleibt sofort, nur der Neustart wartet.
      this.mcpPortTabOpen = true;
      this.mcpPortRestart.schedule();
      return;
    }
    // Leer folgt Obsidian; ein Wert, der Obsidians Ordner gleicht, wird nicht gespeichert (Regel „keine Doppelungen“).
    if (key === "templateDir") {
      // Frisch lesen: Obsidians Ordner kann sich seit dem Öffnen geändert haben; ein veralteter Vergleichswert leerte sonst eine Eingabe, die gar nicht dem heutigen Ordner gleicht.
      this.obsidianTemplates = await readTemplatesFolder(this.app);
      s.templateDir = templateDirToStore(value as string, this.obsidianTemplates);
    }
    else if (key === "linkField" || key === "linkHeading") {
      const trimmed = (value as string).trim();
      s[key] = trimmed === "" ? (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key] : trimmed;
    }
    else s[key] = value;
    await this.plugin.saveSettings();
    switch (key) {
      case "k": case "minSim": this.plugin.refresh(); break;
      case "hideIndexFolder": this.plugin.refreshIndexFolderHiding(); break;
      case "templateDir": this.plugin.refreshSmartApplyRanking(); break;
      case "smartApplyDefaultMode": this.plugin.refreshSmartApplyMode(); break;
    }
  }

  /** MCP ein- oder ausschalten: Token bei Bedarf anlegen, speichern, Server neu starten (beim Einschalten darf die Port-Suche den nächsten freien Port nehmen: ein zweiter Vault trägt sonst denselben
   *  Standardport), danach die Seite neu zeichnen, damit die Zeilen des eingeschalteten Servers erscheinen. */
  private async setMcpEnabled(on: boolean): Promise<void> {
    this.plugin.settings.mcpEnabled = on;
    if (on) this.plugin.ensureMcpToken();
    await this.plugin.saveSettings();
    this.mcpTest.reset();
    await this.plugin.restartMcpServer({ searchPorts: on });
    refreshSettingsTab(this);
  }

  /** „Ins Modellprofil übernehmen“: die Antwortlänge von Smart Apply, sobald sie von der Vorgabe abweicht. */
  private adoptOptions(): AdoptProfileOptions {
    return {
      app: this.app,
      lang: getLang(),
      models: () => this.plugin.smartApplyModelNames(),
      values: () => (this.plugin.settings.smartApplyMaxTokens === DEFAULT_SETTINGS.smartApplyMaxTokens ? {} : { maxTokens: this.plugin.settings.smartApplyMaxTokens }),
    };
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({
      help: { repo: "vault-rag", lang: getLang() }, areas: this.areas(), lang: getLang(),
      // Zeile „Aufbau der Einstellungen“ in der Darstellung; ein Wert des Settings Assistant geht vor.
      layout: {
        tab: this,
        value: () => this.plugin.settings.settingsLayout,
        onChange: async (value) => {
          const before = this.plugin.settings.settingsLayout;
          this.plugin.settings.settingsLayout = value;
          // Scheitert das Speichern, gilt weiter der gespeicherte Stand (der Baustein meldet den Fehler und zeichnet neu).
          try { await this.plugin.saveSettings(); } catch (e) { this.plugin.settings.settingsLayout = before; throw e; }
        },
      },
    });
  }

  /** Die Bereiche der Einstellungsseite (UI-STANDARD § 8, Einstellungs-Übersicht): zuerst die Fachbereiche des Plugins, dann fest Ablage, Darstellung, Verbindung, Erweitert. Wird bei jedem Zeichnen
   *  und von der Aktualisierung des Kurzwerts neu gebaut und liest nur. */
  private areas(): SettingsArea[] {
    const s = this.plugin.settings;
    const running = (): boolean => this.plugin.mcpServerRunning();
    return [
      { kind: "fach", name: t("settings.search.group"), desc: t("settings.area.search.desc"), items: this.searchItems() },
      { kind: "fach", name: t("settings.index.group"), desc: t("settings.area.index.desc"), items: this.indexItems(),
        displayValue: () => (this.plugin.embeddingPaused() ? t("settings.area.index.paused") : "") },
      { kind: "fach", name: t("settings.chat.group"), desc: t("settings.area.chat.desc"), items: this.chatItems() },
      { kind: "fach", name: t("settings.reformat.group"), desc: t("settings.area.reformat.desc"), items: this.reformatItems() },
      { kind: "fach", name: t("settings.smartApply.group"), desc: t("settings.area.smartApply.desc"), items: this.smartApplyItems() },
      { kind: "fach", name: t("settings.integrator.group"), desc: t("settings.area.integrator.desc"), items: this.integratorItems() },
      { kind: "fach", name: t("settings.mcp.group"), desc: t("settings.area.mcp.desc"), items: this.mcpItems(),
        // Am Mobilgerät startet der Server nie (`doStartMcpServer`): „läuft nicht“ ist dort kein Startfehler.
        displayValue: () => (running() ? this.plugin.mcpServerAddress() ?? "" : !s.mcpEnabled ? t("settings.mcp.off") : t(Platform.isMobile ? "settings.mcp.desktopOnly" : "settings.mcp.startFailed")),
        status: () => (s.mcpEnabled && !running() && !Platform.isMobile ? "warning" : null) },
      { kind: "storage", items: this.storageItems() },
      { kind: "appearance", items: this.appearanceItems() },
      { kind: "connection", items: this.connectionItems(),
        // Die Übersicht liest `status` beim Zeichnen: das ist das erste echte Signal, dass die Seite offen ist; die Auflösung der aktiven Endpunkte läuft hier an, nicht erst auf der Unterseite „Verbindung“.
        status: () => { this.ensureResolvedOnOpen(); return this.connectionResolved && this.plugin.activeEmbeddingEndpoint === null ? "warning" : null; } },
      { kind: "advanced", items: this.advancedItems() },
    ];
  }

  /** Einmal-pro-Öffnen die aktiven Endpunkte auflösen. An ein echtes Render-Signal (erster
   *  render-Hatch) gehängt statt an getSettingDefinitions() — Letzteres enumeriert die native
   *  Settings-Suche auch ohne unser Tab anzuzeigen, was das Gate zu früh verbrauchen würde. */
  private ensureResolvedOnOpen(): void {
    if (this.resolvedOnOpen) return;
    this.resolvedOnOpen = true;
    // Re-Render NACH Abschluss beider Resolver — sonst zeigt eine Zeile (z.B. Status-Icon +
    // Rollen-Text) noch den Stand von vor dem Resolve, während main.ts activeEmbeddingEndpoint/
    // activeChatEndpoint längst umgeschaltet hat: eine Zeile behauptet "aktiv", während eine
    // andere per Live-Status "verbunden" meldet — genau die Diskrepanz, die die Rollen-Zeile
    // verhindern soll. Kein Loop: resolvedOnOpen ist zu diesem Zeitpunkt bereits true, der
    // Neuaufbau ruft ensureResolvedOnOpen() erneut auf, das dort sofort returned.
    void Promise.all([
      this.plugin.resolveAndReconnectEmbedder(),
      this.plugin.resolveAndReconnectChat(),
    ]).then(() => { this.connectionResolved = true; this.refreshUi(); });
  }

  /** Neuzeichnen des Tabs (Hatches laufen neu, ihr Cleanup vorher). */
  private refreshUi(): void {
    this.update();
  }

  /** Übersetzt den sprachfreien Hinweis-Schlüssel des Kit-Pickers (i18n Teil 3: das Kit
   *  liefert Codes, wir formulieren). Eine Wahrheit für Endpunkt-Zeilen und Smart-Apply-Feld. */
  private modelHint(key: ModelHintKey): string {
    return key === "unreachable" ? t("modelChoice.hintUnreachable")
         : key === "no-list" ? t("modelChoice.hintNoList")
         : "";
  }

  /** Suche: Trefferzahl, Mindest-Ähnlichkeit und die Ausschlüsse als Zeilenliste (Kit `line-list-setting`, K1): ein Pfad je Zeile, dazu „trifft derzeit N“ nach derselben Regel wie beim Indexieren. */
  private searchItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.search.count.name"),
        desc: t("settings.search.count.desc"),
        control: { type: "number", key: "k", min: 5, max: 50, step: 1, defaultValue: DEFAULT_SETTINGS.k } },
      { name: t("settings.search.minSim.name"),
        desc: t("settings.search.minSim.desc"),
        control: { type: "slider", key: "minSim", min: 0, max: 0.9, step: 0.05,
          displayFormat: (v: number) => `${Math.round(v * 100)}\u00a0%` } },
      lineListSettingDefinition({
        id: "exclude", name: t("settings.search.exclude.name"), desc: t("settings.search.exclude.desc"),
        value: () => this.plugin.settings.exclude.join("\n"),
        onChange: async (_text, entries) => { this.plugin.settings.exclude = entries; await this.plugin.saveSettings(); },
        countMatches: (entries) => countExcluded(this.plugin.allMarkdownPaths(), entries),
        placeholder: "Templates/\nArchive/",   // i18n-exempt: Pfad-Beispiel, sprachneutral (Ordnernamen)
        lang: getLang(),
      }),
    ];
  }

  /** Index: Pause, Zustand und die Wiederherstellungs-Aktionen an einer Stelle (Zustand, Delta-Heal, Backup, Voll-Reindex). „Vault neu indizieren“ lebt bewusst hier statt bei den Ordnern: Robustheit
   *  bündelt alle Wiederherstellungs-Aktionen — kein zweiter Reindex-Knopf. */
  private indexItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.embedding.pause.name"), desc: t("settings.embedding.pause.desc"),
        control: { type: "toggle", key: "embeddingPaused" } },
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
    ];
  }

  /** Ablage: der Index-Ordner mit „Übernehmen“ (er verschiebt den Index) und die Kit-Zeile „Ordner im Datei-Explorer ausblenden“ (D6; Schlüssel und Vorgabe an: den Index-Ordner verwaltet das Plugin). */
  private storageItems(): SettingDefinitionItem[] {
    const lang = getLang();
    return [
      { name: t("settings.indexFolder.name"), desc: "", render: this.renderIndexDir },
      folderHideSettingDefinition({ key: "hideIndexFolder", defaultValue: DEFAULT_SETTINGS.hideIndexFolder, folder: lang === "de" ? "Index-Ordner" : "index folder", path: this.plugin.settings.indexDir, lang }),
    ];
  }

  /** Darstellung: die Statusleiste über den Kit-Eintrag (D3), der Schalter ruft `setStatusBarVisible`; dazu die Meldung bei Ausfall des Endpunkts. */
  private appearanceItems(): SettingDefinitionItem[] {
    return [
      statusBarSettingDefinition({
        value: this.plugin.settings.showStatusBar,
        onChange: async (on) => { this.plugin.settings.showStatusBar = on; await this.plugin.saveSettings(); this.plugin.setStatusBarVisible(on); },
        strings: { lang: getLang() },
      }),
      { name: t("settings.endpointNotices.name"), desc: t("settings.endpointNotices.desc"), control: { type: "toggle", key: "endpointNotices" } },
    ];
  }

  /** Verbindung: Embedding- und Chat-Anbindung des Kits (Endpunkte, Anfrage), die Statuszeile und was der aufgelöste Chat-Endpunkt hergibt. Die Zeilen sind render-Hatches (Cross-Referenzen über
   *  `lastCaps`, `infoValue`, `capSetting`, `updateBudgetMax`). */
  private connectionItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.embeddingEndpoints.label"), desc: "", render: this.renderEmbeddingEndpoints },
      { name: t("settings.embeddingStatus.name"), desc: "", render: this.renderEmbeddingStatus },
      { name: t("settings.chatEndpoints.label"), desc: "", render: this.renderChatConnection },
      { name: t("settings.functionModels.name"), desc: t("settings.functionModels.desc"), render: this.renderFunctionModelGroup },
      { name: t("settings.modelDetails.name"), desc: "", render: this.renderModelDetails },
      { name: t("settings.capabilities.name"), desc: "", render: this.renderCapsRow },
    ];
  }

  /** Erweitert: Takt des Embeddings (Tipp-Ruhe vor dem Einbetten, Pause zwischen den Anfragen), selten gebraucht. */
  private advancedItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.embedding.debounce.name"), desc: t("settings.embedding.debounce.desc"),
        control: { type: "slider", key: "debounceMs", min: 500, max: 10000, step: 500,
          displayFormat: (v: number) => `${v / 1000} s` } },
      { name: t("settings.embedding.throttle.name"), desc: t("settings.embedding.throttle.desc"),
        control: { type: "dropdown", key: "embedThrottle",
          options: { "0": t("settings.embedding.throttle.off"), "0.5": "0.5 ×", "1": "1 ×", "2": "2 ×" } } },   // i18n-exempt: Faktor-Zahlen, sprachneutral
    ];
  }

  /** MCP-Server (Fachbereich): Schalter und Port sind native Zeilen, Status, Token, Client-Setup und Schnipsel Hatches. Die Zeilen des eingeschalteten Servers sind nur dann sichtbar; den Selbsttest trägt der
   *  Kit-Baustein `createConnectionTest` (Ergebnis als Status-Indikator, K4). */
  private mcpItems(): SettingDefinitionItem[] {
    const on = (): boolean => this.plugin.settings.mcpEnabled;
    return [
      { name: t("settings.mcpEnable.name"), desc: t("settings.mcpEnable.desc"), control: { type: "toggle", key: "mcpEnabled" } },
      { name: t("settings.mcpPort.name"), desc: t("settings.mcpPort.desc"),
        control: { type: "number", key: "mcpPort", min: 1, max: 65535, step: 1, defaultValue: DEFAULT_SETTINGS.mcpPort, placeholder: String(DEFAULT_SETTINGS.mcpPort) } },
      { name: t("settings.mcpStatus.name"), desc: "", render: this.renderMcpStatus },
      { name: t("settings.mcpToken.name"), desc: "", visible: on, render: this.renderMcpToken },
      { ...this.mcpTest.definition(), visible: on },
      { name: t("settings.mcpTools.name"), desc: t("settings.mcpTools.desc"), visible: on },
      { name: t("settings.mcpClientSetup.name"), desc: t("settings.mcpClientSetup.desc"), visible: on, render: this.renderMcpClient },
      { name: "", searchable: false, visible: on, render: this.renderMcpSnippet },
    ];
  }

  /** Chat: Kontext (Notizen, Budget), Systemprompt, Eingabe, vergangene Chats und Links. Endpunkt, Modelldetails und Fähigkeiten stehen unter Verbindung; das Budget koppelt sich selbst ans Modell-Fenster. */
  private chatItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.chat.contextNotes.name"), desc: t("settings.chat.contextNotes.desc"),
        control: { type: "slider", key: "chatK", min: 0, max: 20, step: 1, displayFormat: (v: number) => (v === 0 ? t("settings.chat.contextNotes.off") : String(v)) } },
      { name: t("settings.chat.contextBudget.name"), desc: "", render: this.renderBudget },
      this.systemPromptRow(),
      // Position der Eingabe und „Enter sendet“: die Zeilen des Kits (Chat-Kanon, Welle 42); die Schlüssel bleiben die gespeicherten.
      ...chatInputSettingDefinitions({ keys: { inputPosition: "chatInputPosition", enterSends: "enterSends" }, strings: { lang: getLang() } }),
      ...this.chatArchiveItems(),
      ...this.linksItems(),
    ];
  }

  /** Systemprompt-Zeile aus dem Kit (`system-prompt-setting`, UI-STANDARD §8): leer heißt ausgeliefert, Laden, Kopieren, Zurücksetzen über die Zwischenablage.
   *  Als Platzhalter steht der Text mit Kontext in der Oberflächensprache; welcher ausgelieferte Text beim Senden gilt (mit oder ohne Kontext), entscheidet
   *  `effectiveSystemPrompt`. Jede ausgelieferte Fassung gilt als „nicht angepasst“ (`SHIPPED_SYSTEM_PROMPT_VARIANTS`). Die Beschreibung bleibt die eigene:
   *  sie sagt, dass der Notiz-Kontext angehängt wird und die Vorgabe der Sprache folgt (Fachwissen, das der Kit-Text nicht kennt). */
  private systemPromptRow(): SettingDefinitionRender {
    return systemPromptSettingDefinition(() => ({
      value: this.plugin.settings.chatSystemPrompt,
      shipped: shippedSystemPrompt(true),
      legacy: SHIPPED_SYSTEM_PROMPT_VARIANTS,
      onChange: async (v) => { this.plugin.settings.chatSystemPrompt = v; await this.plugin.saveSettings(); },
      strings: { lang: getLang(), desc: t("settings.chat.systemPrompt.desc") },
    }));
  }

  /** „Vergangene Chats“ (Kit `chat-archive-settings`): Ordner im Vault und Aufbewahrung. Texte und die Prüfung des Ordners kommen aus dem Kit; ein ungültiger Ordner wird nicht
   *  gespeichert. Die Aufbewahrung bestimmt, ob der Verlauf-Knopf des Chat-Fensters da ist (0 = aus, die Vorgabe): die offenen Fenster zeichnen nach. */
  private chatArchiveItems(): SettingDefinitionItem[] {
    return chatArchiveSettingDefinitions({
      app: this.app,
      folder: () => this.plugin.settings.chatFolder,
      keep: () => this.plugin.settings.chatKeep,
      defaultFolder: `${this.plugin.manifest.name}/Chats`,
      configDir: this.app.vault.configDir,
      strings: { lang: getLang() },
      onChange: async (key, value) => {
        if (key === "folder") this.plugin.settings.chatFolder = String(value);
        else this.plugin.settings.chatKeep = Number(value);
        await this.plugin.saveSettings();
        if (key === "keep") this.plugin.refreshChatArchive();
      },
    });
  }

  /** „Links und Bilder in Antworten“ (Kit `link-settings`, UI-STANDARD §8): zwei Schalter, beide aus. Das Chat-Fenster liest sie je Antwort über einen Getter
   *  (`main.ts`, `domGuard`), ein Umlegen wirkt also auf die nächste Antwort ohne Neuaufbau. */
  private linksItems(): SettingDefinitionItem[] {
    return linkSettingDefinitions({
      allowObsidianLinks: () => this.plugin.settings.allowObsidianLinks,
      allowLocalImages: () => this.plugin.settings.allowLocalImages,
      strings: { lang: getLang() },
      onChange: async (key: LinkSettingKey, value: boolean) => { this.plugin.settings[key] = value; await this.plugin.saveSettings(); },
    });
  }

  /** Umformatieren: die Vorschau, die Prompts der eingebauten Funktionen (eigene Seite) und die eigenen LLM-Funktionen (Titel + Anweisung) als Listen-Editor des Kits (K6): eine Zeile je Funktion, Bearbeiten im Fenster; beide Felder sind Pflicht (eine halb
   *  ausgefüllte Funktion wird nie angeboten, `buildTransforms`). Jede Änderung baut die Leiste im offenen Hub neu auf. */
  private reformatItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.reformat.preview.name"), desc: t("settings.reformat.preview.desc"),
        control: { type: "toggle", key: "reformatPreview" } },
      { type: "page", name: t("settings.reformat.prompts.name"), desc: t("settings.reformat.prompts.desc"), items: [
        this.reformatPromptRow("base", { name: t("settings.reformat.prompts.base.name"), desc: t("settings.reformat.prompts.base.desc") }),
        ...LLM_FORMATS.map(({ format, labelKey }) => this.reformatPromptRow(format, { name: t(labelKey) })),
      ] },
      { name: t("settings.reformat.presets.name"), desc: t("settings.reformat.presets.desc") },
      namedListSettingDefinition<ReformatPreset>({
        app: this.app,
        items: () => this.plugin.settings.reformatPresets,   // live: ein offenes Fenster überlebt das Neueinlesen der Einstellungen
        onChange: async (list) => { this.plugin.settings.reformatPresets = list; await this.plugin.saveSettings(); this.plugin.refreshReformatTransforms(); },
        update: () => refreshSettingsTab(this),
        name: (p) => p.title.trim(),
        summary: (p) => capText(p.prompt.replace(/\s+/g, " ").trim(), 90),
        fields: [
          { type: "text", key: "title", label: t("settings.reformat.presetTitle"), required: true },
          { type: "textarea", key: "prompt", label: t("settings.reformat.presetPrompt"), required: true, rows: 6 },
        ],
        createItem: () => ({ id: crypto.randomUUID(), title: "", prompt: "" }),
        idOf: (p) => p.id,
        lang: getLang(),
      }),
    ];
  }

  /** Ein eigener Text wirkt ab dem nächsten Umformatieren, auch in der offenen Leiste (`buildTransforms` liest ihn je Lauf). */
  private reformatPromptRow(key: ReformatPromptKey, strings: { name: string; desc?: string }): SettingDefinitionRender {
    return systemPromptSettingDefinition(() => ({
      value: this.plugin.settings.reformatPrompts[key],
      shipped: SHIPPED_REFORMAT_PROMPTS[key],
      onChange: async (v) => {
        this.plugin.settings.reformatPrompts = { ...this.plugin.settings.reformatPrompts, [key]: v };
        await this.plugin.saveSettings();
      },
      rows: 5,
      strings: { lang: getLang(), ...strings },
    }));
  }

  /** Smart Apply: der Vorlagen-Ordner ist ein natives folder-Control (Vault-Ordner-Suggester); leer folgt Obsidians Vorlagenordner, der als Platzhalter steht (E10). Nur das Modell-Dropdown bleibt ein
   *  render-Hatch (Cross-Referenz auf plugin.chatClient, Online/Offline-Fallback). „Verbindung“ ist eine reine Info-Zeile (Smart Apply teilt sich den Chat-Endpunkt, kein eigener nötig). */
  private smartApplyItems(): SettingDefinitionItem[] {
    this.loadObsidianTemplates();   // bei jedem Neuaufbau nachlesen; ein weiterer folgt nur, wenn sich Obsidians Ordner geändert hat
    return [
      { name: t("settings.smartApply.enable.name"),
        desc: t("settings.smartApply.enable.desc"),
        control: { type: "toggle", key: "smartApplyEnabled" } },
      { name: t("settings.smartApply.connection.name"),
        desc: t("settings.smartApply.connection.desc") },
      { name: t("settings.smartApply.templateDir.name"),
        desc: t("settings.smartApply.templateDir.desc"),
        control: { type: "folder", key: "templateDir", placeholder: this.obsidianTemplates || DEFAULT_TEMPLATE_PLACEHOLDER } },
      { name: t("settings.smartApply.maxTokens.name"),
        desc: t("settings.smartApply.maxTokens.desc"),
        control: { type: "number", key: "smartApplyMaxTokens", min: 512, max: 16384, step: 512, defaultValue: DEFAULT_SETTINGS.smartApplyMaxTokens } },
      { name: adoptProfileSettingName(getLang()),
        visible: () => canAdoptProfile(this.adoptOptions()),
        render: (setting: Setting) => { applyAdoptProfileSetting(setting, this.adoptOptions()); } },
      { name: t("settings.smartApply.defaultMode.name"),
        desc: t("settings.smartApply.defaultMode.desc"),
        control: { type: "dropdown", key: "smartApplyDefaultMode",
          options: { deterministisch: t("settings.smartApply.defaultMode.optionDeterministic"), additiv: t("settings.smartApply.defaultMode.optionAdditive") } } },
    ];
  }

  /** Integrator: vollständig deklarativ. Die Ordner sind eine Zeilenliste (K1). Die Textfelder tragen Werte, die in den VAULT geschrieben werden — bewusst kein t() auf ihrem Default (Spec §5). */
  private integratorItems(): SettingDefinitionItem[] {
    return [
      { name: t("settings.integrator.enable.name"), desc: t("settings.integrator.enable.desc"),
        control: { type: "toggle", key: "integratorEnabled" } },
      lineListSettingDefinition({
        id: "integratorFolders", name: t("settings.integrator.folders.name"), desc: t("settings.integrator.folders.desc"),
        value: () => this.plugin.settings.integratorFolders.join("\n"),
        onChange: async (_text, entries) => { this.plugin.settings.integratorFolders = entries; await this.plugin.saveSettings(); },
        placeholder: "Inbox/\nDaily/",   // i18n-exempt: Pfad-Beispiel
        lang: getLang(),
      }),
      { name: t("settings.integrator.target.name"), desc: t("settings.integrator.target.desc"),
        control: { type: "dropdown", key: "linkTarget",
          options: { section: t("settings.integrator.target.optionSection"), frontmatter: t("settings.integrator.target.optionFrontmatter") } } },
      { name: t("settings.integrator.heading.name"), desc: t("settings.integrator.heading.desc"),
        control: { type: "text", key: "linkHeading", placeholder: getLang() === "de" ? "Verwandte Notizen" : "Related notes" } },   // i18n-exempt: Vault-Inhalt
      { name: t("settings.integrator.field.name"), desc: t("settings.integrator.field.desc"),
        control: { type: "text", key: "linkField", placeholder: "related" } },   // i18n-exempt: Frontmatter-Schluessel
      { name: t("settings.integrator.k.name"), desc: t("settings.integrator.k.desc"),
        control: { type: "slider", key: "linkK", min: 1, max: 20, step: 1, displayFormat: (v: number) => String(v) } },
      { name: t("settings.integrator.minSim.name"), desc: t("settings.integrator.minSim.desc"),
        control: { type: "slider", key: "linkMinSim", min: 0, max: 1, step: 0.05, displayFormat: (v: number) => v.toFixed(2) } },
    ];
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
      listPlaceholder: "http://127.0.0.1:11434",   // i18n-exempt: URL-Beispiel, sprachneutral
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
    void this.plugin.embedderAnswers().then((ok: boolean) => { connected = ok; render(); });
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
          if (await this.plugin.changeIndexDir(norm)) new Notice(t("settings.indexFolder.moved", norm));
        } catch (e) {
          console.warn("vault-retrieval: Index-Ordner nicht verlegt", e);
          new Notice(t("settings.indexFolder.failed", norm, errorMessage(e), this.plugin.settings.indexDir), 10000);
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

  /** render-Hatch: Zustand des MCP-Servers (läuft, aus, Startfehler mit Grund) und bei belegtem Port „Nächsten freien Port nehmen“. */
  private renderMcpStatus = (setting: Setting): void => {
    const startError = this.plugin.mcpStartError();
    const detail = startError ? describeStartError(startError) : null;
    const status = this.plugin.mcpServerRunning()
      ? t("settings.mcp.running", this.plugin.mcpServerAddress() ?? "")
      : !this.plugin.settings.mcpEnabled ? t("settings.mcp.off")
      : Platform.isMobile ? t("settings.mcp.desktopOnlyDetail") : t("settings.mcp.offWithDetail", detail ?? t("settings.mcp.startFailed"));
    setting.setName(t("settings.mcpStatus.name")).setDesc(status);
    if (!this.plugin.mcpServerRunning() && startError?.kind === "port-in-use") {
      setting.addButton(b => b.setButtonText(t("settings.button.nextFreePort"))
        .onClick(async () => {
          b.setDisabled(true);
          await this.plugin.restartMcpServer({ searchPorts: true });
          this.mcpTest.reset();
          refreshSettingsTab(this);
        }));
    }
  };

  /** render-Hatch: Token (maskiert, Zeigen/Verbergen, Neu erzeugen). Ein neuer Token macht das Ergebnis des Selbsttests ungültig. */
  private renderMcpToken = (setting: Setting): void => {
    const token = this.plugin.settings.mcpToken;
    setting.setName(t("settings.mcpToken.name"))
      .setDesc(this.showMcpToken ? token : maskToken(token))
      .addButton(b => b.setButtonText(this.showMcpToken ? t("settings.button.hide") : t("settings.button.show"))
        .onClick(() => { this.showMcpToken = !this.showMcpToken; this.refreshUi(); }))
      .addButton(b => applyDestructive(b.setButtonText(t("settings.button.regenerate")))
        .onClick(async () => {
          const rotation = await this.plugin.rotateMcpToken();
          new Notice(tokenRotationNotice(rotation, { lang: getLang() }), 10000);
          this.mcpTest.reset();
          this.refreshUi();
        }));
  };

  private mcpUrl(): string {
    return this.plugin.mcpServerAddress() ?? `http://127.0.0.1:${this.plugin.settings.mcpPort}/mcp`;
  }

  /** render-Hatch: Client-Setup (Auswahl des Clients, Konfiguration kopieren). */
  private renderMcpClient = (setting: Setting): void => {
    setting.setName(t("settings.mcpClientSetup.name"))
      .setDesc(t("settings.mcpClientSetup.desc"))
      .addDropdown(d => {
        for (const c of MCP_CLIENTS) d.addOption(c.id, t(c.labelKey));
        d.setValue(this.mcpClient);
        d.onChange((v: string) => { this.mcpClient = v as McpClientId; this.refreshUi(); });
      })
      .addButton(b => b.setButtonText(t("settings.button.copy"))
        .onClick(() => {
          void copyToClipboard(buildClientSnippet(this.mcpClient, { url: this.mcpUrl(), token: this.plugin.settings.mcpToken }), {
            copiedMessage: t("settings.mcpConfigCopied"),
            failedMessage: t("settings.mcpConfigCopyFailed"),
          });
        }));
  };

  /** render-Hatch: der Konfigurations-Schnipsel des gewählten Clients mit maskiertem Token. */
  private renderMcpSnippet = (setting: Setting): void => {
    const pre = settingBodyHost(setting).createEl("pre", { cls: "vault-rag-mcp-snippet" });
    pre.setText(buildClientSnippet(this.mcpClient, { url: this.mcpUrl(), token: maskToken(this.plugin.settings.mcpToken) }));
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
  private renderBudget = (setting: Setting): (() => void) => {
    const host = settingBodyHost(setting);
    const s = new Setting(host);
    const range = (max: number): string => t("settings.contextBudget.desc", (2000).toLocaleString(), max.toLocaleString());
    // Ein Zahlenfeld statt Schieber (UI-STANDARD §8): die Obergrenze liest der Baustein beim Übernehmen aus `opts`, sie folgt dem Modell-Fenster.
    const opts: NumberSettingOptions = {
      name: t("settings.chat.contextBudget.name"), desc: range(32000), value: this.plugin.settings.contextCharBudget,
      min: 2000, max: 32000, step: 1000, integer: true, defaultValue: DEFAULT_SETTINGS.contextCharBudget,
      onChange: async (v) => { this.plugin.settings.contextCharBudget = v; await this.plugin.saveSettings(); },
    };
    const commit = applyNumberSetting(s, opts);
    const field = s.components[0] as TextComponent;
    // Sobald das Modell-Fenster bekannt ist (showInfo): Obergrenze daran koppeln und den Wert klemmen.
    this.updateBudgetMax = (maxChars: number): void => {
      const max = Math.max(8000, Math.round(maxChars / 1000) * 1000);
      opts.max = max;
      field.inputEl.setAttribute("max", String(max));
      s.setDesc(range(max));
      // Eine echte Klemmung IST eine Änderung und wird geschrieben; das bloße Nachziehen der Grenze schreibt nichts.
      if (this.plugin.settings.contextCharBudget > max) {
        this.plugin.settings.contextCharBudget = max;
        field.setValue(String(max));
        void this.plugin.saveSettings();
      }
    };
    // Der Bereich Chat zeigt die Modelldetails nicht: das Fenster des Modells holt das Budget selbst.
    this.showInfo(this.plugin.chatModelInUse);
    return commit;
  };

  private noticeSaveFailed(e: unknown): void {
    new Notice(t("settings.saveFailed", errorMessage(e)));
  }

  /** render-Hatch: Smart-Apply-Modell. Der leere Wert ist bedeutungstragend (= Modell des
   *  aktiven Chat-Endpunkts), deshalb allowEmpty; das Label der Leer-Option setzt der Host,
   *  das Kit formuliert nicht. */
  private renderSmartApplyModel = (s: Setting): void => {
    const gen = this.modelCache.generation();
    // Der Cache-Schlüssel ist der Endpunkt, den die Verbindung JETZT auflöst (nicht ein zweites,
    // womöglich veraltetes Feld): die Kit-Liste ändert die Auflösung, ohne uns zu fragen.
    const key = { value: "" };
    const route = this.plugin.smartApplyRoute();
    void route.llm.resolve().then(async (r) => {
      // Gewählter Endpunkt nicht wirksam: die Liste käme vom automatischen. Stattdessen der Grund und der Weg zurück.
      if (route.own && r.reason !== undefined) {
        if (gen !== this.modelCache.generation()) return null;
        s.setDesc(this.plugin.smartApplyUnavailable(r.reason));
        s.addButton((b) => b.setButtonText(t("settings.smartApplyModel.followChat"))
          .onClick(() => { void this.plugin.followChatForSmartApply().then(() => this.refreshUi()).catch((e: unknown) => { this.noticeSaveFailed(e); }); }));
        return null;
      }
      key.value = r.config?.url ?? "";
      return this.modelCache.load(key.value, route.client);
    }).then((loaded) => {
      if (!loaded || gen !== this.modelCache.generation()) return;
      const { models, reachable } = loaded;
      const choice = resolveModelChoice({ reachable, models, current: this.plugin.smartApplyModelChoice(), allowEmpty: true });
      // Mit eigenem Endpunkt heißt leer „Standard dieses Endpunkts“, nicht „wie der Chat“.
      const emptyLabel = t(route.own ? "settings.smartApplyModel.emptyLabelOwn" : "settings.smartApplyModel.emptyLabel");
      renderModelPicker({
        setting: s,
        choice: { ...choice, options: choice.options.map(o => o.value === "" ? { ...o, label: emptyLabel } : o) },
        ariaLabel: t("settings.smartApplyModel.name"),
        placeholder: t("settings.smartApplyModel.placeholder"),
        hint: this.modelHint(choice.hintKey),
        savedSuffix: t("modelChoice.savedSuffix"),
        refreshTooltip: t("settings.button.fetchModels"),
        onPick: (v: string) => {
          void this.plugin.setSmartApplyModel(v).catch((e: unknown) => { this.noticeSaveFailed(e); });
        },
        onRefresh: () => { this.modelCache.invalidate(key.value); this.refreshUi(); },
      });
    });
  };

  /** render-Hatch: die zugeklappte Gruppe „Modell je Funktion“ (Kit `renderFunctionModels`). */
  private renderFunctionModelGroup = (setting: Setting): void => {
    renderFunctionModels(settingBodyHost(setting), {
      title: t("settings.functionModels.name"),
      desc: t("settings.functionModels.desc"),
      rows: [
        { id: FUNCTION_SMART_APPLY, name: t("settings.smartApplyModel.name"), desc: t("settings.smartApplyModel.desc"), render: this.renderSmartApplyModel },
        { id: FUNCTION_REFORMAT, name: t("settings.reformatModel.name"), desc: t("settings.reformatModel.desc"), render: this.renderReformatModel },
      ],
    });
  };

  /** Das Modell fürs Umformatieren; leer = Modell des Chats. Liste und Wahl gehören zum Endpunkt des Chats, an den die Anfrage geht. */
  private renderReformatModel = (s: Setting): void => {
    renderFunctionModelPicker(s, {
      llm: this.plugin.llm, id: FUNCTION_REFORMAT, name: t("settings.reformatModel.name"), desc: t("settings.reformatModel.desc"),
      emptyLabel: t("settings.smartApplyModel.emptyLabel"), lang: getLang(),
      choices: functionChoiceStore(() => this.plugin.settings, () => this.plugin.saveSettings()),
    });
  };

  hide(): void {
    for (const id of this.pollIntervals) window.clearInterval(id);
    this.pollIntervals = [];
    this.mcpPortTabOpen = false;
    this.mcpPortRestart.flush();
    this.resolvedOnOpen = false;
    this.connectionResolved = false;
    this.updateBudgetMax = () => {};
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
      secretHeld: kit.secretHeld,
      secretHeldDesc: kit.secretHeldDesc,
      secretAllowHere: kit.secretAllowHere,
      secretMissing: kit.secretMissing,
      secretMissingDesc: kit.secretMissingDesc,
      // Freigabe „unverschlüsselt im Heimnetz“: Wortlaut des Kits.
      insecureHttp: kit.insecureHttp,
      insecureHttpDesc: kit.insecureHttpDesc,
      insecureHttpBlocked: kit.insecureHttpBlocked,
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
  private renderCaps(setting: Setting, c: Capabilities): void {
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
    void this.plugin.chatClient?.modelInfo(model).then((info: LmStudioDetails | null) => {
      // Budget-Obergrenze ans Modell-Fenster koppeln (~4 Zeichen/Token) — auch wenn die Zeile „Modelldetails“ auf einer anderen Seite steht (Bereich Chat vs. Verbindung).
      if (info?.maxContextLength) this.updateBudgetMax(info.maxContextLength * 4);
      if (!this.infoValue) return;
      if (info) {
        const ctx = info.maxContextLength ? t("settings.modelDetails.maxContext", info.maxContextLength.toLocaleString()) : "";
        this.infoValue.setText([ctx, info.quantization, info.state].filter(Boolean).join(" · ") || t("settings.caps.loaded"));
      } else {
        this.infoValue.setText(t("settings.caps.noDetails"));
      }
    });
  }

  private showCaps(model: string): void {
    void this.plugin.chatClient?.fetchCapabilities(model).then((meta: Capabilities | null) => {
      // Ein Alias (`verdigado-pro`) sagt im Namen nichts: die Familie, die der Endpunkt-Manager kennt, entscheidet vor dem Namen.
      const vision = modelTraits(model, this.plugin.familyFor(model)).vision === "yes" ? "likely" : "no";
      this.lastCaps = mergeCapability(meta, { ...guessFromName(model), vision }, {});
      if (this.capSetting) this.renderCaps(this.capSetting, this.lastCaps);
    });
  }
}
