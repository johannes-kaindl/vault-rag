// vendored from obsidian-kit@0.176.0, src/apps/vault-retrieval/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { machineReadText } from "../../../kit/machine-read";
import { EmbedCounter } from "../core/embed_counter";
import { EmbeddingPause, EmbeddingPauseStorageError, EMBEDDING_PAUSE_KEY } from "../core/embedding_pause";
import type { Embedder } from "../../../kit/embeddings-client";
import { throttleEmbedder } from "../../../kit/throttle-embedder";
import { Component, MarkdownRenderer, Plugin, parseYaml, WorkspaceLeaf, TFile, TAbstractFile, Notice, Platform, normalizePath, App, PluginManifest, PluginSettingTab, Command, EventRef, View } from "obsidian";
import "../strings";
import { errorMessage } from "../../../kit/error-message";
import { noteName } from "../../../kit/rel-path";
import { getLang, t } from "../../../kit/i18n";
import { VectorIndex } from "../../../kit/vector-index";
import { Hit } from "../../../kit/vector-index";
import { RelatedPanel, VIEW_TYPE_RELATED } from "./view";
import { PanelPool } from "../core/panel_pool";
import { DeadRowGrace } from "../core/dead_rows";
import { DEFAULT_SETTINGS, VaultRagSettings, VaultRagSettingTab, RestoreBackupModal } from "./settings";
// Endpunkt-Wahrheit direkt aus dem puren Modul, nicht durch das obsidian-gekoppelte ./settings.
import { findEndpointManager, onEndpointManagerChanged } from "../../../kit-obsidian/endpoint-source";
import { probeModelList, probeSource } from "../../../kit-obsidian/endpoint-probe";
import { describeModel, endpointKeyOf, sanitizeChoice, type EndpointChoice, type EndpointSourceResult } from "../../../kit/endpoint-source";
import { createRetryLater } from "../../../kit/retry-later";
import { functionChoice, functionModelAt, withFunctionChoice } from "../../../kit/llm-settings";
import { pluginDir } from "../../../kit-obsidian/plugin-dir";
import { loadOrCreateDeviceId } from "../../../kit-obsidian/device-files";
import { createDeviceStore, deviceFlag, deviceJson, type DeviceValue } from "../../../kit-obsidian/device-store";
import { readIntegratorStore, writeIntegratorStore } from "./integrator_file";
import { thinkToggleState } from "../../../kit/think-toggle";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { linkDegrees, noteLinks, orphanNotes, rankWithin } from "../../../kit/link-graph";
import type { ResolvedLinks } from "../../../kit/link-sources";
import { isInFolder } from "../../../kit/folder-scope";
import { managerErrorText, resolveLlmConnectionStrings } from "../../../kit-obsidian/llm-connection-strings";
import { publicUrl } from "../../../kit/redact";
import { registerThinkingCommand, type ModelBarConnection } from "../../../kit-obsidian/model-bar";
import { createStatusBarItem, statusBarEnabled, type StatusBarItemHandle } from "../../../kit-obsidian/status-bar-item";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { applyLinkAtomic } from "../core/link_apply";
import type { WriteResult } from "../core/link_apply";
import { quietNote } from "../../../kit/quiet-note";
import { swapConfirmed } from "../../../kit/edit-confirmed";
import { NoteNotSavedError } from "../../../kit-obsidian/edit-note";
import type { EmbeddingConnection, EmbeddingResolution } from "../../../kit-obsidian/embedding-connection";
import { thinkingLevelTexts, thinkingAlwaysGuessHint, thinkingOffTexts, type ThinkingControlOptions } from "../../../kit-obsidian/thinking-control";
import { createChatArchive, type ChatArchive } from "../../../kit/chat-archive-store";
import { chatArchiveAdapter } from "../../../kit-obsidian/chat-archive-adapter";
import { clampChatKeep } from "../../../kit-obsidian/chat-archive-settings";
import { sanitizeRequestSettings, thinkingFor, onLevelFor, withThinkingLevel, type FamilyId, type ModeId, type RequestSettings } from "../../../kit/sampling-profiles";
import { migrateLegacySampling, MODE_CHAT, MODE_SMART_APPLY, MODE_REFORMAT } from "../core/request_profile";
import { chatConnectionOptions, smartApplyConnectionOptions } from "./connection_options";
import { requestText } from "../core/request_text";
import { rowModel, type EndpointConfig } from "../core/endpoint_config";
import { readStoredFields } from "../core/stored_settings";
import { fillMissingRowModels, migrateEndpointListChecked } from "../../../kit/endpoint_config";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { hydrateLocalEndpoints, migrateLocalEndpoints } from "../../../kit-obsidian/endpoint-secrets";
import { normalizeEndpoint } from "../../../kit/endpoint";
import { embedThrottleFactor, normalizeEmbedThrottle, effectiveSystemPrompt, migrateSystemPrompt, normalizeChatArchiveSettings, effectiveTemplateDir, templateDirToStore, stripLegacyGlobalModels, stripLegacySampling, LEGACY_GLOBAL_MODEL_KEYS, adoptFunctionChoices, smartApplyMirror, FUNCTION_REFORMAT, FUNCTION_SMART_APPLY } from "../core/settings_core";
import { mergeSettings } from "../../../kit/settings";
import { loadSecretValue, persistSecretValue } from "../../../kit/secret-value";
import { secretIdFor } from "../../../kit/secrets";
import { settingsFile, startedOver } from "../../../kit-obsidian/external-settings";
import { secretIdWithin } from "../../../kit-obsidian/secret-link";
import { createDeviceSecrets, type DeviceSecrets } from "../../../kit-obsidian/device-secrets";
import { obsidianSecretStore, secretStorageAvailable } from "../../../kit-obsidian/secrets";
import { saveDataOrThrow, SettingsNotSaved } from "../../../kit-obsidian/save-checked";
import { requestWithTimeout } from "../../../kit-obsidian/request";
import { LiveIndexer, type ReindexReport } from "../../../kit/live-indexer";
import { createRunSlot, type Run } from "../../../kit/run-slot";
import { REINDEX_NOT_STARTED, type ReindexEnd, type ReindexPlan, type ReindexStart, type ReindexState } from "../core/reindex_run";
import { PendingQueue } from "../core/pending_queue";
import { SearchPanel, VIEW_TYPE_SEARCH, SearchResult } from "./search_view";
import { ChatClient } from "./chat_client";
import { newTurnId } from "./lab_client";
import { buildContext } from "../core/context_source";
import { pickNote } from "../../../kit-obsidian/pick-note";
import { initPluginLanguage } from "../../../kit-obsidian/plugin-language";
import { ChatPanel, VIEW_TYPE_CHAT } from "./chat_view";
import { SmartApply, type ApplyProposal } from "./smart_apply";
import { SmartApplyPanel, VIEW_TYPE_SMART_APPLY } from "./smart_apply_view";
import { extractType, templateFilesUnder, parseTemplate } from "../core/template_matcher";
import type { ApplyMode } from "../core/note_restructurer";
import { TemplateRanker } from "../core/template_ranker";
import type { TemplateRank } from "../core/template_ranker";
import { normalizeFolder } from "../../../kit/folder-hide";
import { installFolderHide, type FolderHideHandle } from "../../../kit-obsidian/folder-hide";
import { readTemplatesFolder } from "../../../kit-obsidian/templates-folder";
import { migrateIndex, onlyContainsIndexFiles, hasAllRequiredFiles, INDEX_REQUIRED_FILES, removeDirDeep } from "../core/index_migrate";
import { timeFromStampedName } from "../../../kit/rotation";
import { BACKUP_SUBDIR, backupDirName, backupsToRecoverFrom, selectBackupsToDelete, sortBackupsNewestFirst, BackupEntry, type RestoredBackup } from "../core/index_backup";
import { VaultRetrievalView, VIEW_TYPE_HUB, type PanelModelBar } from "./hub_view";
import { openChatLeaf } from "../../../kit-obsidian/chat-leaf";
import type { HubPanel, TabId } from "../core/hub_panel";
import { isSuspiciousShrink, PersistBlockedError, diffIndexVsVault, findDeadVectorPaths, findStaleVectorPaths, canPersistHealedIndex, embeddingModelMatchesIndex, assertModelSafeToPersist, planAutoHeal, decideHealWrite, backupAgeMs } from "../../../kit/index-guard";
import { loadIndexStore, loadBackupCandidate } from "../core/index_store";
import { mergeIndexRows, rowsUpToDate, type MergedIndex, type StampedIndex } from "../core/index_merge";
import { CONTAINER_FILE, decodeContainer, type FileStamp } from "../../../kit/index-container";
import { McpTools } from "../core/mcp/tools";
import { generateToken } from "../../../kit/mcp-auth";
import { debouncedByKey, type DebouncedByKey } from "../../../kit/debounce";
import { watchSelection } from "../../../kit-obsidian/watch-selection";
import { MCP_SELF_HEADER, type McpHost, type McpTokenRotation } from "../../../kit-obsidian/mcp-host";
import { pickTransform, promptInstruction } from "./reformat_picker";
import { buildTransforms, transformLabel, type TransformDef } from "../core/reformat_transforms";
import { readReformatPrompts } from "../core/reformat_prompts";
import { runReformat } from "../core/reformat_run";
import { createMermaidCheck } from "../../../kit-obsidian/mermaid-check";
import { splitSelectionAffix } from "../../../kit/editor-span";
import { ReformatPreviewModal } from "./reformat_preview_modal";
import { annotateActiveTemplate, deriveTemplateFromActive, type TemplateToolDeps } from "./template_tools";
import { maskProtected } from "../../../kit/protect-markup";
import { ReformatReadiness, readinessMessage, canRun } from "../core/reformat_selection_state";
import { captureSelection as captureKitSelection, type CapturedSelection } from "../../../kit-obsidian/capture-selection";
import { acceptPanel, aroundSelection } from "../../../kit-obsidian/panel-accept";
import { openNote } from "../../../kit-obsidian/open-note";
import { ACCEPT_STRINGS_DE, ACCEPT_STRINGS_EN } from "../../../kit-obsidian/panel-accept-strings";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { readNoteText } from "../../../kit/note-edit";
import { ReformatPanel } from "./reformat_panel";
import { mapStartError, describeStartError, classifySelfCheck, type SelfCheckResult, type StartErrorReason } from "./mcp/mcp_diagnostics";
import { indexDeltaReadout, healResultMessage } from "../core/index_delta";
import { IndexReloadWatch, PathsInWork, UnreadIndexError, persistLive, trackOwnWrites } from "../core/index_reload";
import { StampGap, type StampGapView } from "../core/stamp_gap";
import { MAX_PATHS_IN_NOTICE, RecurringFindings, shouldOfferCompletion } from "../core/index_notices";
import { summarizeList } from "../../../kit/list-summary";
import { computeIndexDelta, classifyChunkless, splitHealTargets } from "../../../kit/index-delta";
import { RetrievalFacade } from "../core/retrieval_facade";
import type { StructurePort } from "../core/tool_provider";
import { createVaultRetrievalApi } from "../core/plugin_api";
import { type VaultRetrievalApi, type VaultRetrievalApplyResult } from "../../../kit/vault-retrieval-source";
import { cliBinding } from "./cli_actions";
import { registerCliActions, type CliRegistration } from "../../../kit-obsidian/cli-actions";
import { IntegratorStore, INTEGRATOR_FILE } from "../core/integrator_store";
import { proposeLinks, inScope, type ProposeResult } from "../core/integrator";
import { djb2 } from "../../../kit/djb2";
import { baseName } from "../../../kit/rel-path";
import { appendWikilinkToList, appendWikilinkToSection } from "../../../kit/wikilink-append";
import { IntegratorPanel, noteRefuses, type AcceptOutcome } from "./integrator_panel";
import { addOpenSidebarCommand } from "../../../kit-obsidian/sidebar-view";
import { followSnapshotRenames } from "../../../kit-obsidian/file-snapshot";

export interface EmbeddingProgress {
  isEmbedding: boolean;
  embeddedNotes: number;
  pendingNotes: number;
  /** Während eines Voll-Reindex: Fortschritt durch die Notiz-Liste; sonst null. */
  reindex: { done: number; total: number } | null;
}

/** Entprellung des selectionchange-Listeners: hoch genug gegen Tipp-Rauschen,
 *  niedrig genug, dass das Panel dem Markieren unmittelbar folgt. */

/** Notiztext, wie ihn das Embedding-Modell liest: offene Änderungsmarken in abgelehnter Form, wie MCP `read_note` und der Chat-Kontext. Nur zum Einbetten, nie zum Zurückschreiben oder Vergleichen. */
async function readForEmbedding(adapter: { read(path: string): Promise<string> }, path: string): Promise<string> {
  return machineReadText(await adapter.read(path));
}

/** Das Angebot nach einem gehaltenen Voll-Reindex aus Obsidian: den Lauf trotzdem schreiben. Außer ihm hält niemand den Indexer des Laufs; mit dem Angebot ist er frei. */
interface HeldOffer {
  id: number;
  li: LiveIndexer;
  dir: string;
  /** `index.bin` am Ende des Laufs (`containerMark`). */
  mark: string | null;
  atRisk: string[] | null;
  failed: string[];
  kept: number;
  /** Seit dem Lauf umbenannte Notizen: beim Schreiben wird ihr neuer Pfad vorgemerkt. */
  renamed: Set<string>;
  shown: boolean;
}

/** Was in data.json stehen kann, alte Fassungen eingeschlossen. */
type StoredSettings = (Omit<Partial<VaultRagSettings>, "embeddingEndpoints" | "chatEndpoints"> & {
  embeddingEndpoint?: string; chatEndpoint?: string;
  embeddingEndpoints?: (string | EndpointConfig)[]; chatEndpoints?: (string | EndpointConfig)[];
  embeddingModel?: string; chatModel?: string;
}) | null;

/** Ausgeschlossen: die eigene Liste des Plugins oder Obsidians „Ausgeschlossene Dateien“ (Einstellungen → Dateien und Links). */
function isExcluded(app: App | undefined, exclude: readonly string[], path: string): boolean {
  if (exclude.some(e => path.startsWith(e))) return true;
  // Nicht im Typpaket (bis 1.16.2), deshalb enge Signatur und Erkennung: fehlt die Methode oder wirft sie, gilt die Notiz als nicht ausgeschlossen.
  const cache = app?.metadataCache as unknown as { isUserIgnored?: (p: string) => boolean } | undefined;
  if (typeof cache?.isUserIgnored !== "function") return false;
  try { return cache.isUserIgnored(path); } catch { return false; }
}

/** Der Verweisgraph für Werkzeuge und MCP: Anhänge und ausgeschlossene Notizen fehlen, je Aufruf frisch gelesen. Modulfunktion, damit Test-Attrappen ohne `this` auskommen. */
function linkStructure(app: App, exclude: () => readonly string[]): StructurePort {
  const resolved = (): ResolvedLinks => app.metadataCache.resolvedLinks;
  // Ordner-Präfixe ohne Groß-/Kleinschreibung, wie `read_note` und `related`.
  const paths = (): string[] => app.vault.getMarkdownFiles().map((f) => f.path)
    .filter((p) => !isExcluded(app, exclude(), p) && !exclude().some((e) => e && p.toLowerCase().startsWith(e.toLowerCase()))).sort();
  const inFolder = (folder: string | undefined) => (p: string): boolean => folder === undefined || folder === "" || folder === "/" || isInFolder(p, folder);
  return {
    links: (path) => {
      const known = new Set(paths());
      return known.has(path) ? noteLinks(resolved(), path, (p) => known.has(p)) : null;
    },
    orphans: (folder) => orphanNotes(linkDegrees(resolved(), paths()), inFolder(folder)),
    central: (among, folder) => {
      const degrees = linkDegrees(resolved(), paths());
      return rankWithin(resolved(), (among ?? [...degrees.keys()]).filter(inFolder(folder)), degrees);
    },
  };
}


/** So viele wartende Notizen liest ein Telefon beim Start höchstens, um leere zu erkennen. */
const PHONE_START_READS = 200;
/** So viele eingebettete Notizen, bis der Drain Index und Warteliste zwischendurch schreibt. */
const DRAIN_CHECKPOINT = 200;
/** So viele Notizen dürfen im Drain nacheinander scheitern, bevor er nachfragt, ob der Server überhaupt einbettet. Tut er es, verdoppelt sich die Zahl bis zur nächsten Nachfrage. */
const DRAIN_FAILURES_IN_A_ROW = 3;
/** Nach 2, 10, 50, dann je 60 Minuten fragt der Drain wieder nach einer Notiz, die der Server abgelehnt hat. */
const DRAIN_RETRY_WAITS = [2 * 60_000, 10 * 60_000, 50 * 60_000, 60 * 60_000] as const;
/** Wofür eine Ablehnung gilt: Server, Modell und Stand der Notiz. Ändert sich eines davon, ist die Notiz sofort wieder dran. */
const drainState = (endpoint: string | null, model: string, stamp: [number, number] | undefined): string => [endpoint, model, stamp].join("|");

/** So viele eigene Zeilen dürfen im Index auf der Platte fehlen, ohne dass das Gerät ihn deshalb neu schreibt: Den Rest nimmt das nächste Schreiben mit. */
const MERGE_WRITE_BACK = 20;

export class VaultRetrievalApp {
  readonly app: App;
  readonly manifest: PluginManifest;

  /** Welcher Schlüsselbund-Eintrag auf diesem Gerät für das MCP-Token gilt. */
  private readonly deviceSecrets: DeviceSecrets;

  constructor(readonly plugin: Plugin) {
    this.app = plugin.app;
    this.manifest = plugin.manifest;
    this.deviceSecrets = createDeviceSecrets(plugin.app, plugin.manifest.id, secretStorageAvailable(plugin.app) ? obsidianSecretStore(plugin.app) : null);
    this.deadRows = new DeadRowGrace(window.localStorage, `vault-rag.dead-rows:${plugin.app.vault.getName()}`);
  }

  // Die Plugin-Aufrufe der Verdrahtung, unter denselben Namen wie am Plugin: Abmeldungen, Befehle, Views und die gespeicherten Daten laufen über das Plugin-Objekt.
  addChild<T extends Component>(child: T): T { return this.plugin.addChild(child); }
  addCommand(command: Command): Command { return this.plugin.addCommand(command); }
  addRibbonIcon(icon: string, title: string, callback: (evt: MouseEvent) => unknown): HTMLElement { return this.plugin.addRibbonIcon(icon, title, callback); }
  private settingTab: VaultRagSettingTab | null = null;
  addSettingTab(tab: PluginSettingTab): void { this.plugin.addSettingTab(tab); }
  registerView(type: string, creator: (leaf: WorkspaceLeaf) => View): void { this.plugin.registerView(type, creator); }
  register(cb: () => unknown): void { this.plugin.register(cb); }
  registerEvent(ref: EventRef): void { this.plugin.registerEvent(ref); }
  registerInterval(id: number): number { return this.plugin.registerInterval(id); }
  registerDomEvent<K extends keyof DocumentEventMap>(el: Document, type: K, callback: (this: HTMLElement, ev: DocumentEventMap[K]) => unknown): void;
  registerDomEvent<K extends keyof WindowEventMap>(el: Window, type: K, callback: (this: HTMLElement, ev: WindowEventMap[K]) => unknown): void;
  registerDomEvent(el: Document | Window, type: string, callback: (ev: Event) => unknown): void {
    this.plugin.registerDomEvent(el as Document, type as keyof DocumentEventMap, callback);
  }
  loadData(): Promise<unknown> { return this.plugin.loadData(); }
  saveData(data: unknown): Promise<void> { return this.plugin.saveData(data); }

  settings!: VaultRagSettings;
  private index: VectorIndex | null = null;
  private facade!: RetrievalFacade;
  /** Oeffentlicher Vertrag fuer andere Obsidian-Plugins: `app.plugins.plugins["vault-retrieval"]?.api`.
   *  Siehe `plugin_api.ts` — bewusst schmaler als die Facade (kein Dateizugriff, keine Vektoren). */
  api!: VaultRetrievalApi;
  private guardedRead: (rel: string) => Promise<string> = (p) => this.app.vault.adapter.read(p);
  /** Sagt, ob die Datei eines anderen Geräts wartet (`index_reload.ts`). `index.bin` schreibt auch das Plugin selbst — `trackOwnWrites` zieht die mtime dabei nach. */
  private readonly reloadWatch = new IndexReloadWatch({
    mtime: async () => { try { return (await this.app.vault.adapter.stat(`${this.settings.indexDir}/${CONTAINER_FILE}`))?.mtime ?? null; } catch { return null; } },
    busy: () => this.reindexRun !== null,
  });
  private indexOpsRunning = 0;
  /** Wie oft dieses Gerät `index.bin` geschrieben hat, seit das Plugin läuft. */
  private ownIndexWrites = 0;
  /** Die Lücke im Stempel-Wächter (Zeilen mit `[0, 0]`) für die Index-Zustand-Zeile; wird beim Laden gezählt und bei Live-Änderungen nachgeführt (`stamp_gap.ts`). */
  private readonly stampGap = new StampGap();
  /** Die Meldungen nach dem Laden zählen mit: derselbe Pfad in drei Reloads derselben Sitzung wird einmal als Befund genannt. */
  /** Merkliste der Zeilen ohne Datei (pro Rechner und Vault, nicht gesynct): eine Zeile wird erst nach einer Frist entfernt, s. `dead_rows.ts`. */
  private readonly deadRows: DeadRowGrace;
  private readonly staleFindings = new RecurringFindings();
  private readonly deadFindings = new RecurringFindings();
  /** Das Fenster „Index vervollständigen“ kommt höchstens einmal je Sitzung. */
  private completionOffered = false;
  /** Der Vergleich fand eine große Lücke, gefragt ist noch nicht (`offerCompletion`). */
  private completionDue = false;
  /** Der Index, wie ihn `onload` von der Platte las, bis der Vault bekannt ist und `checkIndexAtStart` ihn mit der Warteliste vergleicht. */
  private fileAtStart: StampedIndex | null = null;
  /** Die Zeitstempel zu den Zeilen in `index`; beide werden nur zusammen gesetzt. Ein Neusäen aus `index` nimmt diese. */
  private rowStamps: ReadonlyMap<string, [number, number]> = new Map();
  /** Alle Notizen, die es in dieser Sitzung hier gab. Fehlt eine davon jetzt, wurde sie gelöscht oder umbenannt; fehlt eine andere, kann der Abgleich sie noch bringen. */
  private readonly seenNotes = new Set<string>();
  private readonly inWork = new PathsInWork();
  /** Die Embedding-Anbindung (Kit `createLlmConnection({ capability: "embedding" })`, Welle 17): Endpunkt-Quelle,
   *  gemerkte Auflösung mit Index-Passung (`accept`), Zustände je Zeile, der `Embedder` und der Einstellungs-Abschnitt. */
  emb!: EmbeddingConnection;
  chatClient!: ChatClient;
  activeEmbeddingEndpoint: string | null = null;
  /** Die Zeile, die nur die Suche bedient: kein Endpunkt passt zum Index-Modell (`skipped-model`), die Verbindung wählt aber die erste erreichbare
   *  Zeile mit Modell als Quelle der Suchanfragen; geschrieben wird nicht (Modell-Guard). Die Liste nennt sie „für Suche genutzt, schreibt nicht“
   *  statt „übersprungen“ (`isSearchOnly` der Embedding-Verbindung). Nur lokale Zeilen: ein Manager-Endpunkt hat seinen eigenen Text. */
  searchOnlyEndpoint: string | null = null;
  /** Der zuletzt aufgelöste Endpunkt bietet ein anderes Modell als der Index (`skipped-model`, auch über den Manager): die Suche lehnt ab. */
  private embeddingModelMismatch = false;
  activeChatEndpoint: string | null = null;
  /** Modell, mit dem der aktuelle LiveIndexer gebaut wurde (aufgelöstes Modell der Verbindung).
   *  Embedder und LiveIndexer/Manifest MÜSSEN immer dasselbe Modell nennen — sonst behauptet
   *  das Manifest einen Vektorraum, aus dem die Vektoren nicht stammen. */
  private embeddingModelInUse = "";
  /** Die ganze Chat-Anbindung: Endpunkt-Quelle (Manager oder lokale Liste mit Schlüsselbund), gemerkte
   *  Auflösung, Anfrage-Parameter je Modus, Client, Prüfung der Antwort und die Einstellungs-Abschnitte
   *  „Endpunkte“ und „Anfrage“ (Kit `createLlmConnection`, Welle 15). Das Embedding hat seine eigene
   *  Verbindung (`emb`) mit dem Index-Guard als `accept`. */
  llm!: LlmConnection;
  /** Smart Apply mit eigenem Endpunkt (`functions["smart-apply"]`); gelesen nur über `smartApplyRoute()`. */
  private saLlm!: LlmConnection;
  private saClient!: ChatClient;
  /** Der Verlauf vergangener Chats: eine `.json` je Chat im Vault-Ordner der Einstellung `chatFolder` (Getter, damit eine Änderung ohne Neuaufbau wirkt). */
  private archive!: ChatArchive;
  /** Zähler der Chat-Auflösungen: nur der jüngste Lauf schreibt `activeChatEndpoint`. */
  private chatReconnectGen = 0;
  /** Vom Einstellungs-Tab gesetzt, solange er offen ist: zeichnet die Zeilen neu, die dem aufgelösten Endpunkt folgen. */
  chatResolvedHook: (() => void) | null = null;
  /** Zuletzt gemeldete Modell-Guard-Übersprünge — verhindert Notice-Spam, weil
   *  `embedderReady()` den Resolver bei jedem fehlgeschlagenen Ping erneut anwirft. */
  private lastSkipNotice = "";
  private lastNoModelNotice = "";
  private smartApply: SmartApply | null = null;
  private templateRanker?: TemplateRanker;
  private liveIndexer!: LiveIndexer;
  /** Die Indexer, die gerade einen Reindex rechnen (Voll-, Delta-Reindex, Auto-Heal). `this.liveIndexer` kann mitten im Lauf ersetzt werden (Endpunkt-Manager: jede
   *  Auflösung sät neu); der Abbruch muss die Instanz treffen, die rechnet, nicht die neue. */
  private readonly runningIndexers = new Set<LiveIndexer>();
  /** Der Indexer, der gerade einen Voll-Reindex rechnet (`reindexVault`), sonst null. Die Live-Handler schreiben auf ihn (`indexerForLive`), nicht auf `this.liveIndexer`. */
  private reindexingIndexer: LiveIndexer | null = null;
  /** Der Platz für höchstens einen Voll-Reindex (Kit `run-slot`): belegt vor der Erreichbarkeitsprüfung bis zum Ende des Laufs. */
  private readonly reindexSlot = createRunSlot();
  /** Der startende oder laufende Voll-Reindex. Sein Signal trägt einen Abbruchwunsch auch dort, wo der Indexer ihn nicht kennt: vor dem Start und während seines Anlaufs. */
  private reindexRun: Run | null = null;
  private lastReindex: ReindexEnd = "never";
  /** Das offene Angebot zu einem gehaltenen Lauf, höchstens eines; verfällt bei neuem Lauf, Entladen und Wechsel des Index-Ordners. */
  private heldOffer: HeldOffer | null = null;
  private heldOfferCount = 0;
  private heldWindowOpen = false;
  /** Schließt das offene Fenster, wenn sein Angebot verfällt. */
  private heldWindowAbort: AbortController | null = null;
  /** Die Sicherung des Stands, den ein Ja zum gehaltenen Lauf ersetzt hat: die Rotation lässt sie in dieser Sitzung stehen. */
  private replacedBackup: string | null = null;
  /** `onunload` lief. Eine losgelöste Heil-Kaskade, die noch auf Ping oder Backup-Suche wartet, beginnt dann keinen Lauf mehr. */
  private unloaded = false;
  /** Der Platz für höchstens einen Nachzug fehlender Notizen (`healVault`, Auto-Heal). Nachzug und Voll-Reindex weisen einander ab: beide rechnen auf demselben Indexer. */
  private readonly healSlot = createRunSlot();
  /** Der manuelle Nachzug, damit ein Abbruch ihn auch erreicht, bevor er rechnet (der Indexer kennt einen Abbruch erst ab `healMissing`). */
  private healRun: Run | null = null;
  /** Embedding-Fehler im Drain seit dem Laden (gezählt je Versuch) und die Notizen, die schon gemeldet wurden. */
  drainEmbedFailures = 0;
  private drainFailedReported = new Set<string>();
  /** Notizen, die der Server einzeln abgelehnt hat (zum Beispiel zu lange): jede wartet für sich, alle anderen warten nicht mit. */
  private readonly drainRetry = createRetryLater(DRAIN_RETRY_WAITS);
  /** Ein Drain, dessen Persist blockt oder dessen Server nicht einbettet, liefe sonst jede Minute für alle wartenden Notizen von vorn: gemeldet wird einmal je Art, wiederholt mit wachsendem Abstand. */
  private drainBlock: { kind: string; count: number; until: number; endpoint: string | null } | null = null;
  /** „Der Server bettet nicht ein“ ist gemeldet. Wieder erst, wenn ein Durchgang bis zum Ende kam oder die Einstellung sich ändert: Ein Server, der je Versuch ein paar Notizen schafft, meldete sonst jedes Mal neu. */
  private drainSilentReported = false;
  private pendingQueue!: PendingQueue;
  private embedAfterQuiet: DebouncedByKey<string, []> | null = null;
  private createdAfterQuiet: DebouncedByKey<"created", []> | null = null;
  private createdPaths = new Set<string>();
  /** Nur während des Entladens gesetzt: dorthin sammelt die Einbettungs-Ruhe die noch ausstehenden Pfade. */
  private unloadLeftovers: string[] | null = null;
  embeddingProgress: EmbeddingProgress = {
    isEmbedding: false,
    embeddedNotes: 0,
    pendingNotes: 0,
    reindex: null,
  };
  /** Der Statusleisten-Eintrag (Kit `status-bar-item`); entsteht in `onload`, sobald die Einstellungen geladen sind. */
  private statusBar: StatusBarItemHandle | null = null;
  private folderHide: FolderHideHandle | null = null;
  private isSwitchingIndexDir = false;
  private indexHealthy = true;
  /** Die Art und die Zeit der letzten Schreib-Blockade dieser Sitzung (Diagnose am Gerät); `null`, solange keine war. */
  lastPersistBlock: { kind: string; at: number } | null = null;
  /** Chunk-lose Notizen (leer / nur Frontmatter) — nie indexierbar, zählen nicht als fehlend.
   *  Bewusst NICHT persistiert: wird bei jedem loadIndex frisch klassifiziert (selbstheilend
   *  gegenüber extern geänderten Dateien) und in-Session von den Live-Handlern gepflegt. */
  private emptyNotePaths = new Set<string>();
  /** Was `data.json` für `mcpToken` trägt: `""`, sobald das Token im Schlüsselbund liegt. Das Token selbst steht nur in `settings.mcpToken` (Speicher). */
  private mcpTokenInFile = "";
  /** Zähler je Aufrufer für Embedding-Anfragen (Befehl „Embedding-Anfragen anzeigen“). */
  readonly embedCounter = new EmbedCounter();
  private readonly labelledFacades = new Map<string, RetrievalFacade>();
  /** Etikett der laufenden Index-Operation (modify, drain, reindex, heal); überlappen sich zwei, gilt die zuletzt gesetzte. */
  private embedOp = "indexer";
  /** Pause-Schalter für Embeddings: pro Rechner (`window.localStorage`, alle Vaults, nicht gesynct, Spec 2026-09-17 E4) —
   *  bewusst NICHT `App#saveLocalStorage`, das ist je Vault; die knappe Ressource ist die Maschine, nicht der Vault. */
  readonly pause = new EmbeddingPause(window.localStorage, () => this.settings?.excludeUnconfirmed === true);
  /** Die offene Frage nach den ausgeschlossenen Pfaden: es gibt sie nur einmal. */
  private exclusionsAsked: Promise<boolean> | null = null;
  /** Gibt die Statusleiste wieder frei, die nur wegen der Pause eingeblendet wurde (Kit `reveal()`); `null`, solange keine Pause sie hält. */
  private releasePauseStatusBar: (() => void) | null = null;
  /** Lebensdauer-Anker für gerendertes Markdown (Chat-Antworten): lebt mit dem Plugin, räumt Listener beim Entladen. */
  private readonly markdownComponent = new Component();
  /** Auto-Heal höchstens einmal je Gefahrenzustand-Episode (Reset bei gesundem Load). */
  private autoHealAttempted = false;
  /** Hat in DIESER Sitzung ein Embedding-Endpunkt geantwortet? Eine Eingangsgröße der Heil-Regel (`decideHealWrite`). */
  private embeddingReachedThisSession = false;
  private indexOpChain: Promise<void> = Promise.resolve();
  private mcpServer: McpHost | null = null;
  private mcpLastStartError: StartErrorReason | null = null;
  private mcpOpChain: Promise<void> = Promise.resolve();
  private lastCapture: CapturedSelection | null = null;
  private lastReadiness: ReformatReadiness = { kind: "no-note" };
  private reformatPanel: ReformatPanel | null = null;
  integratorStore = new IntegratorStore();
  private integratorPanel: IntegratorPanel | null = null;
  private smartApplyPanel: SmartApplyPanel | null = null;
  private integratorBusy = false;

  /** Serialisiert mutierende Index-Operationen (mutate+build+persist), damit der persist-Guard
   *  nicht durch nebenläufige Events (z.B. Ordner-Bulk-Delete) fälschlich Shrink meldet und kein
   *  liveIndexer-Instanz-Swap mitten in einer Operation passiert. */
  /** Umhüllt die Embedding-Fassade: jeder `embed`-Aufruf wird unter `label()` gezählt, sonst unverändert. */
  private countedEmbedder(label: () => string, whenPaused: "wait" | "throw", throttled = false): Embedder {
    return this.pause.gate(() => throttled ? this.throttledEmbedder() : this.emb.embedder(), whenPaused, (n) => this.embedCounter.count(label(), n),
      () => this.reindexRun?.signal ?? this.healRun?.signal);   // ein Abbruch weckt den an der Pause wartenden Lauf
  }
  /** Der Embedder des Indexers hinter der Drossel (code-kit `throttleEmbedder`): ein Batch nach dem anderen, danach eine Pause von Faktor × Dauer des Batches,
   *  damit ein geteilter Ollama (ein Slot für das Embedding-Modell) Raum für kurze Anfragen anderer Geräte lässt. Der Faktor wird je Aufruf gelesen; ändert er sich,
   *  entsteht eine neue Drossel (die alte läuft mit ihren wartenden Aufrufen aus). Die Drossel steht INNERHALB des Pause-Gates, damit das Warten auf „fortsetzen“
   *  nicht als Dauer eines Batches zählt. Abfragen (Suche, Chat) gehen nie hindurch. */
  private throttleCache: { faktor: number; embedder: Embedder } | null = null;
  private throttledEmbedder(): Embedder {
    const faktor = embedThrottleFactor(this.settings);
    if (this.throttleCache?.faktor === faktor) return this.throttleCache.embedder;
    const embedder = faktor === 0
      ? this.emb.embedder()
      : throttleEmbedder(this.emb.embedder(), { faktor, slice: 32, sleep: (ms) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); }) });
    this.throttleCache = { faktor, embedder };
    return embedder;
  }
  /** Eine Fassade je Verbraucher: die Etikett-Bindung steht im `embed`-Anschluss, nicht in einem gemeinsamen Feld. */
  private facadeFor(label: string): RetrievalFacade {
    const cached = this.labelledFacades.get(label);
    if (cached) return cached;
    const made = new RetrievalFacade({
      getIndex: () => this.index,
      embedderReady: () => this.embedderReady(),
      embed: (texts, opts) => this.countedEmbedder(() => label, "throw").embed(texts, opts),
      queryModel: () => this.embeddingModelInUse,
      timers: { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (id) => { window.clearTimeout(id); } },
      isPaused: () => this.pause.isPaused(),
      wrongModel: async () => (this.embeddingModelMismatch ? this.embeddingWrongModel() : false),
      settings: () => ({ k: this.settings.k, minSim: this.settings.minSim, exclude: this.settings.exclude }),
      hidden: (path) => isExcluded(this.app, this.settings.exclude, path),
      readVault: (rel) => this.guardedRead(rel),
    });
    this.labelledFacades.set(label, made);
    return made;
  }
  /** Läuft `fn` unter dem Index-Etikett `op` (best effort: überlappende Operationen teilen sich das Feld). */
  private async underEmbedOp<T>(op: string, fn: () => Promise<T>): Promise<T> {
    this.embedOp = op;
    try { return await fn(); } finally { this.embedOp = "indexer"; }
  }

  /** Was den Index anfasst, läuft hier nacheinander. Jeder Vorgang führt zuerst zusammen, was ein anderes Gerät geschickt hat: Er rechnet nichts, was schon geliefert ist, und schreibt nicht über eine
   *  ungelesene Datei. Nicht wiedereintrittsfähig: Wer in `fn` auf einen weiteren Vorgang wartet, wartet für immer. */
  private runIndexOp(fn: () => Promise<void>): Promise<void> {
    const run = async (): Promise<void> => {
      this.indexOpsRunning++;
      try {
        if (this.index) await this.mergeForeign();   // ohne geladenen Index (beschädigt, noch keiner da) lädt nur `maybeReload`
        await fn();
      } finally { this.indexOpsRunning--; }
    };
    const next = this.indexOpChain.then(run, run);
    this.indexOpChain = next.catch(() => {});
    return next;
  }

  /** Zieht die mtime von `index.bin` nach einem eigenen Schreiben als gesehen nach (`trackOwnWrites` ruft es, sonst niemand). Ein Indexer, der noch in den alten Ordner schreibt, während die
   *  Einstellung schon den neuen nennt, sagt nichts über die Datei dort. */
  private async adoptOwnIndexWrite(path: string): Promise<void> {
    if (path !== `${this.settings.indexDir}/${CONTAINER_FILE}`) return;
    this.ownIndexWrites++;
    try { await this.reloadWatch.adoptOwnWrite(); } catch { /* kein Container: nichts nachzuziehen */ }
  }

  /** Gesperrt ist das Schreiben auch, wenn ein anderes Gerät inzwischen seinen Index abgelegt hat (`persistLive`, bei einem größeren der Schrumpf-Guard). Dann ist nichts beschädigt: `maybeReload`
   *  führt beide zusammen, und was hier schon gerechnet ist, bleibt im Indexer. */
  private async blockedByOtherDevice(e: unknown): Promise<boolean> {
    return e instanceof UnreadIndexError || (e instanceof PersistBlockedError && e.kind === "shrink" && await this.reloadWatch.foreignWaiting());
  }

  /** Serialisiert Start/Stop/Restart des MCP-Servers, damit ein Toggle+Port-Edit-Race
   *  (Settings-Tab) oder ein Restart mitten in einem Unload keine Handles doppelt bindet
   *  oder verwaist zurücklässt (analog runIndexOp). */
  private runMcpOp(fn: () => Promise<void>): Promise<void> {
    const next = this.mcpOpChain.then(fn, fn);
    this.mcpOpChain = next.catch(() => {});
    return next;
  }

  private openPath = (p: string): void => {
    void openNote(this.app, p); // Kit: Datei per Pfad, sonst nichts (wie bisher still)
  };

  /** Liest die Markierung der Notiz im Hauptbereich (Kit `captureSelection`, auch mit dem Fokus im Seitenpanel) und schreibt
   *  Ziel + Bereitschaft mit. Ist gar keine Notiz offen, bleibt der zuletzt gemerkte Stand stehen; geschrieben wird ohnehin nur,
   *  wo `acceptPanel` die Markierung in der Notiz wiederfindet. */
  private captureSelection(): void {
    const r = captureKitSelection(this.app, { strings: { lang: getLang() === "de" ? "de" : "en", readingMode: t("reformat.readingMode"), noSelection: t("reformat.noSelection"), noNote: t("reformat.noEditor") } });
    if (r.ok) {
      this.lastCapture = r.target;
      this.lastReadiness = { kind: "ready", text: r.target.text };
      return;
    }
    if (r.reason === "no-note") return;
    this.lastCapture = null;
    this.lastReadiness = { kind: r.reason === "reading-mode" ? "reading-mode" : "no-selection" };
  }

  /** Steht die gemerkte Markierung noch in der Notiz (dieselbe Suche wie `acceptPanel`, findet sie auch nach Zeilen darüber)?
   *  Vor dem Modellaufruf, damit kein Aufruf für eine Stelle läuft, an die nicht mehr geschrieben werden kann. */
  private async captureStillThere(cap: CapturedSelection): Promise<boolean> {
    if (!this.app.vault.getFileByPath(cap.path)) return false;
    return aroundSelection(await readNoteText(obsidianWritePorts(this.app), cap.path), cap) !== undefined;
  }

  /** Schreibt das Ergebnis über den Kit-Weg „Markierung ersetzen“ (`acceptPanel`, Ziel `selection`): findet die Markierung wieder,
   *  lehnt den Lesemodus und eine geänderte Stelle ab und schreibt atomar. Erfolg bleibt still wie bisher, eine Ablehnung steht als Notice.
   *  `fromModel`: der Text ist die Antwort eines Modells. Er bleibt Text; was in der Markierung schon genauso stand, bleibt, wie es war. */
  private async writeSelection(cap: CapturedSelection, text: string, fromModel: boolean): Promise<void> {
    const lang = getLang() === "de" ? "de" : "en";
    const out = await acceptPanel({
      app: this.app,
      ports: obsidianWritePorts(this.app),
      lastEditor: () => mainMarkdownView(this.app)?.view ?? null,
      strings: lang === "de" ? ACCEPT_STRINGS_DE : ACCEPT_STRINGS_EN,
      readingMode: "refuse",
    }, { compute: (current, around) => ({ ok: true, text: fromModel ? quietNote(text, current ?? "", parseYaml, around) : text }) }, cap, "refine");
    if (!out.ok) new Notice(out.message);
  }

  /** Aktueller Bereitschaftszustand — vom Sidebar-Panel gelesen. */
  reformatReadiness(): ReformatReadiness {
    return this.lastReadiness;
  }

  /** Der eine Prüfweg für das Gespeicherte, samt Migrationen: Start und externe Änderung. */
  private async readSettings(loaded: StoredSettings, before?: VaultRagSettings): Promise<void> {
    const stored = readStoredFields(loaded);
    this.settings = { ...mergeSettings(DEFAULT_SETTINGS, loaded as Partial<VaultRagSettings> | null), ...stored.fields };
    if (stored.dropped.includes("exclude")) this.settings.excludeUnconfirmed = true;
    // Nur frisch: vorhandene Notizen tragen den bisherigen Abschnitt, ein neuer Name legte einen zweiten an.
    if (loaded === null && getLang() !== "de") this.settings.linkHeading = "Related notes";
    // Wahl je Funktion, vor dem ersten `await`: sonst folgte Smart Apply so lange dem Chat.
    adoptFunctionChoices(this.settings);
    // Kam die Datei von außen, ist sie das neue Ziel eines Zurücksetzens laufender Wahlen.
    for (const [id, state] of Object.entries(this.choiceWrites ?? {})) state.saved = functionChoice(this.settings.functions, id);
    // Statusleiste: ein gespeicherter Boolean gilt (auch `false`), alles andere (Schlüssel fehlt, kein Boolean) fällt auf die Vorgabe „an“ (Kit `statusBarEnabled`).
    this.settings.showStatusBar = statusBarEnabled(this.settings.showStatusBar);
    // Vorlagen-Ordner (E10): ein gespeicherter Wert, der dem Ordner von Obsidian gleicht, war nur die frühere Vorgabe und wird geleert; ein abweichender bleibt als Übersteuerung.
    this.settings.templateDir = templateDirToStore(this.settings.templateDir, await readTemplatesFolder(this.app));
    // Migration: der Prä-0.26-Chat-System-Prompt war hart deutsch und wurde beim ersten
    // Speichern in jede data.json kopiert. Wer ihn nie angefasst hat, bekommt jetzt den
    // sprachabhängigen Default (leeres Feld) statt eines deutschen Satzes in englischer UI.
    this.settings.chatSystemPrompt = migrateSystemPrompt(this.settings.chatSystemPrompt);
    this.settings.reformatPrompts = readReformatPrompts(this.settings.reformatPrompts);
    // Verlauf vergangener Chats: ein Wert, der keine Zahl ist, bleibt aus (0), nie die 50 des Kits; eine Zahl wird auf 0 bis 500 begrenzt.
    normalizeChatArchiveSettings(this.settings, clampChatKeep);
    normalizeEmbedThrottle(this.settings);
    // Migration: alte Einzel-Endpoint-Settings und Prä-0.19-String-Listen → EndpointConfig-Listen. Nicht `loadLlmSettings`: Es kennt das alte Einzelfeld der Adresse nicht
    // und lässt eine leere Liste leer, hier steht dann wieder die Vorgabe-Zeile.
    const embeddingList = migrateEndpointListChecked(loaded?.embeddingEndpoint, loaded?.embeddingEndpoints);
    const chatList = migrateEndpointListChecked(loaded?.chatEndpoint, loaded?.chatEndpoints);
    this.settings.embeddingEndpoints = embeddingList.list;
    this.settings.chatEndpoints = chatList.list;
    if (embeddingList.dropped > 0) stored.dropped.push("embeddingEndpoints");
    if (chatList.dropped > 0) stored.dropped.push("chatEndpoints");
    // Nur melden, nicht deswegen speichern: So bleibt der Wert in der Datei, bis der Nutzer etwas ändert.
    if (stored.dropped.length > 0) {
      console.warn("vault-retrieval: Einstellungen in data.json nicht lesbar, Vorgabe gilt:", stored.dropped.join(", "));
      new Notice(t("settings.dropped", stored.dropped.join(", ")), 10000);
    }
    // Tiefe Kopie: die Default-Einträge sind jetzt veränderliche Objekte — eine flache Kopie
    // teilte sie mit DEFAULT_SETTINGS, und ein späteres `cfg.apiKey = …` schriebe ein Geheimnis
    // in die Modul-Defaults.
    if (!this.settings.embeddingEndpoints.length) this.settings.embeddingEndpoints = DEFAULT_SETTINGS.embeddingEndpoints.map(c => ({ ...c }));
    if (!this.settings.chatEndpoints.length) this.settings.chatEndpoints = DEFAULT_SETTINGS.chatEndpoints.map(c => ({ ...c }));
    // Migration (0.31.0): das globale Modellfeld ist entfallen — der alte Wert wandert in jede
    // Zeile ohne eigenes Modell. Läuft NACH dem Default-Fallback, damit ein leeres data.json
    // die Default-Zeile (die ihr Modell schon trägt) nicht überschreibt.
    this.settings.embeddingEndpoints = fillMissingRowModels(this.settings.embeddingEndpoints, loaded?.embeddingModel);
    this.settings.chatEndpoints = fillMissingRowModels(this.settings.chatEndpoints, loaded?.chatModel);
    // mergeSettings kopiert unbekannte Alt-Schlüssel aus data.json mit (Object.assign kennt keine
    // Schemagrenze) — ohne diesen Schritt liefe die Migration bei JEDEM Start erneut (Docblock).
    const hadLegacyGlobalModels = LEGACY_GLOBAL_MODEL_KEYS.some((k) => k in this.settings);
    stripLegacyGlobalModels(this.settings);
    // Das frühere `uiCollapsed` (Auf-/Zu-Zustand der Settings-Sektionen, ohne Leser seit der deklarativen Seite) bleibt sonst bis zum nächsten Speichern in data.json.
    delete (this.settings as { uiCollapsed?: unknown }).uiCollapsed;
    // sonst bleiben die Alt-Schlüssel bis zum nächsten beliebigen Speichern in data.json — die
    // Migration ist idempotent, aber die CHANGELOG-Zusage "entfernt" wäre bis dahin unwahr.
    if (hadLegacyGlobalModels) await this.saveSettings();
    // MCP-Token (einzelner Wert) in den Schlüsselbund; erzeugt wird nur bei `empty` (ensureMcpToken). Das Token
    // bleibt im Speicher (`settings.mcpToken`), `saveSettings` schreibt nur `mcpTokenInFile` in die Datei.
    // Die Kennung trägt ein Vault-Salz (am Telefon kann der Schlüsselbund für alle Vaults gemeinsam sein, siehe `secret-link`). Der alte Eintrag bleibt; ein neuer Vault beginnt mit der festen Kennung.
    // Trägt die fremde Datei kein Salz (ältere Fassung auf dem anderen Gerät), bleibt das laufende.
    const file = settingsFile(this.plugin);
    // Das Token gilt nur für diesen Vault und hat keinen Server, an dem ein fremder Vault zu erkennen wäre: Ohne data.json ist es ein neuer Anfang.
    if (file === "missing") this.deviceSecrets.forget();
    const salt = this.deviceSecrets.vaultSalt(this.settings.vaultSalt, file, before?.vaultSalt);
    this.settings.vaultSalt = salt.salt;
    const fixed = this.mcpSecretId();
    const linked = this.settings.mcpTokenSecretId || (file === "missing" ? fixed : secretIdFor(this.manifest.id, "mcp-token"));
    const found = this.deviceSecrets.resolve({ account: "mcp-token", target: "mcp-token", fixed, linked, previous: this.settings.mcpTokenPreviousSecretId });
    this.settings.mcpTokenSecretId = found.id;
    this.settings.mcpTokenPreviousSecretId = found.previous;
    if (found.notice === "conflict") new Notice(t("main.mcpTokenConflict"), 10000);
    // Ein vorhandener Eintrag gilt vor dem Klartext-Altwert in data.json; ohne einen geht der Klartext unter die feste Kennung.
    const mcpLoaded = loadSecretValue(this.settings.mcpToken, this.mcpSecretStore(), this.hasSecret(found.id) ? found.id : fixed);
    if (mcpLoaded.state === "migrated") this.settings.mcpTokenSecretId = fixed;
    this.settings.mcpToken = mcpLoaded.value;
    this.mcpTokenInFile = mcpLoaded.persisted;
    if (mcpLoaded.error) console.warn("vault-retrieval: MCP-Token im Schluesselbund:", mcpLoaded.error);
    if (mcpLoaded.dirty || salt.changed || found.changed) await this.saveSettings();
    // Schlüssel in den Schlüsselbund (beide Listen), unabhängig vom Manager: mit installiertem
    // Manager migriert weder der Kit-Resolver noch die Listen-UI (renderLocalList läuft nur ohne
    // Manager). Muss VOR dem ersten Embedder stehen, sonst startet er mit einer Zeile ohne Schlüssel.
    // `other`: der Namensraum gilt je Plugin, nicht je Liste — sonst überschreibt die eine Liste den Schlüssel der anderen.
    const embSecrets = migrateLocalEndpoints(this.app, this.manifest.id, this.settings.embeddingEndpoints, { other: this.settings.chatEndpoints });
    const chatSecrets = migrateLocalEndpoints(this.app, this.manifest.id, this.settings.chatEndpoints, { other: embSecrets.list });
    if (embSecrets.changed) this.settings.embeddingEndpoints = embSecrets.list;
    if (chatSecrets.changed) this.settings.chatEndpoints = chatSecrets.list;
    if (embSecrets.changed || chatSecrets.changed) await this.saveSettings();
    // Anfrage-Profile: `request` feldweise pruefen (ungueltige Werte fallen auf das Profil und
    // werden gemeldet, nie still verworfen), dann die vier Alt-Regler hineinziehen und entfernen.
    const { settings: requestRaw, dropped } = sanitizeRequestSettings((loaded as { request?: unknown } | null)?.request);
    const legacy = migrateLegacySampling(loaded ?? {}, requestRaw);
    this.settings.request = legacy.request;
    stripLegacySampling(this.settings);
    if (dropped.length > 0) {
      console.warn("vault-retrieval: ungueltige Anfrage-Einstellungen zurueckgesetzt:", dropped.join(", "));
      new Notice(t("request.dropped", String(dropped.length)));
    }
    if (legacy.overridesCreated) new Notice(t("request.legacyOverride"));
    if (legacy.touched || dropped.length > 0) await this.saveSettings();
    // Ergibt frische Objekte, nie die der Vorgabe (wie die tiefe Kopie der Endpunkt-Listen oben).
    this.settings.embeddingChoice = sanitizeChoice(this.settings.embeddingChoice);
    this.settings.chatChoice = sanitizeChoice(this.settings.chatChoice);
  }

  /** Die Warteliste dieses Geräts. Lässt sich keine Kennung festhalten, teilen sich solche Geräte einen Namen; auch das ist unschädlich (`PendingQueue`). */
  private createPendingQueue(): PendingQueue {
    const device = loadOrCreateDeviceId(this.app, `${this.manifest.id}-device-id`) ?? "unknown";
    return new PendingQueue(this.app.vault.adapter, `${pluginDir(this)}/pending-${device}.json`, {
      file: `${this.settings.indexDir}/pending.json`,
      imported: createDeviceStore(this.app, this.manifest.id).value("pending-imported", deviceFlag(false)),
    });
  }

  /** Der Index-Ordner kam von außen: die Datei selbst kann noch unterwegs sein. Dann bleibt der Indexer schreibgeschützt, bis `maybeReload` sie sieht. */
  private async rebindIndexDir(): Promise<void> {
    this.expireHeldOffer();
    this.isSwitchingIndexDir = true;
    try {
      const dir = this.settings.indexDir;
      const hadIndex = this.index !== null || !this.indexHealthy;
      this.liveIndexer = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), dir, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), this.embeddingModelInUse, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
      if (hadIndex && !(await this.app.vault.adapter.exists(`${dir}/${CONTAINER_FILE}`))) {
        this.index = null;
        this.stampGap.load([], []);
        this.liveIndexer.markUnready();
        this.indexHealthy = false;
        this.syncProgress();
      } else {
        await this.loadIndex();
      }
    } finally {
      this.isSwitchingIndexDir = false;
    }
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  async reloadSettings(data: Record<string, unknown>): Promise<void> {
    const before = this.settings;
    await this.readSettings(data, before);
    this.pause.refresh();   // bestätigt auf einem anderen Gerät, oder dort neu begonnen
    // Den Index-Ordner hat das andere Gerät schon verschoben: hier nur neu binden und laden, nichts migrieren oder löschen.
    if (before.indexDir !== this.settings.indexDir) await this.rebindIndexDir();
    this.emb.invalidate();
    this.llm.invalidate();
    void this.resolveAndReconnectEmbedder().catch(() => undefined);
    void this.resolveAndReconnectChat().catch(() => undefined);
    this.setStatusBarVisible(this.settings.showStatusBar);
    this.refreshIndexFolderHiding();
    this.refreshModelBars({ models: true });
    if (before.mcpEnabled !== this.settings.mcpEnabled || before.mcpPort !== this.settings.mcpPort || before.mcpToken !== this.settings.mcpToken) await this.restartMcpServer();
    this.settingTab?.update();
  }

  async onload() {
    this.addChild(this.markdownComponent);
    initPluginLanguage();
    // Prä-0.19-data.json trägt die Endpunkte als blanke URL-Strings (und noch älter als
    // Einzelfeld) — hier ehrlich getypt, migriert wird gleich darunter.
    await this.readSettings(await this.loadData() as StoredSettings);
    // Die Vorgabe kennt die ausgeschlossenen Pfade der Person nicht mehr. In data.json, damit es auch auf den anderen Geräten gilt.
    if (startedOver(this.plugin)) { this.settings.excludeUnconfirmed = true; await this.saveSettings(); }
    this.pause.refresh();
    // Synchron mit dem ersten Listen-Eintrag starten, damit LiveIndexer und Embedder nie undefined sind;
    // das Auflösen des aktiven Endpoints folgt asynchron am Ende von onload.
    const e0 = this.hydratedEmbeddingEndpoints()[0] ?? { url: "" };
    this.embeddingModelInUse = rowModel(e0);
    this.emb = createLlmConnection({
      app: this.app,
      pluginId: this.manifest.id,
      caller: "vault-retrieval",
      capability: "embedding",
      // Zusage: Text geht nur an den gewählten Endpunkt. Fällt er aus (abgeschaltet, gelöscht, ohne Schlüssel), springt keiner ein (`strictChoice`). Gilt auch beim Einbetten des ganzen Vaults.
      strictChoice: true,
      lang: () => getLang(),
      getSettings: () => ({ endpoints: this.settings.embeddingEndpoints, choice: this.settings.embeddingChoice }),
      otherEndpoints: () => this.settings.chatEndpoints,
      // Erst in die Settings schreiben, dann speichern: die Endpunkt-Liste liest ihre Zeilen danach zurück.
      persist: (patch) => {
        if (patch.endpoints) this.settings.embeddingEndpoints = patch.endpoints;
        if (patch.choice) this.settings.embeddingChoice = patch.choice;
        return this.saveSettings();
      },
      // Modell-Guard: ein Endpunkt mit fremdem Embedding-Modell darf den geladenen Index NICHT bedienen
      // (anderer Vektorraum, stille Vergiftung). Das Kit kennt den Index nicht — diese Closure liest ihn live.
      accept: (_cfg, model) => embeddingModelMatchesIndex(model, this.indexedModel())
        ? true : { skip: this.indexedModel() ?? "" },
      isSearchOnly: (cfg) => this.searchOnlyEndpoint !== null && normalizeEndpoint(cfg.url) === this.searchOnlyEndpoint,
      onResolved: (r) => { this.applyEmbeddingResolution(r); },
      // Fremdes Modell bettet nur der ausdrückliche Voll-Reindex ein; sonst gelangen keine Vektoren eines anderen Raums in Index und Suche,
      // auch wenn der Endpunkt zwischen Prüfung und Aufruf wechselt.
      rejectSkippedModel: () => this.embedOp !== "reindex",
    });
    this.llm = createLlmConnection(chatConnectionOptions({
      app: this.app,
      pluginId: this.manifest.id,
      settings: () => this.settings,
      save: () => this.saveSettings(),
      lang: () => getLang(),
      onResolved: (r) => { void this.applyChatResolution(r); },
    }));
    // `strictChoice`: fällt der gewählte Endpunkt aus, nennt die Meldung den Grund des Managers statt nur „kein Endpunkt“.
    this.chatClient = new ChatClient(this.llm, (source) => source.kind !== "manager" || source.config !== null || source.reason === undefined || source.reason === "no-endpoint"
      ? null : new Error(managerErrorText(resolveLlmConnectionStrings({ lang: getLang() }), source.reason)));
    this.saLlm = createLlmConnection(smartApplyConnectionOptions({
      app: this.app,
      pluginId: this.manifest.id,
      settings: () => this.settings,
      save: () => this.saveSettings(),
      lang: () => getLang(),
    }));
    this.saClient = this.newSmartApplyClient(this.saLlm);
    this.archive = createChatArchive({
      adapter: chatArchiveAdapter(this.app),
      folder: () => this.settings.chatFolder,
      defaultFolder: `${this.manifest.name}/Chats`,
      keep: () => this.settings.chatKeep,
      plugin: this.manifest.id,
      configDir: this.app.vault.configDir,
      normalizePath,
      onError: (message) => { new Notice(message); },
    });
    // Embedder und LiveIndexer immer als Paar mit DEMSELBEN Modell bauen: der Resolver läuft
    // fire-and-forget am Ende von onload, der modify-Listener kann davor feuern.
    this.liveIndexer = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), this.settings.indexDir, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), this.embeddingModelInUse, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
    this.pendingQueue = this.createPendingQueue();
    this.facade = this.facadeFor("api");
    // Sofort nach der Facade setzen: sobald das Plugin-Objekt in app.plugins.plugins auftaucht,
    // soll `api` da sein — ein Konsument darf es nie halb initialisiert antreffen.
    this.api = createVaultRetrievalApi(
      this.facade,
      () => this.index,
      () => this.embeddingProgress.reindex !== null,
      {
        enabled: () => this.settings.integratorEnabled,
        propose: async (p) => {
          let text: string;
          try { text = await this.app.vault.adapter.read(p); } catch { return { kind: "not-indexed" }; }
          return proposeLinks(p, text, this.proposeDeps());
        },
        apply: (p, tgt, noteHash) => this.applyLinkNow(p, tgt, noteHash),
      },
      () => this.pause.isPaused(),
      linkStructure(this.app, () => this.settings.exclude),
    );

    this.settingTab = new VaultRagSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    // File-Events
    this.register(() => { this.handOverPendingEmbeds(); });
    this.registerEvent(this.app.vault.on("modify", (file: TAbstractFile) => {
      if (!(file instanceof TFile)) return;
      if (file.extension !== "md") return;
      this.scheduleEmbed(file.path);
    }));
    // `create` erst nach dem Layout: beim Öffnen des Vaults meldet Obsidian jede vorhandene Datei als neu angelegt. Ohne diesen Hörer kam eine Notiz, die ein anderes
    // Programm löscht und neu anlegt (Spiegel, git, Sync), nie in den Index zurück: `delete` nahm die Zeile, und für die neue Datei kommt kein `modify`.
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(this.app.vault.on("create", (file: TAbstractFile) => {
        if (!(file instanceof TFile)) return;
        if (file.extension !== "md") return;
        this.scheduleCreated(file.path);
      }));
    });
    this.registerEvent(this.app.vault.on("delete", (file: TAbstractFile) => {
      if (!(file instanceof TFile)) return;
      if (file.extension !== "md") return;
      void this.handleDelete(file.path);
    }));
    followSnapshotRenames(this.plugin);
    this.registerEvent(this.app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
      if (!(file instanceof TFile)) return;
      if (file.extension !== "md") return;
      void this.handleRename(file.path, oldPath);
    }));

    await this.pendingQueue.load();
    await this.loadIntegratorStore();
    // Obsidian liest die Notizen erst nach den Plugins ein: Gegen den Vault gehalten und gesichert wird der Index in `checkIndexAtStart`.
    await this.loadIndex({ compare: false });

    // Index-Refresh nach Sync (30s) + Pending-Drain (60s)
    this.registerInterval(window.setInterval(() => void this.maybeReload(), 30000));
    this.registerInterval(window.setInterval(() => { void this.maybeDrainPending(); void this.offerCompletion(); }, 60000));
    // Pause: Änderungen (auch aus einem anderen Vault-Fenster derselben Instanz über das `storage`-Event) laufen hier zusammen.
    this.register(this.pause.subscribe((paused) => this.onPauseChange(paused)));
    this.registerDomEvent(window, "storage", (e: StorageEvent) => { if (e.key === EMBEDDING_PAUSE_KEY || e.key === null) this.pause.refresh(); });

    if (this.settings.smartApplyEnabled) {
      this.smartApply = new SmartApply(
        {
          read: (p) => this.app.vault.adapter.read(p),
          parseYaml,
          swap: (p, expected, next) => this.swapNoteText(p, expected, next),
          listTemplates: async () =>
            templateFilesUnder(this.app.vault.getMarkdownFiles().map(f => f.path), await this.templateFolder()),
          typeOf: async (p) => extractType(await this.app.vault.adapter.read(p)),
          embed: async (text) => {
            const e = await this.facadeFor("smart-apply").embedNote(machineReadText(text)); // ganze Notiz in Chunks wie der Index, nicht als ein Text (den der Server still kürzt)
            if (e.kind !== "vec") throw new Error(e.kind === "empty" ? "empty note" : t(e.kind === "paused" ? "main.embedderPaused" : e.kind === "wrong-model" ? "panel.search.wrongModel" : "main.embedderOffline"));
            return e.vec;
          },
          // Weiterhin gebraucht: detectType() (template_matcher.ts) ruft deps.search() für den
          // RAG-Typ-Vote auf — entgegen der Planannahme kein toter Code (SEAM-VERTRAG 3, auto-detect
          // im leeren-templatePath-Pfad von proposeSmartApply). Läuft über die Fassade (searchVector,
          // der einzige interne Low-Level-Pfad mit exclude-Override); opts (inkl. `exclude` mit dem
          // wirksamen Vorlagenordner) wird vollständig durchgereicht.
          templateDir: () => this.templateFolder(),
          search: (vec, opts) => {
            const r = this.facadeFor("smart-apply").searchVector(vec, opts);
            return r.kind === "hits" ? r.hits : [];
          },
          app: () => this.app,
        },
        () => this.smartApplyRoute().client,
        () => this.smartApplyParams(),
      );
      this.templateRanker = new TemplateRanker({
        read: (p) => this.app.vault.adapter.read(p),
        stat: async (p) => { const s = await this.app.vault.adapter.stat(p); return { mtime: s?.mtime ?? 0 }; },
        listTemplates: async () =>
          templateFilesUnder(this.app.vault.getMarkdownFiles().map(f => f.path), await this.templateFolder()),
        // Persistierter Vault-Vektor (note-level) — wie der RAG-Retriever; spart das Neu-Einbetten
        // indexierter Vorlagen/Notizen komplett.
        indexVector: (p) => this.index?.vectorFor(p) ?? null,
        embed: async (text) => {
          const e = await this.facadeFor("template-ranker").embedNote(machineReadText(text)); // ganze Notiz in Chunks wie der Index, nicht als ein Text (den der Server still kürzt)
          if (e.kind !== "vec") throw new Error(e.kind === "empty" ? "empty note" : t(e.kind === "paused" ? "main.embedderPaused" : e.kind === "wrong-model" ? "panel.search.wrongModel" : "main.embedderOffline"));
          return e.vec;
        },
      });
    }

    this.addCommand({
      id: "pause-embedding",
      name: t("command.pauseEmbedding"),
      checkCallback: (checking) => { if (this.pause.isPaused()) return false; if (!checking) this.setEmbeddingPaused(true); return true; },
    });
    this.addCommand({
      id: "resume-embedding",
      name: t("command.resumeEmbedding"),
      checkCallback: (checking) => { if (!this.pause.isPaused()) return false; if (!checking) this.setEmbeddingPaused(false); return true; },
    });
    this.addCommand({
      id: "show-embedding-requests",
      name: t("command.showEmbeddingRequests"),
      callback: () => {
        const rows = this.embedCounter.snapshot();
        new Notice(rows.length === 0 ? t("main.embedRequestsNone") : rows.map(r => `${r.label}: ${r.requests} (${r.perMinute}/min)`).join("\n"), 12000);
      },
    });
    this.addCommand({
      id: "reindex-vault",
      name: t("command.reindexVault"),
      callback: () => void this.reindexVault(),
    });

    // Bewusst `callback` und nicht `checkCallback`: ein Command, der aus der Palette VERSCHWINDET,
    // sieht fuer den Nutzer aus, als gaebe es die Funktion nicht (dokumentierte Gotcha dieses
    // Repos am `editorCallback`). Er bleibt auffindbar und erklaert per Notice, warum er gerade
    // nichts tut — die Frage „kann ich das ueberhaupt abbrechen?" beantwortet man nur so.
    this.addCommand({
      id: "cancel-reindex",
      name: t("command.cancelReindex"),
      callback: () => { if (!this.cancelIndexRun()) new Notice(t("main.noReindexRunning")); },
    });

    this.addCommand({
      id: "heal-index",
      name: t("command.healIndex"),
      callback: () => void this.healVault(),
    });

    this.addCommand({
      id: "restore-index-backup",
      name: t("command.restoreBackup"),
      callback: () => void (async () => { new RestoreBackupModal(this.app, await this.listBackups(), (n) => void this.restoreBackup(n)).open(); })(),
    });

    this.statusBar = createStatusBarItem({
      plugin: this.plugin,
      visible: this.settings.showStatusBar,
      text: null,
      // Während der Pause ist der Eintrag ein Knopf (Zustands-Knopf-Regel §8: Text + `aria-pressed`, nie nur Farbe).
      onCreate: (el) => {
        el.addEventListener("click", () => { if (this.pause.isPaused()) this.setEmbeddingPaused(false); });
        el.addEventListener("keydown", (e: KeyboardEvent) => {
          if (!this.pause.isPaused() || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault(); this.setEmbeddingPaused(false);
        });
      },
      render: (el) => this.statusPauseAttrs(el, this.pause.isPaused()),
    });
    this.updateStatusBar();
    if (this.pause.isPaused()) this.onPauseChange(true);   // die Pause überlebt den Neustart: Anzeige sofort wieder da
    this.refreshIndexFolderHiding();
    this.registerCli();

    // Aktiven Endpoint aus den Fallback-Listen auflösen (erster erreichbarer gewinnt).
    void this.resolveAndReconnectEmbedder();
    void this.resolveAndReconnectChat();
    // Der Manager kann jederzeit installiert, deaktiviert oder umkonfiguriert werden. Seit Kit 0.61.0 zieht das Abo nach,
    // wenn er erst nach diesem Plugin erscheint (Layout-Ready und `layout-change`), und ruft `cb` einmal, sobald er da ist.
    this.register(onEndpointManagerChanged(this.app, () => {
      void this.resolveAndReconnectEmbedder();
      void this.resolveAndReconnectChat();
    }));

    void this.startMcpServerIfEnabled();
    // Über denselben mcpOpChain wie start/restart, damit ein Unload mitten in einem
    // laufenden Start/Restart nicht auf ein Handle race'd, das gerade erst gebunden wird.
    this.register(() => { void this.runMcpOp(() => this.stopMcpServer()); });

    // Hub: EIN registerView statt vier — buildPanels() ans Ende von onload, damit
    // this.smartApply/this.templateRanker (oben im smartApplyEnabled-Block gebaut) bereits existieren.
    this.registerView(VIEW_TYPE_HUB, (leaf: WorkspaceLeaf) => {
      const key = this.hubPanelKey();
      return new VaultRetrievalView(leaf, this.hubPanels.take(key), "related", (panels) => this.hubPanels.give(panels, key));
    });
    this.addRibbonIcon("layers", "Vault Retrieval", () => void this.openHub("related"));
    // Allgemeiner Öffner: ein offener Hub behält seinen Reiter, ein neuer startet auf „Verwandt“ (Vorgabe der Ansicht).
    addOpenSidebarCommand(this, { lang: getLang(), open: () => void openChatLeaf(this.app.workspace, VIEW_TYPE_HUB) });
    this.addCommand({ id: "open-related", name: t("command.openRelated"), callback: () => void this.openHub("related") });
    this.addCommand({ id: "open-semantic-search", name: t("command.openSemanticSearch"), callback: () => void this.openHub("search") });
    this.addCommand({ id: "open-vault-chat", name: t("command.openVaultChat"), callback: () => void this.openHub("chat") });
    this.addCommand({
      id: "new-chat",
      name: t("command.newChat"),
      checkCallback: (checking) => {
        const chat = this.chatPanel();
        if (chat === null) return false;
        if (!checking) chat.newChat();
        return true;
      },
    });
    this.addCommand({
      id: "open-past-chats",
      name: t("command.openPastChats"),
      checkCallback: (checking) => {
        const chat = this.chatPanel();
        if (chat === null) return false;
        if (!checking) chat.openArchive();
        return true;
      },
    });
    // „Denken umschalten“ (Kit, Chat-Kanon): wirkt auf die Modellzeile des sichtbaren Tabs eines offenen Hubs, sonst nennt die Notice den fehlenden Schritt.
    registerThinkingCommand(this, () => this.visibleModelBar(), { strings: { lang: getLang() } });
    this.addCommand({ id: "open-reformat", name: t("command.openReformat"), callback: () => void this.openHub("reformat") });
    if (this.settings.integratorEnabled) {
      this.addCommand({ id: "open-integrator", name: t("command.openIntegrator"), callback: () => void this.openHub("integrator") });
      this.addCommand({ id: "integrator-propose-active", name: t("command.integratorProposeActive"),
        callback: () => void this.proposeActiveNote().then(() => this.openHub("integrator")) });
      this.addCommand({ id: "integrator-propose-scope", name: t("command.integratorProposeScope"),
        callback: () => void this.proposeScope().then(() => this.openHub("integrator")) });
      this.addCommand({ id: "integrator-accept-next", name: t("command.integratorAcceptNext"), callback: () => void this.resolveNextProposal("accept") });
      this.addCommand({ id: "integrator-reject-next", name: t("command.integratorRejectNext"), callback: () => void this.resolveNextProposal("reject") });
      this.addCommand({ id: "integrator-accept-all", name: t("command.integratorAcceptAll"), callback: () => void this.resolveAllProposals("accept") });
      this.addCommand({ id: "integrator-reject-all", name: t("command.integratorRejectAll"), callback: () => void this.resolveAllProposals("reject") });
    }
    this.addCommand({
      id: "smart-apply-active-note",
      name: t("command.smartApplyActiveNote"),
      checkCallback: (checking: boolean) => {
        const f = this.app.workspace.getActiveFile();
        const ok = f instanceof TFile && f.extension === "md" && this.settings.smartApplyEnabled;
        if (ok && !checking) void this.openHub("smart-apply");
        return ok;
      },
    });
    this.addCommand({
      id: "smart-apply-run",
      name: t("command.smartApplyRun"),
      checkCallback: (checking: boolean) => {
        const f = this.app.workspace.getActiveFile();
        const ok = f instanceof TFile && f.extension === "md" && this.settings.smartApplyEnabled;
        if (ok && !checking) void this.openHub("smart-apply").then(() => this.smartApplyPanel?.runFromCommand());
        return ok;
      },
    });

    const templateTools: TemplateToolDeps = {
      app: this.app,
      templateFolder: () => this.templateFolder(),
      ports: () => obsidianWritePorts(this.app),
      client: () => this.smartApplyRoute().client,
      model: () => this.smartApplyModelChoice(),
      pluginId: this.manifest.id,
      excluded: (p) => isExcluded(this.app, this.settings.exclude, p),
    };
    this.addCommand({
      id: "annotate-template",
      name: t("command.annotateTemplate"),
      checkCallback: (checking: boolean) => {
        const f = this.app.workspace.getActiveFile();
        const ok = f instanceof TFile && f.extension === "md" && this.settings.smartApplyEnabled;
        if (ok && !checking) void annotateActiveTemplate(templateTools, f);
        return ok;
      },
    });

    this.addCommand({
      id: "derive-template",
      name: t("command.deriveTemplate"),
      checkCallback: (checking: boolean) => {
        const f = this.app.workspace.getActiveFile();
        const ok = f instanceof TFile && f.extension === "md";
        if (ok && !checking) void deriveTemplateFromActive(templateTools, f);
        return ok;
      },
    });

    this.addCommand({
      id: "reformat-selection",
      name: t("command.reformatSelection"),
      // Bewusst `callback` statt `editorCallback`: editorCallback blendet den Command
      // aus der Palette aus, sobald kein Editor aktiv ist (Lesemodus, Fokus in der
      // Sidebar) — er verschwand dadurch kommentarlos. Jetzt immer sichtbar und
      // selbsterklärend über readinessMessage().
      callback: () => void this.reformatFromCommand(),
    });

    // Der übergebene `editor` dient nur als Sichtbarkeits-Guard; die Aktion löst den
    // aktiven View erneut auf (eine Ausführungs-Wahrheit). In einem Split, in dem der
    // Fokus dem Rechtsklick nicht folgt, meldet sie dann ehrlich „Nichts markiert.".
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor) => {
      if (!editor.getSelection().trim()) return;
      menu.addItem(item => item
        .setTitle(t("command.reformatSelection"))
        .setIcon("pilcrow")
        .onClick(() => void this.reformatFromCommand()));
    }));

    this.watchReformatSelection();

    // Notiz-/Pane-Wechsel bewegt die DOM-Selektion nicht zwingend — ohne dieses Event
    // zeigte das Panel nach einem Wechsel weiter die alte Auswahl als „bereit" an.
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      this.captureSelection();
      this.reformatPanel?.refresh();
      this.refreshModelBars();
    }));

    this.app.workspace.onLayoutReady(() => this.migrateOldLeaves());
    this.app.workspace.onLayoutReady(() => void this.checkIndexAtStart().catch((e) => { console.error("vault-rag: Index beim Start nicht geprüft", e); }));
    // Tote Zeilen (Notiz nicht mehr im Vault): eine erste Beobachtung kurz nach dem Start, danach stündlich; entfernt wird erst nach der Frist (`dead_rows.ts`), nur am Desktop.
    this.app.workspace.onLayoutReady(() => {
      const first = window.setTimeout(() => void this.sweepDeadRows(), 120000);
      this.register(() => window.clearTimeout(first));
      this.registerInterval(window.setInterval(() => void this.sweepDeadRows(), 3600000));
    });
  }

  /** Die Panels des Hubs überleben das Blatt (Chat-Verlauf, Suchtext, Stand von Umformatieren und Smart Apply); s. `PanelPool`. */
  private readonly hubPanels = new PanelPool<HubPanel[]>(() => this.buildPanels());

  /** Was `buildPanels` beim Bauen aus den Einstellungen liest (nicht als Getter) und welche Tabs es baut: ändert es sich, sind zurückgelegte Panels veraltet. */
  private hubPanelKey(): string {
    return [this.settings.chatK, this.settings.smartApplyEnabled, this.settings.integratorEnabled].join("|");
  }

  private buildPanels(): HubPanel[] {
    const panels: HubPanel[] = [
      new RelatedPanel({
        getHits: () => this.currentHits(),
        openPath: this.openPath,
        isPaused: () => this.pause.isPaused(),
      }),
      new SearchPanel({
        search: (q) => this.runSearch(q),
        openPath: this.openPath,
        resume: () => this.setEmbeddingPaused(false),
      }),
      new ChatPanel({
        app: this.app,
        // Die Modellzeile im Kopf des Fensters liest und schreibt die Chat-Verbindung: die Wahl geht in die Zeile des aktiven Endpunkts,
        // mit Manager in `chatChoice` (Kit `setModel`).
        llm: this.llm,
        client: () => this.chatClient,
        assemble: (paths) => buildContext(paths, {
          read: (p) => this.app.vault.adapter.read(p),
          budget: this.settings.contextCharBudget,
        }),
        systemPreamble: (hasContext) => effectiveSystemPrompt(this.settings.chatSystemPrompt, hasContext),
        model: () => this.chatModelInUse,
        openPath: this.openPath,
        inputPosition: () => this.settings.chatInputPosition,
        getActivePath: () => this.app.workspace.getActiveFile()?.path ?? null,
        embed: async (q) => {
          const e = await this.facadeFor("chat-context").embedQuery(q, { role: "document" }); // die „Anfrage“ des Chats ist eine Passage: der Anfrage-Präfix brachte dort nichts (Messlauf 2026-11-26)
          if (e.kind !== "vec") throw new Error("Embedder nicht erreichbar.");  // context_panel fängt → []
          return e.vec;
        },
        search: (vec, n) => {
          const r = this.facadeFor("chat-context").searchVector(vec, { k: n });
          return r.kind === "hits" ? r.hits.map(h => h.path) : [];
        },
        pickNote: async () => (await pickNote(this.app, { strings: { placeholder: t("picker.note.placeholder") } }))?.path ?? null,
        autoK: this.settings.chatK,
        isPaused: () => this.pause.isPaused(),
        thinking: this.thinkingDeps(MODE_CHAT, () => this.chatModelInUse),
        archive: this.archive,
        // Linkschutz der Antworten (Kit `domGuard`): ein Getter, den das Fenster je Antwort ruft, damit ein Umlegen in den Einstellungen ohne Neuaufbau wirkt.
        domGuard: () => ({ allowObsidianLinks: this.settings.allowObsidianLinks, allowLocalImages: this.settings.allowLocalImages }),
        // Das Fenster neutralisiert die Antwort und schützt den DOM selbst (`createStableWriter`): hier nur der Renderer.
        renderMarkdown: (el, md) => MarkdownRenderer.render(this.app, md, el, "", this.markdownComponent),
        enterSends: () => this.settings.enterSends,
      }),
    ];
    if (this.settings.smartApplyEnabled && this.smartApply && this.templateRanker) {
      const smartApplyPanel = new SmartApplyPanel({
        // SEAM-VERTRAG (7): build/reroll tragen templatePath + mode + die Live-Stream-Callbacks der View.
        build: (notePath, templatePath, mode, onToken, onReasoning, onContentReset) => this.proposeSmartApply(notePath, templatePath, mode, onToken, onReasoning, onContentReset),
        accept: (p, selection, auditTrail) => this.smartApply!.persistApply(p, selection, auditTrail),
        reroll: (p, templatePath, mode, onToken, onReasoning, onContentReset) => this.proposeSmartApply(p.notePath, templatePath, mode, onToken, onReasoning, onContentReset),
        openPath: this.openPath,
        abort: () => { this.smartApply?.abort(); },
        activeNotePath: () => {
          const f = this.app.workspace.getActiveFile();
          return f instanceof TFile && f.extension === "md" ? f.path : null;
        },
        app: this.app,
        llm: this.smartApplyModelBarLlm(),
        ping: () => this.smartApplyReady(),
        offlineReason: () => this.smartApplyOfflineReason(),
        rankTemplates: (notePath: string): Promise<TemplateRank[]> => this.templateRanker!.rank(notePath),
        thinking: this.thinkingDeps(MODE_SMART_APPLY, () => this.smartApplyModelInUse, () => this.smartApplyRoute().llm),
        templateDefaultMode: (templatePath: string) => this.templateDefaultMode(templatePath),
      });
      this.smartApplyPanel = smartApplyPanel;
      panels.push(smartApplyPanel);
    }
    if (this.settings.integratorEnabled) {
      const panel = new IntegratorPanel({
        list: () => this.integratorStore.list(),
        activePath: () => this.app.workspace.getActiveFile()?.path ?? null,
        openPath: this.openPath,
        accept: (p, tgt) => this.acceptLink(p, tgt),
        reject: (p, tgt) => this.rejectLink(p, tgt),
        recompute: async (p) => { await this.proposeFor(p); },
        proposeActive: async () => { await this.proposeActiveNote(); },
        proposeScope: async () => { await this.proposeScope(); },
        isBusy: () => this.integratorBusy,
        notify: (text) => { new Notice(text); },
      });
      this.integratorPanel = panel;
      panels.push(panel);
    }
    const reformat = new ReformatPanel({
      getReadiness: () => this.reformatReadiness(),
      run: (def, instruction) => void this.runTransform(def, instruction),
      transforms: () => this.reformatTransforms(),
      app: this.app,
      llm: this.llm,
      thinking: this.thinkingDeps(MODE_REFORMAT, () => this.reformatModelAt(this.llm.endpointKey()) || this.chatModelInUse),
    });
    this.reformatPanel = reformat;
    panels.push(reformat);
    return panels;
  }

  /** Die Modellzeile, die ein offener Hub gerade zeigt, sonst `null`. */
  private visibleModelBar(): PanelModelBar | null {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const bar = leaf.view instanceof VaultRetrievalView ? leaf.view.visibleModelBar() : null;
      if (bar !== null) return bar;
    }
    return null;
  }

  /** Das Chat-Panel eines offenen Hubs, sonst `null`: die Befehle „Start new chat“ und „Open past chats…“ gibt es nur, solange die Ansicht offen ist. */
  private chatPanel(): ChatPanel | null {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const view = leaf.view;
      if (!(view instanceof VaultRetrievalView)) continue;
      const panel = view.panelById("chat");
      if (panel instanceof ChatPanel && panel.isMounted()) return panel;
    }
    return null;
  }

  /** Die Aufbewahrung der vergangenen Chats hat sich geändert: die offenen Chat-Fenster zeichnen den Verlauf-Knopf nach (0 = aus). */
  refreshChatArchive(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const panel = leaf.view instanceof VaultRetrievalView ? leaf.view.panelById("chat") : undefined;
      if (panel instanceof ChatPanel) panel.refreshArchive();
    }
  }

  /** Öffnet den Hub (Tab im Hauptbereich am Mobilgerät, rechte Seitenleiste am Desktop) und zeigt `tab`.
   *  Die Wahl und das Umziehen eines in der Schublade gespeicherten Hubs liegen seit obsidian-kit 0.77.0 im Kit (`openChatLeaf`). */
  async openHub(tab: TabId): Promise<void> {
    const leaf = await openChatLeaf(this.app.workspace, VIEW_TYPE_HUB);
    if (!leaf) return;
    const view = leaf.view;
    if (view instanceof VaultRetrievalView) view.showTab(tab);
  }

  private migrateOldLeaves(): void {
    for (const viewType of [VIEW_TYPE_RELATED, VIEW_TYPE_SEARCH, VIEW_TYPE_CHAT, VIEW_TYPE_SMART_APPLY]) {
      for (const leaf of this.app.workspace.getLeavesOfType(viewType)) leaf.detach();
    }
  }

  /** Aktiven Embedding-Endpoint aus der Fallback-Liste auflösen (erster erreichbarer gewinnt)
   *  und embedder + liveIndexer darauf neu verdrahten. Behält die liveIndexer-Verdrahtung. */
  /** Kopien der Embedding-Liste mit `apiKey` aus dem Schlüsselbund. Nur für Clients: nie in
   *  `settings.*` zurückschreiben, sonst steht der Schlüssel beim nächsten Speichern wieder in data.json. */
  hydratedEmbeddingEndpoints(): EndpointConfig[] {
    return hydrateLocalEndpoints(this.app, this.manifest.id, this.settings.embeddingEndpoints);
  }

  /** Embedding-Verbindung neu auflösen (erste Zeile, die erreichbar ist, ein Modell trägt und zum Index passt, gewinnt;
   *  sonst die erste erreichbare mit Modell — der bewusste Modellwechsel — mit Notice). Die Übernahme in LiveIndexer
   *  und Anzeige macht `applyEmbeddingResolution`, das die Verbindung nach JEDER abgeschlossenen Auflösung ruft, auch
   *  nach der aus Liste und Wahl im Einstellungs-Tab: hier nur anstoßen, nicht ein zweites Mal übernehmen. */
  async resolveAndReconnectEmbedder(): Promise<void> {
    this.drainBlock = null;   // anderer Endpunkt oder neue Einstellung: der nächste Drain darf sofort
    this.drainRetry.clear();
    this.drainSilentReported = false;
    await this.emb.resolve({ force: true });
  }

  /** Übernimmt eine abgeschlossene Auflösung: welcher Endpunkt als „aktiv“ gilt, mit welchem Modell der LiveIndexer
   *  gebaut wird (Embedder und LiveIndexer/Manifest MÜSSEN dasselbe Modell nennen), und die Meldung zu übersprungenen
   *  Endpunkten. Synchron, damit der Aufrufer von `resolve` danach den übernommenen Stand sieht. */
  private shownEmbeddingFailure: string | null = null;

  private applyEmbeddingResolution(r: EmbeddingResolution): void {
    const indexModel = this.indexedModel();
    const cfg = r.source.config;
    // Ohne aufgelösten Endpunkt bleibt die Zeile mit passendem Modell (sonst die erste) als Modellangabe des LiveIndexers
    // stehen — nie ein leeres Modell: leer passt auf alles und schaltet den Modell-Guard beim nächsten Persist ab.
    let m = cfg ? (r.source.sentModel || r.source.model).trim() : "";
    // Mit Manager und ohne Endpunkt (z. B. gewählter aus, `strictChoice`) bleibt das bisherige Modell: leer passte auf alles, und Umbenennen/Löschen scheiterten am Schreibschutz.
    if (!cfg && findEndpointManager(this.app)) m = indexModel || this.embeddingModelInUse;
    // Fällt der gewählte Endpunkt aus (`strictChoice`), sagt eine Meldung je Grund warum; Suche und Index melden sonst nur „nicht erreichbar“.
    const why = !cfg && r.source.kind === "manager" && r.source.reason !== undefined && r.source.reason !== "no-endpoint" ? r.source.reason : null;
    // Antwortet nur der Server eines Endpunkts nicht, nennt die Meldung ihn und nicht den Manager.
    const down = why === null ? undefined : r.source.downUrl;
    const failure = why === null ? null : down === undefined ? why : `${why} ${down}`;
    if (why !== null && failure !== this.shownEmbeddingFailure && this.settings.endpointNotices) {
      const strings = resolveLlmConnectionStrings({ lang: getLang() });
      new Notice(down === undefined ? managerErrorText(strings, why) : t("main.endpointDown", publicUrl(down).url), 8000);
    }
    this.shownEmbeddingFailure = failure;
    if (!cfg && !findEndpointManager(this.app)) {
      const rows = this.hydratedEmbeddingEndpoints();
      const fits = rows.find((row) => rowModel(row) !== "" && embeddingModelMatchesIndex(rowModel(row), indexModel)) ?? rows[0];
      m = fits ? rowModel(fits) : "";
    }
    this.activeEmbeddingEndpoint = r.state === "active" && cfg ? normalizeEndpoint(cfg.url) : null;
    if (this.activeEmbeddingEndpoint !== null) this.embeddingReachedThisSession = true;
    if (this.drainBlock && this.activeEmbeddingEndpoint !== null && this.activeEmbeddingEndpoint !== this.drainBlock.endpoint) this.drainBlock = null;   // ein anderer Server ist eingesprungen
    this.searchOnlyEndpoint = r.state === "skipped-model" && r.source.kind === "local" && cfg ? normalizeEndpoint(cfg.url) : null;
    this.embeddingModelMismatch = r.state === "skipped-model";
    // Der Indexer trägt nur das Modell, nie die URL (sein Embedder löst den Endpunkt bei jedem Aufruf selbst auf): ohne Modellwechsel bliebe ein Neusäen ein Austausch
    // gegen einen gleichen — und höbe einen gesetzten Schreibschutz (`markUnready`) auf. Jeder Bau eines Indexers nimmt `embeddingModelInUse`, der Vergleich ist also der mit seinem Modell.
    const modellWechsel = m !== this.embeddingModelInUse;
    this.embeddingModelInUse = m;
    // Die DURCHSETZUNG des Modell-Schutzes hängt nicht hier, sondern an der Schreiboperation
    // (LiveIndexer.persist → assertModelSafeToPersist, Wahrheit aus dem Container auf Platte).
    // Der Skip ist reine Prävention: ein unpassender Endpunkt wird gar nicht erst aktiv.
    this.noticeSkippedEmbeddingEndpoints(
      r.skipped.map((s) => `„${s.cfg.url}" (Modell ${s.model})`),
      r.state === "no-model" && cfg ? [cfg.url] : [],
      indexModel,
    );
    if (!modellWechsel) return;
    // Die Stempel gehen mit: ein `VectorIndex` trägt keine, und ein Indexer ohne sie schriebe nach dem nächsten Update für jede nicht angefasste Zeile `[0, 0]`
    // (Welle 27, Task „Stempel gehen verloren …“). Nachgestempelt wird nichts.
    this.liveIndexer = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), this.settings.indexDir, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), m, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
    if (this.index) this.liveIndexer.init(this.index, this.rowStamps);
    else if (this.indexHealthy) this.liveIndexer.markFresh();
    // Gefahrenzustand (indexHealthy=false) → bewusst NICHT markFresh: bleibt not-ready (Schreibschutz).
  }

  /** Klartext-Meldung für Endpunkte, die der Modell-Guard übersprungen hat — im Wortlaut, damit
   *  der Nutzer versteht, warum sein externer Anbieter nicht greift. Enthält NIE den Schlüssel.
   *  Wiederholt sich nicht: erst wenn sich die Menge der Übersprungenen ändert, kommt sie wieder.
   *  Zwei getrennte Ursachen, zwei Signaturen: Modell-Mismatch (`skipped`) und noch-kein-Modell
   *  (`ohneModell`) sind verschiedene Befunde und dürfen sich beim Vergleich nicht überdecken. */
  private noticeSkippedEmbeddingEndpoints(skipped: string[], ohneModell: string[], indexModel: string | undefined): void {
    const signature = skipped.join("|");
    if (signature !== this.lastSkipNotice) {
      this.lastSkipNotice = signature;
      if (skipped.length) {
        new Notice(t("main.embeddingEndpointSkipped", skipped.join(", "), indexModel ?? t("main.unknown")), 10000);
      }
    }
    const noModelSignature = ohneModell.join("|");
    if (noModelSignature !== this.lastNoModelNotice) {
      this.lastNoModelNotice = noModelSignature;
      if (ohneModell.length) {
        new Notice(t("main.embeddingEndpointNoModel", ohneModell.join(", ")), 10000);
      }
    }
  }

  /** Nutzertext für eine Schreib-Blockade — egal ob geworfen (`persist`) oder vorab entschieden
   *  (`checkModelAgainstDisk`). `model-mismatch` bekommt Klartext samt Ausweg; die generische
   *  „Index wirkt beschädigt"-Meldung wäre dort schlicht falsch. Nie mit Schlüssel. */
  private blockedMessage(kind: PersistBlockedError["kind"] | undefined, fallback: string): string {
    if (kind === "model-mismatch") return t("main.blockedModelMismatch");
    if (kind === "incomplete") return t("main.blockedIncomplete");
    return fallback;
  }

  /** Wie `blockedMessage`, nur direkt aus einem gefangenen Fehler — auch aus einem `unknown`
   *  im catch-Block (alles außer `PersistBlockedError` bekommt den Fallback). */
  private persistBlockedMessage(e: unknown, fallback: string): string {
    if (e instanceof PersistBlockedError) {
      // Die allgemeine Meldung „Index wirkt beschädigt“ gilt für jede Art außer `model-mismatch` (shrink, unreadable, not-ready, dim-mismatch): ohne die Art lässt sich am Gerät
      // nicht sagen, welche es war. Zum Nachlesen in der Konsole des Geräts (`app.plugins.plugins["vault-retrieval"].lastPersistBlock`), nie mit Pfad oder Schlüssel.
      this.lastPersistBlock = { kind: e.kind ?? "unknown", at: Date.now() };
      console.warn("vault-retrieval: Schreibschutz, Art:", this.lastPersistBlock.kind);
    }
    return this.blockedMessage(e instanceof PersistBlockedError ? e.kind : undefined, fallback);
  }

  /** Chat-Verbindung neu auflösen (nach einer Listen- oder Wahländerung, beim Öffnen der Einstellungen,
   *  bei einem Manager-Wechsel). Die Verbindung wählt den ersten erreichbaren Endpunkt (lokal) bzw.
   *  fragt den Manager; hier bleibt nur, welcher Endpunkt als „aktiv“ gilt. */
  async resolveAndReconnectChat(): Promise<void> {
    // Kein `invalidate()` nötig: `force` liest die Einstellungen frisch und ersetzt die gemerkte Auflösung,
    // sobald die neue vorliegt (seit Kit 0.51.3 bleibt `source()` auch nach `invalidate()` bis dahin gültig).
    await this.applyChatResolution(await this.llm.resolve({ force: true }));
  }

  /** Übernimmt eine abgeschlossene Auflösung: welcher Endpunkt als „aktiv“ gilt, und die Plugin-Zeilen im
   *  Einstellungs-Tab (Modelldetails, Fähigkeiten) folgen ihr. Gerufen von `resolveAndReconnectChat` UND vom
   *  Kit nach jeder Auflösung, die es selbst anstößt (Endpunkt-Liste, Wahl) — dort läuft sonst nichts von uns. */
  private async applyChatResolution(r: EndpointSourceResult): Promise<void> {
    // Mehrere Läufe können gleichzeitig laufen (Start, Tab öffnen, Manager-Abo, Ping, Kit): nur der jüngste schreibt.
    const gen = ++this.chatReconnectGen;
    const cfg = r.config;
    const before = this.activeChatEndpoint;
    // Lokal heißt aufgelöst erreichbar (die Verbindung pingt jede Zeile). Der Manager nennt auch einen
    // nicht erreichbaren Endpunkt: der zählt erst nach der Probe als aktiv.
    const active = cfg !== null
      && (r.kind === "local" || (await probeSource(r))?.status.reachable === true);
    if (gen !== this.chatReconnectGen) return;
    this.activeChatEndpoint = active && cfg ? normalizeEndpoint(cfg.url) : null;
    this.chatResolvedHook?.();
    // Der Endpunkt kann gewechselt haben (Liste, Manager, Ausfall): die Zeilen zeigen dessen Modelle. Die Liste NUR bei einem Wechsel neu laden: der Abruf löst
    // selbst auf (`llm.models()`), und jede Auflösung ruft hierher zurück: ohne diese Bedingung liefe ein Manager ohne Endpunkt in eine Endlosschleife.
    this.refreshModelBars(this.activeChatEndpoint !== before ? { models: true } : {});
  }

  /** Familie für die Denk-Steuerung eines Panels: weicht das Modell vom aufgelösten ab (Dropdown,
   *  eigenes Smart-Apply-Modell), gilt die Familie DIESES Modells, nicht die des Endpunkts. */
  familyFor(model: string, llm: LlmConnection = this.llm): FamilyId | null {
    const s = llm.source();
    if (model === "" || model === s.model || model === s.sentModel) return s.family;
    return describeModel(model, undefined).family;
  }

  async saveRequestSettings(next: RequestSettings): Promise<void> {
    this.settings.request = next;
    await this.saveSettings();
  }

  /** Denk-Steuerung eines Panels (Kit `thinking-control`): Stufe und Einschalt-Stufe je Modus,
   *  Speichern in `request`. Die Texte entstehen erst beim Zeichnen (`t()` im Aufruf), nie hier. */
  private thinkingDeps(mode: ModeId, modelOf: () => string, llmOf: () => LlmConnection = () => this.llm): Omit<ThinkingControlOptions, "containerEl"> {
    return {
      family: () => this.familyFor(modelOf(), llmOf()),
      backend: () => llmOf().source().backend,
      current: () => thinkingFor(this.settings.request, mode, llmOf().thinkingContext(modelOf())),
      onLevel: () => onLevelFor(this.settings.request, mode),
      setLevel: async (level) => {
        await this.saveRequestSettings(withThinkingLevel(structuredClone(this.settings.request), mode, level, llmOf().thinkingContext(modelOf())));
      },
      // „denkt vermutlich immer“ (Namens-Heuristik aus code-kit, Text aus dem Kit).
      hint: () => (thinkToggleState(modelOf(), thinkingFor(this.settings.request, mode, llmOf().thinkingContext(modelOf())) === "off", this.familyFor(modelOf(), llmOf())).hint === "alwaysGuess"
        ? thinkingAlwaysGuessHint(getLang()) : undefined),
      // Wirkungslos in der Modellzeile (Kit 0.73.0: sie zeigt die Stufen immer als Dropdown); der gespeicherte Schlüssel `request.levelPickerInChat` bleibt in den Daten.
      levelPicker: () => false,
      strings: {
        button: (level) => level === "off"
          ? t("think.button.off")
          : t("think.button.on", requestText("request.level", level)),
        // „aus“ nicht möglich (Gemma 4 auf LM Studio, Claude): Text und Tooltip aus dem Kit, zur Zeichenzeit (Sprache!).
        get offNotPossible() { return thinkingOffTexts(getLang()); },
        level: (l) => requestText("request.level", l),
        get pickerLabel() { return t("think.pickerLabel"); },
        // Namen des Dropdowns (Stufe, Standard des Modells, Kostenhinweis bei xhigh und max) und der gesperrte Eintrag kommen aus dem Kit, zur Zeichenzeit (Sprache!).
        get name() { return thinkingLevelTexts(getLang()).name; },
        get costNote() { return thinkingLevelTexts(getLang()).costNote; },
        get lockedLevel() { return thinkingLevelTexts(getLang()).lockedLevel; },
      },
    };
  }

  /** Modell, das eine Chat-Anfrage tatsächlich mitschickt: die Verbindung kennt es, samt der ausstehenden
   *  Wahl aus dem Dropdown (Kit `modelInUse`, seit 0.53.0). Getter statt Feld, damit eine Wahl sofort wirkt. */
  get chatModelInUse(): string {
    return this.llm.modelInUse();
  }

  /** Womit Smart Apply anfragt: mit gewähltem Endpunkt (und vorhandenem Manager) die eigene Verbindung, sonst die des Chats. */
  smartApplyRoute(): { llm: LlmConnection; client: ChatClient; own: boolean } {
    const own = !!this.smartApplyStored().endpointId && findEndpointManager(this.app) !== null;
    return own ? { llm: this.saLlm, client: this.saClient, own } : { llm: this.llm, client: this.chatClient, own };
  }

  /** Der Client des eigenen Smart-Apply-Endpunkts. Ist die Wahl nicht wirksam (abgeschaltet, gelöscht, ohne Schlüssel), weicht das Kit auf „Automatisch“
   *  des Managers aus; der Notiztext ginge dann an einen nie gewählten Endpunkt. Deshalb wird dann nicht gesendet. */
  private newSmartApplyClient(llm: LlmConnection): ChatClient {
    return new ChatClient(llm, (source) => source.reason === undefined ? null : new Error(this.smartApplyUnavailable(source.reason)));
  }

  /** Klartext dazu, warum der gewählte Smart-Apply-Endpunkt nicht gilt (Smart-Apply-Fehlerbox und Einstellungs-Tab). */
  smartApplyUnavailable(reason: string): string {
    const why = reason === "disabled" ? "smartApply.endpointReason.disabled"
      : reason === "not-found" ? "smartApply.endpointReason.notFound"
        : reason === "secret-missing" ? "smartApply.endpointReason.secretMissing"
          : "smartApply.endpointReason.other";
    return t("smartApply.endpointUnavailable", t(why));
  }

  /** Die gespeicherte Modellwahl, soweit sie gilt: gehört sie zu einem Endpunkt und fehlt der Manager, nimmt Smart Apply den Chat samt dessen Modell. */
  smartApplyModelChoice(): string {
    const stored = this.smartApplyStored();
    if (stored.endpointId && !this.smartApplyRoute().own) return "";
    return stored.model?.trim() ?? "";
  }

  /** Die gespeicherte Smart-Apply-Wahl, auch wenn sie gerade nicht wirkt. */
  private smartApplyStored(): EndpointChoice {
    return functionChoice(this.settings.functions, FUNCTION_SMART_APPLY);
  }

  private storeSmartApply(choice: EndpointChoice): void {
    this.settings.functions = withFunctionChoice(this.settings.functions, FUNCTION_SMART_APPLY, choice);
  }

  /** Das eigene Modell fürs Umformatieren an dem Endpunkt des Chats, der gerade antwortet; leer = Modell des Chats. Eine Wahl von einem anderen Endpunkt
   *  gilt hier nicht: Ihn nach einem Modell zu fragen, das er nicht hat, scheiterte. */
  private reformatModelAt(endpointKey: string | undefined): string {
    return functionModelAt(this.settings.functions, FUNCTION_REFORMAT, endpointKey);
  }

  private smartApplyParams(): { model: string; maxTokens: number } {
    return { model: this.smartApplyModelChoice(), maxTokens: this.settings.smartApplyMaxTokens };
  }

  /** Modellwahl ohne Endpunkt-Gruppen (Zeile ohne Manager, Einstellungs-Tab). Ohne Manager bindet eine neue Wahl an den Chat. */
  async setSmartApplyModel(model: string): Promise<void> {
    await this.keepSmartApplyChoiceOnFailure(async () => {
      this.storeSmartApply({ endpointId: this.smartApplyRoute().own ? this.smartApplyStored().endpointId : "", model });
      await this.saveSettings();
    });
  }

  /** „Automatisch“: Smart Apply folgt wieder dem Chat. */
  async followChatForSmartApply(model = ""): Promise<void> {
    await this.keepSmartApplyChoiceOnFailure(async () => {
      this.storeSmartApply({ model });
      await this.saveSettings();
    });
  }

  /** Je Funktion: zuletzt gespeicherte Wahl und laufende Schreibvorgänge; ein später Fehlschlag darf eine neuere Wahl nicht zurückdrehen. */
  private choiceWrites?: Record<string, { writes: number; running: number; saved: EndpointChoice }>;

  private keepSmartApplyChoiceOnFailure(write: () => Promise<void>): Promise<void> {
    return this.keepChoiceOnFailure(FUNCTION_SMART_APPLY, write);
  }

  /** Scheitert das Speichern, gilt im Speicher wieder, was auf der Platte steht — außer eine neuere Wahl ist schon unterwegs. */
  private async keepChoiceOnFailure(id: string, write: () => Promise<void>): Promise<void> {
    const state = ((this.choiceWrites ??= {})[id] ??= { writes: 0, running: 0, saved: {} });
    if (!state.running) state.saved = functionChoice(this.settings.functions, id);
    const run = ++state.writes;
    state.running++;
    try {
      await write();
    } catch (e) {
      if (run === state.writes) {
        this.settings.functions = withFunctionChoice(this.settings.functions, id, state.saved);
        if (id === FUNCTION_SMART_APPLY) this.saLlm.invalidate();
      }
      throw e;
    } finally {
      state.running--;
    }
  }

  /** Erreichbarkeit des Endpunkts, den Smart Apply wirklich nimmt, mit einem Re-Resolve-Retry wie `chatReady`. */
  private async smartApplyReady(): Promise<boolean> {
    const route = this.smartApplyRoute();
    if (!route.own) return this.chatReady();
    if (await route.client.ping()) return true;
    route.llm.invalidate();
    return route.client.ping();
  }

  /** Der Grund, warum die eigene Smart-Apply-Wahl nicht gilt; `null`, wenn sie gilt oder Smart Apply dem Chat folgt. */
  private async smartApplyOfflineReason(): Promise<string | null> {
    const route = this.smartApplyRoute();
    if (!route.own) return null;
    const reason = (await route.llm.resolve()).reason;
    return reason === undefined ? null : this.smartApplyUnavailable(reason);
  }

  /** Die Verbindung der Smart-Apply-Modellzeile: Endpunkt-Gruppen wie im Chat, die Wahl steht in `functions["smart-apply"]`.
   *  `modelInUse` ist die WAHL: leer heißt „folgt dem Chat“ und zeigt sich als „Automatisch (<Chat-Modell>)“, nicht als dessen Name
   *  (sonst spränge die Anzeige nach „Automatisch“ auf ein Modell). */
  private smartApplyModelBarLlm(): ModelBarConnection {
    const listeners = new Set<() => void>();
    return {
      models: (opts) => this.smartApplyRoute().llm.models(opts),
      source: () => this.smartApplyRoute().own ? this.saLlm.source() : { ...this.llm.source(), defaultModel: this.chatModelInUse },
      modelInUse: () => this.smartApplyModelChoice(),
      setModel: (m) => this.setSmartApplyModel(m),
      endpoints: () => this.llm.endpoints(),
      activeEndpointId: () => this.smartApplyRoute().llm.activeEndpointId(),
      modelsOf: (id, opts) => this.llm.modelsOf(id, opts),
      choice: () => sanitizeChoice({ endpointId: this.smartApplyStored().endpointId, model: this.smartApplyModelChoice() }),
      setChoice: async (c) => {
        const next = sanitizeChoice(c);
        if (next.endpointId) { await this.keepSmartApplyChoiceOnFailure(() => this.saLlm.setChoice(next)); return; }
        // „Automatisch“: die eigene Verbindung wird dafür nicht gefragt, also melden wir selbst.
        await this.followChatForSmartApply(next.model ?? "");
        for (const cb of [...listeners]) cb();
      },
      subscribe: (cb) => {
        listeners.add(cb);
        const off = [this.llm.subscribe(cb), this.saLlm.subscribe(cb)];
        return () => { listeners.delete(cb); for (const f of off) f(); };
      },
    };
  }

  /** Die Smart-Apply-Wahl schlägt das Zeilen-Modell (E1): kennt ein Fallback-Endpunkt den Namen nicht,
   *  scheitert Smart Apply LAUT in seiner Fehlerbox, während der Chat weiterläuft. */
  private get smartApplyModelInUse(): string {
    const route = this.smartApplyRoute();
    return this.smartApplyModelChoice() || (route.own ? route.llm.modelInUse() : this.chatModelInUse);
  }

  /** Die Namen des Modells, mit dem Smart Apply arbeitet (für das Modellprofil): erst der gewählte, dann der gesendete. */
  smartApplyModelNames(): string[] {
    const llm = this.smartApplyRoute().llm;
    const sent = llm.thinkingContext(this.smartApplyModelInUse).model ?? "";
    return sent === "" ? [] : [this.smartApplyModelInUse || llm.source().model, sent];
  }

  /** Embedding-Modell des geladenen Index — für den Modell-Guard der Einstellungs-UI.
   *  Getter statt öffentlichem `index`: die UI braucht genau diesen String, nicht den Index
   *  (VaultRagPluginHost soll eine schmale Vertragsfläche bleiben). */
  get indexEmbeddingModel(): string | undefined {
    return this.indexedModel();
  }

  /** Das Embedding-Modell, das der geladene Index festhält. Ein Index ohne Zeile hält keines fest: sein Stempel stammt von einem Endpunkt, der nie einen Vektor
   *  geliefert hat (llm-setup, 2026-11-03: ein Chat-Modell als Embedding-Endpunkt, dreimal `count: 0`), und der Guard schützte sonst einen Vektorraum mit null Vektoren.
   *  Das gilt für die Auswahl des Endpunkts; die Schreib-Guards des Indexers lesen den Stempel weiter von der Platte (Kit, `readDiskState`). */
  private indexedModel(): string | undefined {
    const m = this.index?.manifest;
    return m && m.count > 0 ? m.embedding_model : undefined;
  }

  /** Passt der Endpunkt nicht zum Index-Modell, wird einmal neu aufgelöst, bevor die Suche ablehnt. */
  private async embeddingWrongModel(): Promise<boolean> {
    if (this.embeddingModelMismatch) await this.resolveAndReconnectEmbedder();
    return this.embeddingModelMismatch;
  }

  /** Embedder-Reachability mit EINEM Re-Resolve-Retry: aktiven pingen; schlägt fehl,
   *  einmal die Fallback-Liste neu auflösen und erneut pingen. Kein Loop.
   *  Public, weil der Settings-Tab denselben Check nutzt (keine Logik-Dopplung). Ob gerade eingebettet werden darf, sagt {@link embedderReady}. */
  async embedderAnswers(): Promise<boolean> {
    if (await this.embedderPing()) return true;
    await this.emb.resolve({ force: true });   // nicht `resolveAndReconnectEmbedder()`: jede Suche bei stummem Server höbe sonst den wachsenden Abstand des Drains auf
    return this.embedderPing();
  }

  /** Darf ein Lauf jetzt einbetten? Solange die ausgeschlossenen Pfade nicht bestätigt sind, nein, auch wenn der Endpunkt antwortet: kein Lauf soll jetzt seine Pfade sammeln und an der Pause warten, sie sollen erst nach der Bestätigung feststehen. */
  private async embedderReady(): Promise<boolean> {
    return this.settings?.excludeUnconfirmed !== true && this.embedderAnswers();
  }

  /** Antwortet der aufgelöste Embedding-Endpunkt? Verschärft: 200 allein genügt nicht — `probeEndpoint` verlangt
   *  die /v1/models-Form. Ohne aufgelösten Endpunkt: nein. */
  private async embedderPing(): Promise<boolean> {
    const cfg = (await this.emb.resolve()).source.config;
    if (!cfg) return false;
    const reachable = (await probeModelList(cfg)).status.reachable;
    if (reachable) this.embeddingReachedThisSession = true;
    return reachable;
  }

  /** Chat-Reachability mit EINEM Re-Resolve-Retry, analog embedderReady. */
  private async chatReady(): Promise<boolean> {
    if (await this.chatClient.ping()) return true;
    await this.resolveAndReconnectChat();
    return this.chatClient.ping();
  }

  /** Blendet den Index-Ordner im Datei-Explorer aus bzw. ein (Kit `folder-hide`, Constructable
   *  Stylesheet — kein <style>-Element, Lint-Regel no-forbidden-elements). Installiert wird einmal
   *  nach `onLayoutReady`, danach nur noch `update`. Ziel sind die Dokumente des
   *  Arbeitsbereichs, nicht `activeDocument`: beim Laden kann `activeDocument` auf
   *  ein wiederhergestelltes Pop-out zeigen (die Bauart, an der slide-deck 0.4.0 nicht mehr lud).
   *  Ohne Constructable Stylesheets (Safari/iOS < 16.4) bleibt der Ordner sichtbar, das Plugin
   *  lädt normal weiter. Nach dem Entladen nichts mehr: weder ein später Rückruf noch ein später Lauf
   *  (`rebindIndexDir`) darf installieren, denn die Abmeldung, die das Blatt entfernt, feuert dann nie. */
  refreshIndexFolderHiding(): void {
    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      const { indexDir, hideIndexFolder } = this.settings;
      if (this.folderHide) { this.folderHide.update(indexDir, hideIndexFolder); return; }
      this.folderHide = installFolderHide(this.app, indexDir, hideIndexFolder,
        (e) => console.warn("vault-rag: Index-Ordner-Ausblenden auf dieser Plattform nicht unterstützt", e));
      this.register(() => { this.folderHide?.remove(); this.folderHide = null; });
    });
  }

  /**
   * Verlegt den Index-Ordner: Dateien kopieren (kein Reindex) → Komponenten neu verdrahten
   * → Hide-CSS aktualisieren → alten Ordner aufräumen (nur wenn er ausschließlich unsere
   * Dateien enthält). Reihenfolge strikt B-vor-A (kein Datenverlust, vgl. Reindex-Lehre).
   * Liegt am Ziel schon ein vollständiger Index (etwa nach dem Neubeginn mit dem Vorgabe-Ordner), wird er übernommen: nichts kopiert,
   * nichts gelöscht. `true`: verlegt, und der Index ist geladen. `false`: nicht verlegt; was gilt, steht dann schon in einer Meldung
   * (auch beim Übernehmen). Ein Fehler der Platte wird geworfen.
   */
  async changeIndexDir(newDir: string): Promise<boolean> {
    const oldDir = normalizeFolder(this.settings.indexDir);
    const target = normalizeFolder(newDir);
    if (target === "" || target === oldDir) return false;
    // Ein Lauf schreibt bis zum Ende in den Ordner, mit dem er begann: Was er eingebettet hat, stünde danach nur noch im alten.
    if (this.reindexRun || this.healRun || this.indexOpsRunning > 0) { new Notice(t("main.indexMoveBusy")); return false; }
    this.expireHeldOffer();
    this.isSwitchingIndexDir = true;
    try {
      const adopted = (await this.app.vault.adapter.exists(target)) && (await this.backupComplete(target));
      if (!adopted) {
        await migrateIndex(this.app.vault.adapter, oldDir, target);
        // Datenverlust-Schutz (B-vor-A): hatte der alte Ordner einen vollständigen Index, MUSS der
        // neue ihn nach der Migration auch haben — sonst nichts umstellen, nichts persistieren, nichts löschen.
        if ((await this.indexComplete(oldDir)) && !(await this.indexComplete(target))) {
          new Notice(t("main.indexMoveIncomplete", target, oldDir));
          return false;
        }
      }
      this.settings.indexDir = target;
      // Der alte Ordner wird nach einer Kopie gleich gelöscht. Ein verlorenes Schreiben wirft in Obsidian nicht: Ohne Zurücklesen zeigte der nächste Start auf den gelöschten Ordner, und alles müsste neu eingebettet werden.
      try {
        await saveDataOrThrow(this.plugin, () => this.stored(), {
          // Ein Schalter, der während des Schreibens gespeichert wurde, trägt den neuen Ordner schon mit.
          kept: (found) => (found as { indexDir?: unknown } | null)?.indexDir === target,
          // Nur den eigenen Wert zurück: gilt inzwischen ein Stand vom anderen Gerät, bleibt er.
          undo: () => { if (this.settings.indexDir === target) this.settings.indexDir = oldDir; },
        });
      } catch (e) {
        if (!(e instanceof SettingsNotSaved)) throw e;
        // Zum Löschen der Kopie nur raten, wenn die Datei sie nachweislich nicht nennt.
        // Beim Übernehmen liegt am Ziel keine Kopie, sondern ein eigener Index: nie zum Löschen raten.
        const notSaved = adopted ? "main.indexAdoptNotSaved" : "main.indexMoveNotSaved";
        new Notice(t(e.takenBack ? notSaved : "main.indexMoveUnchecked", this.settings.indexDir, target), 0);
        return false;
      }
      this.afterSave();
      this.liveIndexer = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), target, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), this.embeddingModelInUse, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
      await this.loadIndex();
      this.refreshIndexFolderHiding();
      // Ein übernommener Index kann von einem anderen Modell stammen: den Endpunkt neu gegen ihn auflösen, wie nach einem Ordnerwechsel vom anderen Gerät.
      if (adopted) {
        this.emb.invalidate();
        void this.resolveAndReconnectEmbedder().catch(() => undefined);
      }
      // Fix 2: alten Ordner NUR löschen, wenn der neue Index wirklich geladen werden konnte
      // (indexComplete prüft nur Existenz, nicht Parsebarkeit — loadIndex meldet Parse-Fehler
      // jetzt laut als Gefahrenzustand, statt sie still zu schlucken).
      if (adopted && (this.index || this.indexHealthy)) {
        new Notice((await this.indexComplete(oldDir)) ? t("main.indexAdoptedKept", target, oldDir) : t("main.indexAdopted", target), 10000);
        return false;
      }
      if (this.index) {
        await this.cleanupIndexDir(oldDir);
        return true;
      }
      if (this.indexHealthy) return true;   // es gab noch keinen Index: nichts zu sichern, nichts zu löschen
      new Notice(t("main.newIndexNotLoadable", target, oldDir));
      return false;
    } finally {
      this.isSwitchingIndexDir = false;
    }
  }

  /** True, wenn alle zum Laden nötigen Index-Dateien in `dir` existieren. */
  private async indexComplete(dir: string): Promise<boolean> {
    for (const f of INDEX_REQUIRED_FILES) {
      if (!(await this.app.vault.adapter.exists(`${dir}/${f}`))) return false;
    }
    return true;
  }

  /** Löscht den alten Index-Ordner — nur wenn er ausschließlich unsere Index-Dateien enthält. */
  private async cleanupIndexDir(dir: string): Promise<void> {
    try {
      const listing = await this.app.vault.adapter.list(dir);
      if (!onlyContainsIndexFiles(listing.files ?? [], listing.folders ?? [])) {
        new Notice(t("main.oldFolderHasFiles", dir));
        return;
      }
      await removeDirDeep(this.app.vault.adapter, dir);
    } catch (e) {
      console.warn("vault-rag: cleanupIndexDir failed", e);
      new Notice(t("main.oldFolderRemoveFailed", dir));
    }
  }

  private backupsRoot(): string { return `${pluginDir(this)}/${BACKUP_SUBDIR}`; }

  /** Die zuletzt von Hand zurückgeholte Sicherung (`backupsToRecoverFrom`), je Gerät und Vault. */
  private restoredBackup(): DeviceValue<RestoredBackup | null> {
    return createDeviceStore(this.app, this.manifest.id).value("restored-backup", deviceJson<RestoredBackup | null>(null, (raw) => {
      const r = raw as Partial<RestoredBackup> | null;
      return typeof r?.name === "string" && typeof r.at === "string" ? { name: r.name, at: r.at } : undefined;
    }));
  }

  /** Kopiert den aktuellen Index geräte-lokal (Plugin-Ordner, synct nicht) und rotiert (GFS, höchstens 23).
   *  Läuft über runIndexOp (Fix Backup-Rotation): verhindert, dass ein Snapshot mitten in einen
   *  laufenden Live-Persist hineinkopiert und dadurch eine unvollständige Kopie erzeugt.
   *  runIndexOp ist NICHT reentrant — alle Aufrufer müssen `void this.snapshotIndex()`
   *  (fire-and-forget) bleiben, nie von innerhalb eines runIndexOp-Callbacks awaiten (Deadlock). */
  async snapshotIndex(): Promise<void> {
    if (!this.index || !this.indexHealthy) return; // nur bekannt-guten Zustand sichern
    return this.runIndexOp(async () => { await this.writeSnapshot(); });
  }

  /** Der Rumpf von `snapshotIndex`, ohne Zustandsprüfung und ohne `runIndexOp` (für Aufrufer, die schon darin sind). Sichert, was auf der Platte liegt.
   *  Gibt den Namen der Sicherung zurück, die diesen Stand trägt; `null`: es gibt keine. */
  private async writeSnapshot(): Promise<string | null> {
      try {
        const root = this.backupsRoot();
        // Zeitstempel aus dem Container-Header (fällt sonst auf die zuletzt gesehene mtime zurück).
        let builtAt = "";
        try {
          const buf = await this.app.vault.adapter.readBinary(`${this.settings.indexDir}/${CONTAINER_FILE}`);
          builtAt = ((decodeContainer(buf).manifest as { built_at?: string }).built_at) ?? "";
        } catch { /* ignore */ }
        if (!builtAt) builtAt = new Date(this.reloadWatch.lastSeen || Date.now()).toISOString();
        const name = backupDirName(builtAt);
        const dest = `${root}/${name}`;
        if (await this.app.vault.adapter.exists(`${dest}/${CONTAINER_FILE}`)) return name; // schon gesichert
        await migrateIndex(this.app.vault.adapter, this.settings.indexDir, dest);
        if (!(await this.backupComplete(dest))) {
          // Race (z. B. Quelldatei wurde währenddessen von Sync überschrieben) — keine
          // Ordner-Leiche stehen lassen. Der nächste reguläre Snapshot-Versuch holt es nach.
          await this.removeBackupDir(root, name);
          return null;
        }
        // Rotation (Großvater-Vater-Sohn): das gerade angelegte Backup fällt nie heraus.
        const existing = await this.backupNames();
        const protect = this.replacedBackup ? [name, this.replacedBackup] : [name];
        for (const del of selectBackupsToDelete(existing, Date.now(), { protect })) {
          await this.removeBackupDir(root, del);
        }
        return name;
      } catch (e) { console.warn("vault-rag: snapshotIndex failed", e); return null; }
  }

  /** True, wenn in `dest` (Sicherung oder Ziel eines Ordnerwechsels) ein ladbarer Index-Bestand liegt. */
  private async backupComplete(dest: string): Promise<boolean> {
    const listing = await this.app.vault.adapter.list(dest);
    return hasAllRequiredFiles(listing.files ?? []);
  }

  /** Entfernt ein Backup-Verzeichnis. Fehler sind nicht fatal, werden aber NICHT verschwiegen:
   *  der stumme catch hier hat den EISDIR-Bug wochenlang unsichtbar gehalten (1309 Leichen). */
  private async removeBackupDir(root: string, name: string): Promise<void> {
    try {
      await removeDirDeep(this.app.vault.adapter, `${root}/${name}`);
    } catch (e) {
      console.warn(`vault-rag: Backup-Ordner „${name}" konnte nicht entfernt werden`, e);
    }
  }

  private async backupNames(): Promise<string[]> {
    try {
      const listing = await this.app.vault.adapter.list(this.backupsRoot());
      return (listing.folders ?? []).map((p) => baseName(p));
    } catch { return []; }
  }

  async listBackups(): Promise<BackupEntry[]> {
    const names = await this.backupNames();
    const entries: BackupEntry[] = [];
    for (const name of names) {
      // Container-first; Legacy-Fallback für Prä-0.18-Backups (die noch das Tripel enthalten).
      let count = 0;
      try {
        const buf = await this.app.vault.adapter.readBinary(`${this.backupsRoot()}/${name}/${CONTAINER_FILE}`);
        count = decodeContainer(buf).manifest.count;
      } catch {
        try { const m = JSON.parse(await this.app.vault.adapter.read(`${this.backupsRoot()}/${name}/manifest.json`)) as { count?: number }; count = m.count ?? 0; } catch { /* ignore */ }
      }
      entries.push({ name, count });
    }
    return sortBackupsNewestFirst(entries);
  }

  async restoreBackup(name: string): Promise<void> {
    const src = `${this.backupsRoot()}/${name}`;
    // Vollständigkeit prüfen, bevor wir den aktiven Index ersetzen. hasAllRequiredFiles akzeptiert
    // Container-Backups UND Prä-0.18-Tripel-Backups (loadIndex migriert Letztere beim Laden).
    // list() gekapselt: der Ordner kann zwischen Modal-Öffnen und Klick wegrotiert sein — das muss
    // als „unvollständig" mit Notice enden, nicht als unhandled rejection (Aufrufer sind `void …`).
    let files: string[] = [];
    try { files = (await this.app.vault.adapter.list(src)).files ?? []; } catch { /* → unvollständig */ }
    if (!hasAllRequiredFiles(files)) {
      new Notice(t("main.backupIncomplete", name));
      return;
    }
    // Legacy-Backup (Prä-0.18-Tripel, kein Container): die korrupte index.bin im indexDir MUSS weg,
    // bevor das Tripel darüber kopiert wird — loadIndexStore ist container-first und würde sonst die
    // korrupte index.bin sehen, `corrupt` liefern und das restaurierte Tripel nie anschauen (die
    // Wiederherstellung wäre still wirkungslos). Das Tripel im Backup ist an dieser Stelle bereits
    // als vollständig bewiesen; enthält das Backup einen Container, überschreibt migrateIndex die
    // Ziel-Datei ohnehin — dann ist nichts zu löschen.
    if (!files.some(f => baseName(f) === CONTAINER_FILE)) {
      try { await this.app.vault.adapter.remove(`${this.settings.indexDir}/${CONTAINER_FILE}`); } catch { /* nicht vorhanden ok */ }
    }
    await migrateIndex(this.app.vault.adapter, src, this.settings.indexDir);
    this.restoredBackup().set({ name, at: backupDirName(new Date().toISOString()) });
    this.completionOffered = false;   // eine neue Lage: Was dadurch veraltet ist, darf noch einmal fragen
    await this.loadIndex();
    new Notice(this.indexHealthy ? t("main.restoredFromBackup") : t("main.restoredIndexNotLoadable"));
  }

  private reformatTransforms(): TransformDef[] {
    return buildTransforms(this.settings.reformatPresets, () => this.settings.reformatPrompts);
  }

  /** Command-/Kontextmenü-Weg: Zustand frisch erfassen, Picker zeigen, ausführen. */
  private async reformatFromCommand(): Promise<void> {
    this.captureSelection();
    if (!canRun(this.lastReadiness)) { new Notice(readinessMessage(this.lastReadiness)); return; }
    const def = await pickTransform(this.app, this.reformatTransforms());
    if (!def) return;
    await this.runTransform(def);
  }

  /** Führt einen Transform auf der gemerkten Auswahl aus — gemeinsamer Weg für Command,
   *  Kontextmenü und Sidebar-Panel (eine Ausführungs-Wahrheit). */
  async runTransform(def: TransformDef, instruction?: string): Promise<void> {
    const cap = this.lastCapture;
    if (!cap || !canRun(this.lastReadiness)) { new Notice(readinessMessage(this.lastReadiness)); return; }
    try {
      if (!(await this.captureStillThere(cap))) { new Notice(t("main.selectionChangedReselect")); return; }
    } catch (e) { new Notice(errorMessage(e)); return; }   // Obsidian lädt oder sichert die Notiz noch: der Text nennt sie

    // Umgebende Leerzeichen nicht in den Transform geben, beim Zurückschreiben wieder anfügen.
    const { lead, core, trail } = splitSelectionAffix(cap.text);

    if (def.kind === "mechanical") {
      const result = def.run(core);
      if (result == null) { new Notice(t("main.transformDoesNotFit", transformLabel(def))); return; }
      await this.writeSelection(cap, lead + result + trail, false);
      return;
    }

    let instr = instruction;
    if (def.freetext && instr === undefined) {
      const typed = await promptInstruction(this.app);
      if (typed == null) return;
      instr = typed;
    }
    // Links, Einbettungen und Code gehen nur als Platzhalter zum Modell (Welle 14). Zurueck-
    // gesetzt wird erst nach Streamende; die eigentliche Sicherung ist die Link-Zaehlung.
    const prot = maskProtected(core);
    const messages = def.buildMessages(prot.masked, instr);
    const promptTemplate = def.promptTemplate();   // zusammen mit den Nachrichten: „Neu generieren“ nach einer Änderung in den Einstellungen meldete sonst einen anderen Prompt, als es sendet

    new ReformatPreviewModal(this.app, {
      autoApply: !this.settings.reformatPreview,
      original: core,
      stream: async (onToken, signal, onReset) => {
        const model = this.reformatModelAt(endpointKeyOf(await this.llm.resolve()));   // je Lauf: Bei „Neu generieren“ kann ein anderer Endpunkt antworten
        const turnId = newTurnId();   // eine Rückfrage zum Diagramm gehört zum selben Durchgang
        const out = await runReformat({
          original: core, restore: prot.restore, messages, signal, onToken,
          check: def.id === "to-mermaid" ? await createMermaidCheck() : null,
          onContentReset: () => { onReset?.(t("reformatPreview.mermaidRetry")); },
          send: (turns) => this.chatClient.stream(turns, onToken, () => {}, signal, {
            mode: MODE_REFORMAT,
            ...(model ? { model } : {}),
            // Das Ergebnis ersetzt Text des Nutzers: seine Zeichen (etwa geschützte Trennstriche) bleiben, wie sie sind.
            normalizeChars: false,
            ...(onReset ? { onContentReset: () => { onReset(); } } : {}),
            trace: { feature: `reformat:${def.id}`, app: this.app, contextPaths: [cap.path], promptTemplate, turnId },
          }),
        });
        // Die Vorschau zeigt, was `writeSelection` schreibt: derselbe Schutz an derselben Stelle, ein zweiter Durchgang ändert nichts mehr.
        // Ist die Notiz inzwischen weg oder die Stelle geändert, bleibt die Antwort zum Kopieren da; schreiben lässt sie sich dann nicht.
        const note = await readNoteText(obsidianWritePorts(this.app), cap.path).catch(() => "");
        const { before, after } = aroundSelection(note, cap) ?? { before: "", after: "" };
        return { ...out, text: quietNote(out.text, core, parseYaml, { before: before + lead, after: trail + after }) };
      },
      onApply: (result) => {
        // acceptPanel prüft erneut: zwischen Öffnen des Modals und „Anwenden" kann editiert worden sein.
        void this.writeSelection(cap, lead + result + trail, true);
      },
    }).open();
  }

  /** Kompakter Zustands-Text für die Robustheits-Sektion in den Einstellungen. */
  indexHealthReadout(embedded: number, total: number, healthy: boolean, emptyCount = 0, stampGap?: StampGapView): string {
    if (!healthy) return t("main.indexDamagedLoadFailed");
    return indexDeltaReadout(embedded, total, emptyCount, stampGap);
  }

  /** Erfasste vs. Soll-Notizzahl für die Index-Zustand-Zeile. `embedded = total − fehlende`
   *  (fehlende via `diffIndexVsVault`, dieselbe missing-Basis wie `healVault`) — bewusst NICHT
   *  `liveIndexer.noteCount`, das Stale-Einträge (gelöscht/umbenannt) mitzählt und das Delta
   *  unter Index-Drift verfälschen würde (Button fälschlich disabled trotz fehlender Notizen).
   *  Chunk-lose Notizen (emptyNotePaths) zählen weder als fehlend noch ins Soll — sie können
   *  nie im Index landen; sonst zeigte die Zeile ein dauerhaftes Phantom-Defizit.
   *  `healthy` spiegelt den Schreibschutz-Zustand für die Zeile + Button. */
  indexDelta(): { embedded: number; total: number; healthy: boolean; emptyCount: number; stampGap: StampGapView } {
    const vaultPaths = this.vaultMarkdownPaths();
    const missing = this.index ? diffIndexVsVault([...this.index.paths], vaultPaths).missing : vaultPaths;
    return { ...computeIndexDelta(vaultPaths.length, missing, this.emptyNotePaths), healthy: this.indexHealthy, stampGap: this.stampGap.view(this.index?.count ?? 0) };
  }

  /** Die Meldung über veraltete oder unbrauchbare Zeilen: bis zu fünf Pfade im Text und in der Konsole; ein Pfad, der in drei
   *  Reloads in Folge wieder auftaucht, steht einmal als „immer dieselbe Notiz“ und danach nicht mehr in der Meldung. */
  private announceFindings(all: string[], seen: { report: string[]; recurring: string[] }, key: "main.staleVectorsFound" | "main.deadVectorsFound"): void {
    // „a.md, b.md (+3)“: bis zu fünf Pfade, der Rest als Zahl (ohne Wort, damit der Text keine Übersetzung braucht).
    const named = (paths: string[]): string => {
      const { shown, rest } = summarizeList(paths, MAX_PATHS_IN_NOTICE);
      return rest > 0 ? `${shown.join(", ")} (+${rest})` : shown.join(", ");
    };
    if (seen.report.length > 0) {
      new Notice(t(key, seen.report.length, named(seen.report)), 8000);
      console.warn(`vault-rag: ${key}`, seen.report);
    }
    if (seen.recurring.length > 0) {
      new Notice(t("main.recurringFinding", named(seen.recurring)), 12000);
      console.warn("vault-rag: main.recurringFinding", seen.recurring);
    }
    if (seen.report.length === 0 && seen.recurring.length === 0) console.debug(`vault-rag: ${key} (unverändert wiederkehrend, ${all.length} Pfade)`, all);
  }

  /** Der Stand des Indexers als neuer Suchindex, samt seinen Zeitstempeln. Erst nach dem Schreiben rufen, nur der Voll-Reindex ruft davor. */
  private takeRows(li: LiveIndexer): VectorIndex {
    this.rowStamps = li.stampsSnapshot();
    return li.buildIndex();
  }

  /** Die Zeilen, die dieses Gerät gerade hat. Der Indexer kann weiter sein als der Suchindex: Nach einem geblockten Schreiben trägt er die schon gerechneten Vektoren. Rechnet er mit einem
   *  anderen Modell, gilt der Suchindex. */
  private ownRows(): StampedIndex | null {
    if (!this.index) return null;
    const live = this.liveIndexer.isReady() ? this.liveIndexer.buildIndex() : null;
    if (live && live.manifest.embedding_model === this.index.manifest.embedding_model) return { index: live, stamps: this.liveIndexer.stampsSnapshot() };
    return { index: this.index, stamps: this.rowStamps };
  }

  /** `keepOwn`: ein anderes Gerät hat die Datei ersetzt. Was nur hier steht oder hier jünger ist, bleibt (`mergeIndexRows`), sofern es die Notiz noch gibt und sie in den Index gehört.
   *  Gibt zurück, wie viele eigene Zeilen dadurch im Speicher stehen, aber nicht auf der Platte; `null`: nichts übernommen. `compare: false`: nur laden, der Vault ist noch nicht bekannt. */
  async loadIndex({ keepOwn = false, compare = true }: { keepOwn?: boolean; compare?: boolean } = {}): Promise<number | null> {
    let ownCount = 0;
    const dir = this.settings.indexDir, mtime = await this.reloadWatch.mtime();
    // Container-first (Task 2): loadIndexStore kapselt exists-Konservativität, Legacy-Migration
    // und die Korruptions-Klassifikation an einer Stelle (obsidian-frei, getestet).
    const result = await loadIndexStore(this.app.vault.adapter, dir);
    const emptied = keepOwn && result.state === "loaded" ? await this.emptiedRows(result.index) : new Set<string>();
    // Während des Lesens entladen oder in einen anderen Ordner gewechselt: Dieser Stand gilt nicht mehr, und wer gewechselt hat, lädt selbst.
    if (this.unloaded || dir !== this.settings.indexDir) return null;
    if (result.state === "loaded") {
      // Gesunder Load beendet die Gefahrenzustand-Episode → Auto-Heal darf wieder greifen.
      this.autoHealAttempted = false;
      if (this.drainBlock?.kind !== "embed") this.drainBlock = null;   // gesperrt war das Schreiben über die alte Datei, nicht über diese
      let { index, stamps } = result;
      // Die eigenen Zeilen erst hier nehmen, ohne `await` bis `init`: Was ein Lauf während des Lesens eingebettet hat, ist sonst weg.
      const own = keepOwn ? this.ownRows() : null;
      if (own) {
        const inVault = this.rememberNotes(), overdue = this.deadRows.overdue();
        // Eine Notiz, die es hier in dieser Sitzung noch nie gab, kann der Abgleich noch bringen: Ihre Zeile bleibt, bis die Frist der toten Zeilen um ist. Ohne die Frist reichten zwei Geräte einander
        // die Zeilen wirklich gelöschter Notizen endlos zurück. Am Handy nicht: Dort räumt niemand ab.
        const arriving = (p: string): boolean => !Platform.isMobile && this.mayEmbed(p) && !this.seenNotes.has(p) && !overdue(p);
        const merged = mergeIndexRows(result, own, (p) => !emptied.has(p) && (inVault.has(p) || arriving(p) || this.inWork.has(p)));
        ({ index, stamps } = merged);
        ownCount = merged.kept.length + merged.newer.length;
        if (ownCount > 0) console.debug(`vault-rag: Index eines anderen Geräts übernommen (${result.index.count} Zeilen), dazu eigene: ${merged.kept.length} dort fehlende, ${merged.newer.length} jüngere`);
      }
      this.index = index;
      this.liveIndexer.init(this.index, stamps);
      this.rowStamps = this.liveIndexer.stampsSnapshot();
      this.stampGap.load(this.index.paths, stamps);
      this.indexHealthy = true;
      const read = mtime ?? await this.reloadWatch.mtime();   // `null`: `loadIndexStore` hat die Datei eben erst aus dem alten Format angelegt
      if (read !== null) this.reloadWatch.note(read);
      this.refresh();
      this.syncProgress();
      // Tote Zeilen: im Index gelistet, aber mit Nullvektor — von diffIndexVsVault/computeIndexDelta
      // per Definition nicht erfassbar (der Pfad IST vorhanden), und per Cosinus nie auffindbar.
      // Sie brauchen deshalb ihren eigenen Blick und den Weg zurück über die PendingQueue; der
      // 60-s-Drain holt sie, sobald ein Endpunkt antwortet.
      const dead = findDeadVectorPaths([...this.index.paths], this.index.vectors, this.index.dim);
      const deadSeen = this.deadFindings.observe(dead);
      if (dead.length > 0) {
        this.announceFindings(dead, deadSeen, "main.deadVectorsFound");
        await this.pendingQueue.addMany(dead);
      }
      if (compare) {
        await this.classifyEmptyNotes();
        await this.unqueueSettled(result);
        await this.queueOutdatedNotes({ atStart: false });
      } else this.fileAtStart = result;
    } else if (result.state === "no-index") {
      // Frische Installation: leerer Indexer darf gefahrlos aufbauen.
      this.index = null;
      this.stampGap.load([], []);
      this.liveIndexer.markFresh();
      this.indexHealthy = true;
      this.syncProgress();
    } else {
      // GEFAHRENZUSTAND: Index liegt vor, ließ sich aber nicht laden. liveIndexer NICHT init'en
      // und explizit auf not-ready setzen (auch mid-session, falls er zuvor schon ready war —
      // sonst würde der persist-Guard trotz Gefahrenzustand nicht greifen). Laut anzeigen.
      this.index = null;
      this.stampGap.load([], []);
      this.liveIndexer.markUnready();
      this.indexHealthy = false;
      this.syncProgress();
      new Notice(t("main.indexCorruptAutoHealAttempt"), 10000);
      // Fire-and-forget: die Heal-Kaskade darf onload()/loadIndex() nicht auf Netz/Backups blocken.
      void this.attemptAutoHeal(mtime);
    }
    return ownCount;
  }

  /** Die Notizen von jetzt; `seenNotes` merkt sie sich. */
  private rememberNotes(): Set<string> {
    const now = new Set(this.vaultMarkdownPaths());
    for (const p of now) this.seenNotes.add(p);
    return now;
  }

  private adoptMerged({ index, stamps }: MergedIndex): void {
    this.index = index;
    this.liveIndexer.init(index, stamps);
    this.rowStamps = this.liveIndexer.stampsSnapshot();
    this.stampGap.load(index.paths, stamps);
  }

  /** Läuft einmal, sobald Obsidian die Notizen kennt; beim Laden des Plugins ist die Dateiliste noch leer. */
  private async checkIndexAtStart(): Promise<void> {
    this.rememberNotes();
    const file = this.fileAtStart;
    this.fileAtStart = null;
    if (!this.index || !this.indexHealthy) return;
    // Am Handy nur sichern: Es schreibt nicht von sich aus, sein gesyncter Index kann hinter den Notizen liegen, und der Start soll dort nicht länger dauern.
    if (Platform.isMobile) {
      const waiting = this.pendingQueue.all();
      if (waiting.length <= PHONE_START_READS) await this.classifyEmptyNotes(new Set(waiting));
      if (file) await this.unqueueSettled(file);
      void this.snapshotIndex();
      return;
    }
    await this.classifyEmptyNotes();
    if (file) await this.unqueueSettled(file);
    const recovered = await this.recoverRowsFromBackups();
    if (recovered > MERGE_WRITE_BACK) await this.writeMergedIndex();
    else void this.snapshotIndex();
    await this.queueOutdatedNotes({ atStart: true });
  }

  /** Streicht aus der Warteliste, was keine Einbettung mehr braucht: Ein anderes Gerät hat die Notiz schon eingebettet, oder sie ist gelöscht, ausgeschlossen oder leer. Sonst leert nur ein eigener Drain
   *  die Liste, und auf einem Gerät ohne Server (Telefon) wüchse sie für immer. Es zählt die geladene DATEI, nicht der Speicher: Eine Zeile, deren Schreiben scheiterte, muss vorgemerkt bleiben. */
  private async unqueueSettled(file: StampedIndex): Promise<void> {
    const waiting = this.pendingQueue.all();
    if (waiting.length === 0 || this.app.workspace.layoutReady === false) return;   // solange der Vault eingelesen wird, gälte jede Notiz als gelöscht
    const upToDate = new Set(rowsUpToDate(file, waiting, (p) => this.stampOf(p)));
    await this.pendingQueue.remove(waiting.filter((p) => upToDate.has(p) || this.stampOf(p) === undefined || !this.mayEmbed(p) || this.emptyNotePaths.has(p)));
    this.syncProgress();
  }

  /** Leere Notizen haben keine Zeile und fehlen deshalb immer. Gelesen werden nur die fehlenden, mit `among` nur die darunter. */
  private async classifyEmptyNotes(among?: ReadonlySet<string>): Promise<void> {
    const { missing } = diffIndexVsVault([...(this.index?.paths ?? [])], this.vaultMarkdownPaths());
    this.emptyNotePaths = new Set(await this.emptyAmong(among ? missing.filter((p) => among.has(p)) : missing));
  }
  private emptyAmong(paths: string[]): Promise<string[]> { return classifyChunkless(paths, (p) => readForEmbedding(this.app.vault.adapter, p)); }

  /** Notizen, die seit ihrer eigenen Zeile geleert wurden und in `file` keine mehr haben: Das andere Gerät hat sie herausgenommen, beim Zusammenführen käme die alte sonst zurück. Gelesen wird nur, was
   *  dort fehlt und sich seither geändert hat. */
  private async emptiedRows(file: VectorIndex): Promise<Set<string>> {
    return new Set(await this.emptyAmong(this.outdatedNotes().changed.filter((p) => file.rowFor(p) < 0)));
  }

  /** Notizen, die sich änderten oder entstanden, ohne dass Obsidian es dem Plugin sagte (es war zu, ein anderes Gerät schrieb). Wenige werden vorgemerkt, und der Drain bettet sie ein; für viele
   *  fragt das Fenster „Index vervollständigen“, damit nicht ungefragt stundenlang gerechnet wird. Beim Start ohne Meldung: Es gibt nichts zu tun. */
  private async queueOutdatedNotes({ atStart }: { atStart: boolean }): Promise<void> {
    if (!this.index || !this.indexHealthy) return;
    const { missing, changed } = this.unqueuedNotes();
    if (this.gapNeedsConsent([...missing, ...changed])) {
      this.completionDue = true;
      void this.offerCompletion();   // wartet auf eine Antwort der Person, der Aufrufer (`loadIndex`, Start) nicht
      return;
    }
    const seen = this.staleFindings.observe(changed);
    if (changed.length > 0 && !atStart) this.announceFindings(changed, seen, "main.staleVectorsFound");
    await this.pendingQueue.addMany(atStart ? [...changed, ...missing] : changed);
    this.syncProgress();
  }

  /** `outdatedNotes` ohne das, was schon wartet oder gerade eingebettet wird. */
  private unqueuedNotes(): { missing: string[]; changed: string[] } {
    const { missing, changed } = this.outdatedNotes(), open = (p: string): boolean => !this.pendingQueue.has(p) && !this.inWork.has(p);
    return { missing: missing.filter(open), changed: changed.filter(open) };
  }

  /** Nur die Größe der Lücke: Ob das Fenster gerade stört, prüft `offerCompletion`. */
  private gapNeedsConsent(open: readonly string[]): boolean {
    return shouldOfferCompletion({ missing: open, total: this.vaultMarkdownPaths().length, running: false, paused: false, offered: false, queued: () => false });
  }

  /** Das Fenster „Index vervollständigen“, höchstens einmal je Sitzung. Ruht die Einbettung, rechnet gerade ein Lauf oder antwortet der Server nicht, versucht es der 60-Sekunden-Takt wieder.
   *  Gezählt wird erst hier: Bis dahin kann sich die Lücke geschlossen haben. */
  private async offerCompletion(): Promise<void> {
    const mayAsk = (): boolean => this.completionDue && !this.completionOffered && !this.unloaded && !this.pause.isPaused() && !this.embeddingProgress.isEmbedding && this.indexOpsRunning === 0;
    // Rechnet hier kein Endpunkt mit dem Modell des Index, würde das Ja danach verweigert: erst fragen, wenn einer passt.
    if (!mayAsk() || !(await this.embedderReady()) || this.embeddingModelMismatch || !mayAsk()) return;
    this.completionDue = false;
    const { missing, changed } = this.unqueuedNotes(), total = this.vaultMarkdownPaths().length;
    if (!this.gapNeedsConsent([...missing, ...changed])) {
      await this.pendingQueue.addMany(Platform.isMobile ? changed : [...changed, ...missing]);
      this.syncProgress();
      return;
    }
    this.completionOffered = true;
    const ok = await confirmAction(this.app, {
      title: t("confirm.completeIndex.title"),
      message: [
        missing.length > 0 ? t("confirm.completeIndex.missing", missing.length, total) : "",
        changed.length > 0 ? t("confirm.completeIndex.changed", changed.length, total) : "",
        t("confirm.completeIndex.why"),
      ].filter((x) => x !== "").join(" "),
      confirmLabel: t("confirm.completeIndex.confirm"),
      cancelLabel: t("confirm.completeIndex.cancel"),
      warning: false,
    });
    if (!ok) return;
    await this.pendingQueue.addMany(changed);
    this.syncProgress();
    if (missing.length > 0) await this.healVault();
    await this.maybeDrainPending();
  }

  /** Notizen, die der Index nicht kennt oder nur mit einem älteren Text. */
  private outdatedNotes(): { missing: string[]; changed: string[] } {
    const paths = [...(this.index?.paths ?? [])], stamps = this.liveIndexer.stampsSnapshot();
    return {
      missing: diffIndexVsVault(paths, this.vaultMarkdownPaths()).missing.filter((p) => !this.emptyNotePaths.has(p)),
      changed: findStaleVectorPaths(paths, paths.map((p) => stamps.get(p) ?? [0, 0]), this.vaultStamps()),
    };
  }

  /** Ein anderes Gerät kann die Datei ersetzt haben, während Obsidian hier zu war. Was dadurch fehlt oder veraltet ist, steht oft noch in einer Sicherung dieses Geräts und kommt von dort
   *  ohne neue Einbettung zurück. Gibt die Zahl der Zeilen zurück. */
  private async recoverRowsFromBackups(): Promise<number> {
    if (this.pause.isHeld()) return 0;   // eine Sicherung kann Notizen tragen, die inzwischen ausgeschlossen waren
    let recovered = 0;
    const enough = (): boolean => { const o = this.outdatedNotes(); return o.missing.length + o.changed.length <= MERGE_WRITE_BACK; };
    if (enough()) return 0;
    await this.runIndexOp(async () => {
      for (const name of backupsToRecoverFrom(await this.backupNames(), this.restoredBackup().get())) {
        const backup = await loadBackupCandidate(this.app.vault.adapter, `${this.backupsRoot()}/${name}`);
        const current = this.ownRows();   // erst nach dem Lesen: Was inzwischen eingebettet wurde, zählt mit
        if (!backup || !current || this.unloaded || !this.indexHealthy) continue;
        const wanted = new Set(this.outdatedNotes().missing);
        const written = Date.parse((backup.index.manifest as { built_at?: string }).built_at ?? "");
        const stamps = new Map(backup.index.paths.map((p, i) => [p, backup.stamps?.[i]?.[0] ?? 0]));
        // Eine Zeile ohne Zeitstempel verrät nie, dass sie veraltet ist: nur nehmen, wenn die Notiz seit der Sicherung unverändert ist.
        const merged = mergeIndexRows(current, backup, (p) => wanted.has(p) && ((stamps.get(p) ?? 0) > 0 || (this.stampOf(p)?.[0] ?? Infinity) <= written));
        const count = merged.kept.length + merged.newer.length;
        if (count === 0) continue;
        this.adoptMerged(merged);
        recovered += count;
        if (enough()) break;
      }
    });
    if (recovered === 0) return 0;
    console.debug(`vault-rag: ${recovered} Zeilen aus eigenen Sicherungen zurückgeholt, statt sie neu einzubetten`);
    this.syncProgress();
    this.refresh();
    return recovered;
  }

  /** Schreibt den zusammengeführten Stand zurück und sichert ihn. Ohne das stünde er nur im Speicher: Der nächste Start läse wieder den kleineren, und das andere Gerät erführe nie von den
   *  Zeilen, die ihm fehlen. Zwei Geräte schaukeln sich damit nicht hoch: Wer den vereinten Stand bekommt, hat nichts mehr beizutragen und schreibt nicht. */
  private async writeMergedIndex(): Promise<void> {
    const before = this.ownIndexWrites;
    let written = false;
    await this.runIndexOp(async () => {
      const li = this.liveIndexer;
      try {
        if (this.ownIndexWrites === before) {   // sonst hat ein Vorgang dazwischen den vereinten Stand schon geschrieben
          await persistLive(li, this.reloadWatch);
          this.index = this.takeRows(li);
        }
        written = true;
      } catch (e) { console.warn("vault-rag: zusammengeführter Index nicht geschrieben, das nächste Schreiben holt es nach", e); }
    });
    if (written) await this.snapshotIndex();   // sonst läge der ärmere Stand der Platte in der Sicherung
  }

  /** Backup-Kaskade: neuestes CRC-beweisbares Backup übernehmen, Lücke per Delta-Heal schließen,
   *  nur restlos sauberen Heal persistieren. Ohne Backup bleibt der Gefahrenzustand.
   *
   *  **Ohne Endpunkt hängt es davon ab, WARUM keiner da ist** (`planAutoHeal`): auf dem Desktop
   *  ist das vorübergehend, dort wird übernommen UND geschrieben. Auf einem Gerät, das nie einen
   *  hat (iPhone), wird gar nicht geheilt — die Platte ist gesynct, ein älterer Stand ginge sonst
   *  an alle Geräte zurück. Dort gilt unverändert: das iPhone wartet auf die Desktop-Heilung
   *  via Sync.
   *
   *  `damaged` ist die Änderungszeit der unlesbaren Datei. War sie nur halb angekommen, liegt bis zum Schreiben womöglich die ganze da. */
  private async attemptAutoHeal(damaged?: number | null): Promise<void> {
    if (this.autoHealAttempted) return;
    // Synchron beanspruchen (vor dem ersten await): maybeReload läuft auf einem Intervall und
    // kann während des embedderReady-Pings einen zweiten corrupt-Load feuern — sonst liefe die
    // teure Kaskade doppelt (jede fehlende Notiz zweimal embedden, doppelte Notices).
    this.autoHealAttempted = true;
    // Offen, ob die ausgeschlossenen Pfade stimmen: Dann bettet hier niemand etwas ein, auch wenn der Endpunkt antwortet, und die Lücke einer alten Sicherung bliebe offen, bis die Person sie bestätigt.
    const held = this.settings?.excludeUnconfirmed === true;
    const ready = await this.embedderReady();
    // Re-Check (1/2): Die Kaskade läuft detacht. Währenddessen kann maybeReload seinen guten
    // prevIndex restauriert haben („Reload lieferte einen schlechteren Index") — dann ist der
    // Gefahrenzustand vorbei. Ohne diesen Check würden wir einen älteren Backup-Stand über den
    // guten Index schreiben (persist("heal") umgeht den Shrink-Guard) und jede Notice wäre Lärm.
    // Versuch wieder freigeben: die Episode hat sich OHNE Heal erledigt — eine spätere echte
    // Korruption derselben Session muss wieder Auto-Heal bekommen (die Notice verspricht es).
    if (this.indexHealthy) { this.autoHealAttempted = false; return; }
    // Backup-Suche und Modell-Guard laufen VOR jeder Endpunkt-Bedingung — beide brauchen kein
    // Netz. Bis 0.23.0 stand hier ein `if (!ready) return`, und das koppelte die Übernahme an
    // den Reindex: wer offline war, blieb dauerhaft auf dem defekten Container sitzen, obwohl
    // das CRC-bewiesene Backup danebenlag (so beobachtet 2026-08-14). Die Aufteilung, was
    // Netz braucht und was nicht, macht `planAutoHeal` explizit.
    let candidate: VectorIndex | null = null;
    let candidateStamps: FileStamp[] | undefined;
    let candidateName = "";
    for (const b of await this.listBackups()) { // sortBackupsNewestFirst-Reihenfolge
      const found = await loadBackupCandidate(this.app.vault.adapter, `${this.backupsRoot()}/${b.name}`);
      if (found) { candidate = found.index; candidateStamps = found.stamps; candidateName = b.name; break; }
    }
    // `!Platform.isMobile` ist die ehrlichste verfügbare Antwort auf „kann dieses Gerät den
    // Index je selbst vervollständigen?" — grob, aber in die sichere Richtung grob: auf dem
    // Desktop ist ein toter Endpunkt vorübergehend, auf dem Telefon ist keiner vorgesehen.
    const plan = planAutoHeal({
      hasBackup: candidate !== null,
      embedderReady: ready,
      canCompleteIndex: !Platform.isMobile,
    });
    if (plan.kind === "no-backup") { // keine beweisbare Basis → Status quo, aber nicht stumm (Spec §Heal-Kaskade Schritt 3)
      // Ohne Backup ist ein toter Endpunkt der eigentliche Grund, warum nichts geht — dann die
      // Meldung, die zur Handlung führt (Endpunkt prüfen), statt der generischen.
      // Versuch wieder freigeben: ein transient offline gestarteter Obsidian darf den einzigen
      // Versuch der Episode nicht verbrauchen — der nächste corrupt-Load probiert es erneut.
      if (!ready) this.autoHealAttempted = false;
      if (!this.indexHealthy) {
        new Notice(ready || held ? t("main.autoHealImpossibleNoBackup") : t("main.autoHealImpossibleEndpointUnreachable"), 10000);
      }
      return;
    }
    if (plan.kind === "wait-for-sync") {
      // Dieses Gerät kann den Index nie selbst vervollständigen, und der Index-Ordner ist
      // gesynct: ein älterer Backup-Stand ginge von hier an ALLE Geräte zurück, wo
      // `isSuspiciousShrink` ihn erst unter 50 % aufhielte. Schreibschutz + Notice bleiben,
      // die Heilung kommt vom Desktop. Versuch wieder freigeben — ein späterer, anderer
      // corrupt-Load derselben Sitzung darf erneut prüfen (analog zum no-backup-Zweig).
      this.autoHealAttempted = false;
      if (!this.indexHealthy) new Notice(t("main.autoHealWaitForSync"), 10000);
      return;
    }
    if (!candidate) return; // unerreichbar (plan ∈ {restore-*} ⇒ candidate gesetzt); beruhigt den Compiler
    // Bestätigt, während hier die Sicherungen gelesen wurden: noch einmal von vorn, jetzt darf eingebettet werden. Der Aufruf aus der Bestätigung kehrte um, weil dieser Lauf den Versuch schon hielt.
    if (held && this.settings?.excludeUnconfirmed !== true) { this.autoHealAttempted = false; return this.attemptAutoHeal(damaged); }
    // Darf die Wiederherstellung in den GESYNCTEN Ordner schreiben? Entscheidung Johannes 2026-10-15: ein Backup ohne Reindex
    // (`restore-only`) nur, wenn es jünger als 7 Tage ist oder in dieser Sitzung ein Endpunkt geantwortet hat — sonst bliebe die
    // Lücke womöglich für immer offen, und der alte Stand ginge per Sync an alle Geräte. Das Alter trägt der Name (`built_at`
    // des gesicherten Containers, also das Alter der INHALTE).
    const verdict = decideHealWrite({
      plan: plan.kind,
      backupAgeMs: backupAgeMs(timeFromStampedName(candidateName) ?? undefined, Date.now()),
      endpointReachedThisSession: this.embeddingReachedThisSession && !held,
    });
    if (!verdict.write) {
      // Wie `wait-for-sync`: Schreibschutz bleibt, Versuch wieder freigeben (ein späterer corrupt-Load derselben Sitzung prüft neu).
      this.autoHealAttempted = false;
      if (!this.indexHealthy) new Notice(t(held ? "main.autoHealWaitsForExclusions" : "main.autoHealBackupTooOld"), 10000);
      return;
    }
    const base = candidate;
    // Sonderfall, den persist() strukturell NICHT sehen kann: Die Kaskade läuft genau dann, wenn
    // der Container auf Platte defekt ist — dort gibt es keine Disk-Wahrheit, gegen die der
    // Modell-Guard prüfen könnte. Die Basis hier ist aber ebenfalls disk-verifiziert
    // (verifyBackupCandidate, CRC-Beweis), also dieselbe Regel (assertModelSafeToPersist) auf
    // dieselbe Frage anwenden, bevor additiv fremde Vektoren einmischen.
    // NUR für den Zweig, der wirklich fremde Vektoren einmischt. `restore-only` schreibt
    // ausschließlich Backup-Vektoren und stempelt sie mit dem Modell DES BACKUPS (s. u.) — dort
    // können zwei Vektorräume gar nicht zusammenlaufen, und der Guard erzeugte nur eine
    // Sackgasse: ein Gerät mit abweichend eingetragenem Modell bekäme „passenden Endpunkt
    // eintragen oder neu indizieren" — beides genau das, was es nicht kann. Der Schutz vor
    // einem bewussten Modellwechsel bleibt trotzdem lückenlos, weil der nächste Live-Persist
    // das gestempelte Backup-Modell gegen das aktive hält.
    if (plan.kind === "restore-and-reindex"
        && !assertModelSafeToPersist(base.manifest.embedding_model, this.embeddingModelInUse, "heal").allowed) {
      new Notice(t("main.autoHealImpossibleModelMismatch"), 10000);
      return;
    }
    // liveIndexer einmal snapshotten (Repo-Konvention, vgl. handleDelete/drainPending): ein
    // paralleles resolveAndReconnectEmbedder() darf init/heal/persist nicht auf verschiedene
    // Instanzen verteilen — sonst persistierte eine leere Instanz über den geheilten Stand.
    const li = this.liveIndexer;
    let healed = false;
    let aborted = false;
    let added = 0;
    try {
      await this.runIndexOp(async () => {
        // Re-Check (2/2): zwischen Kaskadenstart und dem Zug an der runIndexOp-Kette kann der
        // gute Index zurück sein — dann nichts anfassen (auch kein markUnready). Ebenso, wenn
        // inzwischen ein Voll-Reindex oder ein Nachzug auf demselben Indexer rechnet.
        const heal = this.unloaded || this.indexHealthy || this.reindexSlot.running() ? null : this.healSlot.begin();
        if (!heal) { aborted = true; return; }
        this.healRun = heal;   // „Stop reindexing“ und das Entladen erreichen so auch diesen Lauf, auch während der Pause
        try {
          li.init(base, candidateStamps);   // die Stempel des Backups gehen mit (siehe resolveAndReconnectEmbedder)
          this.stampGap.load(base.paths, candidateStamps);
          if (plan.kind === "restore-and-reindex") {
            const { missing } = diffIndexVsVault([...base.paths], this.vaultMarkdownPaths());
            const gelesen = new Map<string, [number, number] | undefined>();
            const report = await this.underEmbedOp("auto-heal", () => this.whileRunning(li, () => li.healMissing(missing, (p) => { gelesen.set(p, this.stampOf(p)); return readForEmbedding(this.app.vault.adapter, p); },
              undefined, (p) => gelesen.get(p))));
            // Ein Abbruch (Befehl, Entladen) endet mit leerem `failed`: ohne die zweite Frage ginge ein halb geheilter Index an alle Geräte.
            if (report.cancelled || !canPersistHealedIndex(report.failed.length)) {
              li.markUnready(); // halb geheilten Index NICHT verteilen
              return;
            }
            added = report.added;
          }
          // Auch ohne Reindex persistieren: die Basis ist CRC-bewiesen und vollständig in sich,
          // sie kann nur ÄLTER sein. Sie im Speicher zu lassen hieße, den defekten Container auf
          // der Platte zu behalten — beim nächsten Start wäre der Nutzer wieder bei „kein Index".
          // Der Stempel ist das Modell des Backups: von dort stammt JEDER Vektor, den wir schreiben.
          // Mit dem aktiven Modell gestempelt, ließe der Guard beim nächsten Live-Persist zwei
          // Modelle im selben Index zusammenlaufen (Fall: Backup ohne Modell im Manifest).
          if (damaged !== undefined && await this.reloadWatch.mtime() !== damaged) { li.markUnready(); aborted = true; void this.maybeReload(); return; }
          await li.persist("heal", plan.kind === "restore-only" ? base.manifest.embedding_model : undefined);
          healed = true;
        } finally { this.healRun = null; heal.finish(); }
      });
    } catch (e) {
      // persist/read können werfen (Disk, mkdir, writeBinary). Unbehandelt bliebe der Nutzer
      // ewig auf „automatische Wiederherstellung wird versucht" sitzen.
      console.warn("vault-rag: attemptAutoHeal failed", e);
      li.markUnready();
      new Notice(t("main.autoHealFailed"), 10000);
      return;
    }
    // guter Index steht wieder → stiller Abbruch, keine Notice; Versuch wieder freigeben (s. o.).
    if (aborted) { this.autoHealAttempted = false; return; }
    if (healed) {
      if (plan.kind === "restore-only") {
        // Die Notice verspricht, dass die seither hinzugekommenen Notizen automatisch
        // nachgezogen werden — also auch dafür sorgen. Ohne das blieb der Nutzer dauerhaft
        // unvollständig: die Dirty-List füllen sonst nur `file:modify`/`rename`, und der
        // Nachfrage-Dialog in `loadIndex` hängt an einem erreichbaren Endpunkt, den es in
        // genau diesem Zweig per Definition nicht gibt. Der 60-s-Drain holt sie ab, sobald
        // einer antwortet. Chunk-lose Notizen scheiden dabei von selbst aus (embedNote → null).
        const { missing } = diffIndexVsVault([...base.paths], this.vaultMarkdownPaths());
        await this.pendingQueue.addMany(missing);
        this.syncProgress();
      }
      // Ohne Reindex ehrlich bleiben: der Index steht wieder, ist aber auf dem Stand des
      // Backups. Die Lücke schließt der reguläre Live-Betrieb, sobald ein Endpunkt antwortet.
      new Notice(plan.kind === "restore-and-reindex"
        ? t("main.autoHealRestoredFromBackup", added)
        : t(held ? "main.autoHealRestoredExclusionsOpen" : "main.autoHealRestoredWithoutReindex"), 8000);
      await this.loadIndex(); // lädt den frisch persistierten Container → gesunder Zustand
    } else {
      new Notice(t("main.autoHealIncomplete"), 10000);
    }
  }

  async maybeReload(): Promise<void> {
    if (await this.reloadWatch.mergeFirst()) await this.runIndexOp(() => this.mergeForeign());
  }

  /** Lädt die Datei eines anderen Geräts, wenn eine wartet, und führt sie mit dem eigenen Stand zusammen. Nur innerhalb von `runIndexOp`; auf weitere Vorgänge darf es deshalb nicht warten. */
  private async mergeForeign(): Promise<void> {
    // Solange Obsidian die Notizen noch einliest, gälte jede eigene Zeile als gelöscht.
    if (this.unloaded || this.isSwitchingIndexDir || this.app.workspace.layoutReady === false) return;
    try {
      // Nur eine FREMDE Änderung lädt neu (Sync von einem anderen Gerät): eigene Schreibvorgänge und die Zwischenstände
      // eines laufenden Reindex sieht `reloadWatch` nicht als Änderung (`index_reload.ts`).
      await this.reloadWatch.loadForeign(async () => {
        const prevCount = this.index?.count ?? 0;
        const prevIndex = this.index;
        // Vor dem Laden festhalten: `loadIndex` sät den Indexer neu (mit den Stempeln des geladenen Containers), ein Rückfall auf `prevIndex` braucht
        // die Stempel von davor.
        const prevStamps = this.rowStamps;
        const ownCount = await this.loadIndex({ keepOwn: true });
        if (ownCount === null) return;
        // Jeden "schlechteren" Ausgang abfangen — sowohl Gefahrenzustand (!this.index, z.B.
        // abgeschnittenes notes.i8 eines Fremdgeräts) als auch Suspicious-Shrink —, solange wir
        // vorher einen guten prevIndex hatten. Bedingung direkt im if (statt in einer Zwischenvariable),
        // damit TS prevIndex innerhalb des Blocks als non-null narrowt.
        if (prevIndex && (!this.index || isSuspiciousShrink(prevCount, this.index.count))) {
          const newCount = this.index?.count ?? 0;
          this.index = prevIndex;
          this.indexHealthy = true;
          this.rowStamps = prevStamps;
          this.liveIndexer.init(prevIndex, prevStamps);
          this.stampGap.load(prevIndex.paths, prevIndex.paths.map((p) => prevStamps.get(p) ?? ([0, 0] as [number, number])));
          this.syncProgress();
          new Notice(t("main.reloadWorseIndex", newCount, prevCount), 10000);
        } else {
          // NUR bei gutem, übernommenem Reload snapshotten (siehe Fix 3). Fehlen der Platte viele eigene Zeilen, zuerst schreiben: Gesichert wird, was dort liegt. Ein Handy schreibt nicht
          // von sich aus (wie `mayWriteIndexWithoutEmbedder`) und sichert dann auch nicht, sonst verdrängte der ärmere Stand eine gute Sicherung.
          if (ownCount <= MERGE_WRITE_BACK) void this.snapshotIndex();
          else if (!Platform.isMobile) void this.writeMergedIndex();
        }
      });
    } catch (e) { console.warn("vault-rag: Index eines anderen Geräts nicht geladen", e); }
  }

  private integratorFile(): string { return `${pluginDir(this)}/${INTEGRATOR_FILE}`; }

  private async loadIntegratorStore(): Promise<void> {
    const a = this.app.vault.adapter;
    try {
      // `readTextOrPrev`: ein Abbruch mitten im abbruchsicheren Ersetzen lässt nur `.prev` stehen (Kit B9: Schreiben, Lesen und Löschen gehören zusammen).
      const loaded = await readIntegratorStore(a, this.integratorFile());
      if (loaded !== null) this.integratorStore = loaded;
    } catch (e) {
      // Kaputte Datei: laut melden, NICHT still leer starten (CORE-DATA-01) — der Bestand ist
      // aus dem Index neu berechenbar, das Ablehnungs-Gedaechtnis nicht.
      console.error("[vault-rag] integrator.json unlesbar", e);
      new Notice(t("integrator.reason.write-failed"), 8000);
    }
  }

  private integratorSaveChain: Promise<void> = Promise.resolve();

  private saveIntegratorStore(): Promise<void> {
    // Serialisiert wie runIndexOp: jeder Write sieht den Stand ZUM SCHREIBZEITPUNKT, nicht den
    // beim Aufruf — sonst ueberschreibt ein aelterer Snapshot einen juengeren auf der Platte.
    const next = this.integratorSaveChain.then(
      () => writeIntegratorStore(this.app.vault.adapter, this.integratorFile(), this.integratorStore),
    );
    this.integratorSaveChain = next.catch((e) => { console.error("[vault-rag] integrator.json schreiben", e); });
    return next;
  }

  /** Aufgeloeste ausgehende Links (Ziel-Pfade mit .md) — auch kurze Formen und Frontmatter-Links. */
  private existingLinks(path: string): Set<string> {
    const links = this.app.metadataCache.resolvedLinks[path] ?? {};
    return new Set(Object.keys(links));
  }

  private proposeDeps() {
    return {
      related: (p: string) => this.facade.related(p, { k: this.settings.linkK, minSim: this.settings.linkMinSim }),
      existingLinks: (p: string) => this.existingLinks(p),
      rejected: (p: string) => this.integratorStore.rejectedFor(p),
      now: () => Date.now(),
    };
  }

  /** Rechnet und legt in die Inbox. Wer nur rechnen will (API), nimmt proposeLinks direkt.
   *  `save=false` (Batch-Aufruf aus proposeScope) spart den Store-Write UND das Panel-Refresh
   *  pro Notiz — sonst wäre ein Scope-Lauf über n Notizen O(n²) im Store-Write. Der Aufrufer
   *  ist dann selbst dafür verantwortlich, am Ende EINMAL zu speichern/zu refreshen. */
  async proposeFor(path: string, save = true): Promise<ProposeResult | { kind: "disabled" }> {
    if (!this.settings.integratorEnabled) return { kind: "disabled" };
    let text: string;
    try { text = await this.app.vault.adapter.read(path); } catch { return { kind: "not-indexed" }; }
    const r = proposeLinks(path, text, this.proposeDeps());
    if (r.kind === "proposal") this.integratorStore.upsert(r.proposal);
    else if (r.kind === "nothing-new") this.integratorStore.clearProposal(path);   // alter Vorschlag ist erledigt
    if (save) { await this.saveIntegratorStore(); this.integratorPanel?.refresh(); }
    return r;
  }

  async proposeScope(): Promise<number> {
    const folders = this.settings.integratorFolders;
    if (folders.length === 0) { new Notice(t("integrator.reason.scope-empty")); return 0; }
    this.integratorBusy = true; this.integratorPanel?.refresh();
    let n = 0;
    try {
      for (const f of this.app.vault.getMarkdownFiles()) {
        if (!inScope(f.path, folders)) continue;
        if (isExcluded(this.app, this.settings.exclude, f.path)) continue;
        const r = await this.proposeFor(f.path, false);
        if (r.kind === "proposal") n++;
      }
    } finally {
      // Genau EIN Store-Write je Stapel — auch wenn der Lauf mittendrin abbricht, bleibt der
      // bis dahin erreichte Stand auf der Platte (vorher ging er bei einer Exception verloren).
      try { await this.saveIntegratorStore(); } catch (e) { console.error("[vault-rag] integrator.json schreiben", e); }
      this.integratorBusy = false; this.integratorPanel?.refresh();
    }
    new Notice(t(n === 1 ? "integrator.done.singular" : "integrator.done.plural", String(n)));
    return n;
  }

  private async proposeActiveNote(): Promise<void> {
    const f = this.app.workspace.getActiveFile();
    if (!(f instanceof TFile) || f.extension !== "md") return;
    const r = await this.proposeFor(f.path);
    if (r.kind !== "proposal") {
      const reasonKey = `integrator.reason.${r.kind}`;
      new Notice(t(reasonKey));
    }
  }

  private writeLinkInto(text: string, target: string): WriteResult {
    const r = this.settings.linkTarget === "frontmatter"
      ? appendWikilinkToList(text, this.settings.linkField, target)
      : appendWikilinkToSection(text, this.settings.linkHeading, target);
    if (r.ok) return r;
    // Die Codes des Kit-Bausteins auf die der Plugin-API abbilden.
    const reason = r.reason === "unparseable" ? "frontmatter-unparseable" : r.reason === "invalid-key" ? "not-a-list" : r.reason;
    return { ok: false, reason };
  }

  /** Smart Apply tauscht den Text einer Nutzernotiz atomar (Prüfung im selben Zug wie das Schreiben), nie mit `adapter.read` + `adapter.write`. */
  private async swapNoteText(path: string, expected: string, next: string): Promise<boolean> {
    const r = await swapConfirmed(obsidianWritePorts(this.app), path, expected, next);
    if (r.kind === "error") throw r.reason === "not-found" ? new Error(t("integrator.reason.not-found")) : r.error instanceof Error ? r.error : new Error(errorMessage(r.error));
    if (r.kind !== "stale" && !r.persisted) throw new NoteNotSavedError(path);
    return r.kind !== "stale";
  }

  /** Annehmen aus der Inbox: Hash-Guard gegen den Stand der Berechnung (Spec §4). Prüfung und Schreiben laufen in EINEM
   *  `vault.process` (oder auf dem offenen Quell-Editor), nicht als Lesen, `await`, Schreiben: was dazwischen in der Notiz geschähe, ginge sonst verloren. */
  async acceptLink(path: string, target: string): Promise<AcceptOutcome> {
    const p = this.integratorStore.get(path);
    if (!p) return { kind: "error", reason: "not-found" };
    const expectHash = p.noteHash;
    const r = await applyLinkAtomic(obsidianWritePorts(this.app), {
      path, expectHash, hash: djb2, compute: (text) => this.writeLinkInto(text, target),
    });
    if (r.kind === "stale") {
      this.integratorStore.markStale(path); await this.saveIntegratorStore();
      return { kind: "stale" };
    }
    if (r.kind === "error") {
      // Der Link steht schon im Editor: Der zweite Klick sichert ihn, statt an der eigenen Änderung „veraltet“ zu melden.
      if (r.reason === "not-saved" && this.integratorStore.get(path)?.noteHash === expectHash) { this.integratorStore.updateHash(path, djb2(r.content)); await this.saveIntegratorStore(); }
      return { kind: "error", reason: r.reason };
    }
    this.integratorStore.resolve(path, target, "accepted");
    // Der Text hat sich durch UNS geaendert: der naechste Klick auf derselben Karte darf nicht
    // als stale gelten. Hash auf den geschriebenen Stand setzen — aber nur am Vorschlag, gegen den geschrieben
    // wurde: das Annehmen wartet bis zu 3 s auf Obsidians Speichern, und ein in dieser Zeit neu berechneter
    // Vorschlag traegt schon den Hash seines eigenen, neueren Texts.
    if (this.integratorStore.get(path)?.noteHash === expectHash) this.integratorStore.updateHash(path, djb2(r.content));
    await this.saveIntegratorStore();
    return { kind: r.kind };
  }

  /** Sofort schreiben, ohne Inbox — die Plugin-API-Flaeche (Spec §8). Gleicher atomarer Weg wie `acceptLink`; der Hash-Guard greift, wenn der Aufrufer den Stand seiner Berechnung mitgibt (`noteHash` aus `proposeLinks`). */
  async applyLinkNow(path: string, target: string, noteHash?: number): Promise<VaultRetrievalApplyResult> {
    if (!this.settings.integratorEnabled) return { ok: false, reason: "disabled" };
    if (isExcluded(this.app, this.settings.exclude, path)) return { ok: false, reason: "excluded" };
    const r = await applyLinkAtomic(obsidianWritePorts(this.app), {
      path, expectHash: noteHash ?? null, hash: djb2, compute: (text) => this.writeLinkInto(text, target),
    });
    // Der Vertrag der Plugin-API kennt „beschäftigt“, „nicht gesichert“ und „nicht UTF-8“ nicht; für den Aufrufer ist es dasselbe wie ein gescheitertes Schreiben.
    if (r.kind === "error") return { ok: false, reason: r.reason === "busy" || r.reason === "not-saved" || r.reason === "not-utf8" ? "write-failed" : r.reason };
    if (r.kind === "stale") return { ok: false, reason: "stale" };
    return { ok: true, changed: r.kind === "written" };
  }

  /** Hotkey-Weg durch die Inbox: die Karte der aktiven Notiz zuerst, sonst die neueste; darin das erste Ziel.
   *  Gleiche Wege wie die Knöpfe im Panel (`acceptLink` mit Hash-Guard, `rejectLink`), Rückmeldung als Notice. */
  private async resolveNextProposal(action: "accept" | "reject"): Promise<void> {
    const active = this.app.workspace.getActiveFile()?.path;
    const cards = this.integratorStore.list();   // neueste zuerst
    const card = cards.find(c => c.notePath === active) ?? cards[0];
    const link = card?.links[0];
    if (!card || !link) { new Notice(t("integrator.next.none")); return; }
    const names = `${card.notePath} → ${link.path}`;
    if (action === "reject") {
      await this.rejectLink(card.notePath, link.path);
      new Notice(t("integrator.next.rejected", names));
    } else {
      const r = await this.acceptLink(card.notePath, link.path);
      if (r.kind === "stale") new Notice(t("integrator.reason.stale"));
      else if (r.kind === "error") { const reasonKey = `integrator.reason.${r.reason}`; new Notice(t(reasonKey, noteName(card.notePath))); }
      else new Notice(t("integrator.next.accepted", names));
    }
    this.integratorPanel?.refresh();
  }

  /** Alle Vorschläge der aktiven Notiz wie die Knöpfe „Alle annehmen/ablehnen“. Ohne Karte der aktiven Notiz geschieht nichts: der Befehl nennt „die Notiz“, eine fremde darf er nicht treffen. */
  private async resolveAllProposals(action: "accept" | "reject"): Promise<void> {
    const active = this.app.workspace.getActiveFile()?.path;
    const cards = this.integratorStore.list();
    const card = cards.find(c => c.notePath === active);
    if (!card || card.links.length === 0) { new Notice(t("integrator.next.none")); return; }
    const targets = card.links.map(l => l.path);
    let done = 0;
    let refused = false;
    for (const target of targets) {
      // Währenddessen in der Ansicht abgelehnt oder angenommen: nicht noch einmal anfassen.
      if (!this.integratorStore.get(card.notePath)?.links.some(l => l.path === target)) continue;
      if (action === "reject") { await this.rejectLink(card.notePath, target); done++; continue; }
      const r = await this.acceptLink(card.notePath, target);
      if (r.kind === "stale") { new Notice(t("integrator.reason.stale")); break; }
      if (r.kind === "error") {
        const reasonKey = `integrator.reason.${r.reason}`;
        new Notice(t(reasonKey, noteName(card.notePath)));
        refused = true;
        // Der Grund liegt an der Notiz, nicht am Link: Jeder weitere wartete ebenso lang und meldete dasselbe.
        if (noteRefuses(r.reason)) break;
        continue;
      }
      done++;
    }
    // Kein „angenommen: 0“ hinter der Meldung, warum nichts geschrieben wurde.
    if (done > 0 || !refused) new Notice(t(action === "accept" ? "integrator.all.accepted" : "integrator.all.rejected", String(done), card.notePath));
    this.integratorPanel?.refresh();
  }

  private async rejectLink(path: string, target: string): Promise<void> {
    this.integratorStore.resolve(path, target, "rejected");
    await this.saveIntegratorStore();
  }

  /** Auswahl-Mitschrift für das Umformatieren-Panel (Kit `watchSelection`, 150 ms Ruhe). Nur Anzeige: beim Entladen verworfen. */
  private watchReformatSelection(): void {
    watchSelection(this.plugin, () => { this.captureSelection(); this.reformatPanel?.refresh(); });
  }

  private scheduleEmbed(path: string): void {
    // Noch gesammelte neue Datei (ein Sync meldet oft `create` und gleich `modify`): sie läuft im Bündel mit, das ihren Inhalt erst beim Einbetten liest.
    if (this.createdPaths?.has(path)) { this.scheduleCreated(path); return; }
    (this.embedAfterQuiet ??= this.createEmbedQueue()).schedule(path);
  }

  /** Neue Dateien sammeln, bis Ruhe ist: ein Sync legt Hunderte auf einmal an, und jede einzeln eingebettet wäre ein voller Index-Schreibvorgang. */
  private scheduleCreated(path: string): void {
    (this.createdPaths ??= new Set()).add(path);
    (this.createdAfterQuiet ??= this.createCreatedQueue()).schedule("created");
  }

  private createCreatedQueue(): DebouncedByKey<"created", []> {
    return debouncedByKey<"created", [], void, number>(
      () => { void this.embedCreated(); },
      0,
      { setTimeout: (fn) => window.setTimeout(fn, this.settings.debounceMs), clearTimeout: (id) => { window.clearTimeout(id); } },
    );
  }

  /** Eine einzelne Datei geht den gewohnten Weg; mehrere gehen in die Warteschlange, und ein Drain schreibt Index und Warteliste einmal für alle. */
  private async embedCreated(): Promise<void> {
    const paths = [...(this.createdPaths ?? [])].filter((p) => this.mayEmbed(p));
    this.createdPaths?.clear();
    if (this.isSwitchingIndexDir || paths.length === 0) return;
    if (paths.length === 1) { await this.handleModify(paths[0]!); return; }
    await this.pendingQueue.addMany(paths);
    this.syncProgress();
    await this.maybeDrainPending();
    // Wie in `handleModify`: in der Pause ruht der automatische Integrator, ohne neuen Vektor schlüge er auf altem Stand vor.
    const scoped = this.settings.integratorEnabled && this.indexHealthy && !this.pause.isPaused() ? paths.filter((p) => inScope(p, this.settings.integratorFolders)) : [];
    if (scoped.length === 0) return;
    try {
      for (const p of scoped) await this.proposeFor(p, false);
      await this.saveIntegratorStore();
      this.integratorPanel?.refresh();
    } catch (e) { console.error("[vault-rag] integrator", e); }
  }

  /** Eine Einbettung je Pfad nach Ruhe. Die Ruhezeit steht in den Einstellungen und darf sich zur Laufzeit ändern: der Zeitgeber-Port liest sie beim Planen, das feste `ms` des Bausteins bleibt ungenutzt. */
  private createEmbedQueue(): DebouncedByKey<string, []> {
    return debouncedByKey<string, [], void, number>(
      (path) => { if (this.unloadLeftovers) this.unloadLeftovers.push(path); else void this.handleModify(path); },
      0,
      { setTimeout: (fn) => window.setTimeout(fn, this.settings.debounceMs), clearTimeout: (id) => { window.clearTimeout(id); } },
    );
  }

  /** Entladen: eine noch ausstehende Änderung wird nicht mehr eingebettet (das Plugin geht gerade), aber vorgemerkt; der nächste Start holt sie über die Warteschlange nach. */
  private handOverPendingEmbeds(): void {
    const left: string[] = [];
    this.unloadLeftovers = left;
    this.embedAfterQuiet?.flush();
    (this.embedAfterQuiet ??= this.createEmbedQueue()).dispose();
    this.createdAfterQuiet?.dispose();
    const created = [...(this.createdPaths ?? [])];
    this.createdPaths?.clear();
    const paths = this.isSwitchingIndexDir ? [] : [...new Set([...left, ...created])].filter((p) => this.mayEmbed(p));
    if (paths.length > 0) void this.pendingQueue.addMany(paths).catch((e) => { console.error("vault-rag: ausstehende Änderungen konnten nicht vorgemerkt werden", e); });
  }

  /** Gehört der Pfad überhaupt in den Index (kein Punkt-Pfad, nicht ausgeschlossen, nicht der Index-Ordner selbst)? */
  private mayEmbed(path: string): boolean {
    return !path.startsWith(".") && !isExcluded(this.app, this.settings.exclude, path) && !path.startsWith(this.settings.indexDir + "/");
  }

  private async handleModify(path: string): Promise<void> {
    if (this.isSwitchingIndexDir || !this.mayEmbed(path)) return;
    if (!(await this.inWork.during([path], () => this.embedModified(path)))) return;
    if (this.settings.integratorEnabled && this.indexHealthy && inScope(path, this.settings.integratorFolders)) {
      try { await this.proposeFor(path); } catch (e) { console.error("[vault-rag] integrator", e); }
    }
  }

  /** `false`: Die Notiz ist nicht lesbar, oder die Einbettung ruht. Dann ruht auch der automatische Integrator, denn ohne neuen Vektor schlüge er auf altem Stand vor. */
  private async embedModified(path: string): Promise<boolean> {
    // Stempel VOR dem Lesen: ein zu alter Stempel kostet höchstens eine Anfrage, ein neuer auf altem Text verdeckt die Änderung für immer.
    const stamp = this.stampOf(path);
    let content: string;
    try { content = await readForEmbedding(this.app.vault.adapter, path); } catch { return false; }

    // Pause VOR dem Ready-Check (kein Ping-Umweg): die Änderung wartet in der Queue wie im Offline-Zweig und wird beim
    // Fortsetzen nachgezogen.
    if (this.pause.isPaused()) {
      await this.pendingQueue.add(path);
      this.syncProgress();
      return false;
    }
    if (await this.embedderReady()) {
      let otherDevice = false, paused = false;
      // Mutate+build+persist serialisiert über runIndexOp (Fix 1): sonst könnten parallele
      // Events (z.B. Bulk-Delete/-Modify) verschränkt laufen und dem persist-Guard eine falsche
      // ±1-Differenz vorspiegeln (Shrink-Fehlalarm) oder einen liveIndexer-Instanz-Swap mitten
      // in der Operation erleben.
      await this.runIndexOp(async () => {
        // liveIndexer snapshotten: ein paralleles fire-and-forget resolveAndReconnectEmbedder()
        // könnte this.liveIndexer über die awaits hinweg neu zuweisen → Update auf alter Instanz,
        // buildIndex/persist auf neuer = stiller Verlust. Eine Instanz durchgängig nutzen (vgl. runSearch).
        const li = this.indexerForLive();
        this.embeddingProgress.isEmbedding = true;
        try {
          // Vor dem Einbetten fragen: bei fremdem Modell ginge der Notiztext sonst hinaus, und erst das Schreiben lehnte ab.
          const gate = await li.checkModelAgainstDisk("live");
          if (!gate.allowed) throw new PersistBlockedError(gate.kind ?? "model-mismatch", gate.message ?? "Persist verweigert.");
          // Seit der Prüfung oben pausiert: Der Einbetter wartete sonst und hielt die Reihe an. Ohne `await` bis zum Aufruf, sonst wartet er doch.
          if (this.pause.isPaused()) { paused = true; await this.pendingQueue.add(path); this.syncProgress(); return; }
          const updated = await this.underEmbedOp("modify", () => li.update(path, content, stamp));
          if (stamp) this.stampGap.stamped(path);
          if (updated === "empty") this.emptyNotePaths.add(path); else this.emptyNotePaths.delete(path);
          // buildIndex ERST nach erfolgreichem persist: ein geblockter Persist darf `this.index`
          // nicht mit dem Manifest des Indexers überschreiben (das trägt dessen Embedding-Modell).
          // Sonst läse resolveAndReconnectEmbedder sein `indexModel` aus einem vergifteten
          // In-Memory-Index, verwürfe den passenden Endpunkt und säte den nächsten LiveIndexer
          // (init(this.index)) mit fremden Vektoren unter einem passenden Modellnamen.
          await persistLive(li, this.reloadWatch);
          this.drainBlock = null;
          this.index = this.takeRows(li);
          this.indexHealthy = true; // vormaliger (auch fälschlicher) Block ist aufgehoben — schreibt wieder gesund.
          this.syncProgress();
          this.refresh();
        } catch (e) {
          otherDevice = await this.blockedByOtherDevice(e);
          if (e instanceof PersistBlockedError && !otherDevice) {
            this.indexHealthy = false;
            new Notice(this.persistBlockedMessage(e, t("main.persistBlockedGeneric")), 8000);
          }
          await this.pendingQueue.add(path);
          this.syncProgress();
        } finally {
          this.embeddingProgress.isEmbedding = false;
        }
      });
      if (paused) return false;
      if (otherDevice) await this.maybeReload();
    } else {
      await this.pendingQueue.add(path);
      this.syncProgress();
    }
    return true;
  }

  /** Darf ein Lösch- oder Umbenenn-Ereignis den Index ohne erreichbaren Embedder schreiben? Am Desktop ja (die Zeile braucht keinen Vektor). Ein Handy ohne erreichbaren Endpunkt
   *  schreibt nicht: der Index-Ordner ist gesynct, sein Stand dort kann hinter dem des Desktops liegen, und ein Schreibvorgang von dort ginge als Rückschritt an alle Geräte
   *  (`.claude/rules/index-heilung.md`, `wait-for-sync`). Die Zeile bleibt dann stehen, bis der Desktop sie abräumt. */
  private async mayWriteIndexWithoutEmbedder(): Promise<boolean> {
    return !Platform.isMobile || (await this.embedderAnswers());
  }

  private async handleDelete(path: string): Promise<void> {
    if (path.startsWith(".")) return;
    // Vor jedem Early-Return: die Inbox muss dem Vault folgen, auch waehrend eines Index-Ordner-Wechsels.
    if (this.integratorStore.remove(path)) void this.saveIntegratorStore();
    if (this.isSwitchingIndexDir) return;
    this.heldOffer?.li.remove(path);
    if (!(await this.mayWriteIndexWithoutEmbedder())) return;
    // Kein Embedder nötig: `remove` und `persist` rechnen keinen Vektor. Die frühere Bedingung `embedderReady()` stammte aus dem ersten Wiring (a4c1f92, „offline: defer to
    // next HyperForge reindex“, als ein externer Reindex den Index baute); ohne Erreichbarkeit blieb die Zeile für immer stehen (Pallas-Index 2026-11-12: 3.113 tote Zeilen).
    let otherDevice = false;
    await this.runIndexOp(async () => {
      // Einmal greifen (Minor 6): ein paralleler Instanz-Swap (resolveAndReconnectEmbedder) darf die laufende Operation nicht unter der Hand wechseln. Erst hier und nicht vor der Reihe:
      // Was ein anderes Gerät inzwischen schickte, steht nur im jetzigen Indexer.
      const li = this.indexerForLive();
      try {
        li.remove(path);
        this.stampGap.stamped(path);
        this.emptyNotePaths.delete(path);
        // buildIndex ERST nach erfolgreichem persist (analog handleModify): sonst trüge
        // `this.index.manifest.embedding_model` nach einem geblockten Persist das Modell des
        // Indexers — und resolveAndReconnectEmbedder läse genau daraus sein `indexModel`.
        await persistLive(li, this.reloadWatch);
        this.index = this.takeRows(li);
        this.indexHealthy = true;
        this.syncProgress();
        this.refresh();
      } catch (e) {
        if (await this.blockedByOtherDevice(e)) otherDevice = true;
        else if (e instanceof PersistBlockedError) { this.indexHealthy = false; new Notice(this.persistBlockedMessage(e, t("main.persistBlockedDelete")), 8000); }
        else console.warn("vault-rag: handleDelete failed", e);
      }
    });
    if (otherDevice) await this.dropAfterReload(path);
  }

  /** Der Index des anderen Geräts kennt die gelöschte oder umbenannte Notiz noch: nach dem Zusammenführen noch einmal entfernen. Lief das Laden nicht (ein anderer Lauf ist dran), räumt `sweepDeadRows` ab. */
  private async dropAfterReload(path: string): Promise<void> {
    await this.maybeReload();
    if (this.stampOf(path) === undefined && !(await this.reloadWatch.foreignWaiting())) await this.handleDelete(path);
  }

  private handleRename(newPath: string, oldPath: string): Promise<void> {
    return this.inWork.during([oldPath], () => this.moveRow(newPath, oldPath));
  }

  private async moveRow(newPath: string, oldPath: string): Promise<void> {
    // Noch gesammelte neue Datei, vor dem Bündel umbenannt (neue Notiz bekommt ihren Titel, Sync legt an und benennt um): ohne Umzug läse das Bündel den alten Pfad ins Leere,
    // und unter dem neuen gäbe es keine Zeile, die `rename` mitnehmen könnte. Die Notiz käme nie in den Index.
    if (this.createdPaths?.delete(oldPath) === true) this.scheduleCreated(newPath);
    if (newPath.startsWith(".") || oldPath.startsWith(".")) return;
    // Vor jedem Early-Return: die Inbox muss dem Vault folgen, auch waehrend eines Index-Ordner-Wechsels.
    if (this.integratorStore.rename(oldPath, newPath)) void this.saveIntegratorStore();
    if (this.isSwitchingIndexDir) return;
    if (this.heldOffer) {
      if (isExcluded(this.app, this.settings?.exclude ?? [], newPath)) this.heldOffer.li.remove(oldPath);
      else { this.heldOffer.li.rename(oldPath, newPath); this.heldOffer.renamed.add(newPath); }
    }
    if (!(await this.mayWriteIndexWithoutEmbedder())) { await this.pendingQueue.add(newPath); this.syncProgress(); return; }
    // Kein Embedder nötig: die Zeile zieht samt Vektor und Stempel um, ein Umbenennen ändert den Inhalt nicht. Früher legte der Zweig ohne Embedder nur den neuen Pfad in die
    // Warteschlange, und die Zeile unter dem alten Pfad blieb tot stehen (siehe handleDelete).
    const waited = this.pendingQueue.has(oldPath);
    let otherDevice = false;
    await this.runIndexOp(async () => {
      const li = this.indexerForLive();   // im Vorgang, siehe handleDelete
      try {
        // In „Ausgeschlossene Dateien“ verschoben: die Zeile fällt weg, statt mitzuziehen.
        if (isExcluded(this.app, this.settings?.exclude ?? [], newPath)) li.remove(oldPath);
        else {
          li.rename(oldPath, newPath);
          // Wartete eine Änderung noch auf das Einbetten (vorgemerkt, in der Ruhezeit oder gerade in Arbeit), trägt die Zeile den alten Text, und unter dem alten Pfad fände der Nachzug keine Datei.
          const row = li.stampsSnapshot().get(newPath), file = this.stampOf(newPath);
          if (waited || this.pendingQueue.has(oldPath) || (row && file && (row[0] !== file[0] || row[1] !== file[1]))) await this.pendingQueue.add(newPath);
        }
        this.stampGap.moved(oldPath, newPath);
        if (this.emptyNotePaths.delete(oldPath)) this.emptyNotePaths.add(newPath);
        // buildIndex ERST nach erfolgreichem persist — siehe handleModify/handleDelete.
        await persistLive(li, this.reloadWatch);
        this.index = this.takeRows(li);
        this.indexHealthy = true;
        this.syncProgress();
        this.refresh();
      } catch (e) {
        if (await this.blockedByOtherDevice(e)) { otherDevice = true; await this.pendingQueue.add(newPath); }
        else if (e instanceof PersistBlockedError) { this.indexHealthy = false; await this.pendingQueue.add(newPath); new Notice(this.persistBlockedMessage(e, t("main.persistBlockedRename")), 8000); }
        else console.warn("vault-rag: handleRename failed", e);
      }
    });
    if (otherDevice) await this.dropAfterReload(oldPath);
  }

  /** Wie `handleModify` beim geblockten Persist (Index gilt als ungesund, Meldung), aber die Meldung nur beim ersten Mal je Art und die nächsten Versuche nach 2, 4, 8 … höchstens 60 Minuten. */
  private noteDrainBlock(e: PersistBlockedError): void {
    this.indexHealthy = false;
    const text = this.persistBlockedMessage(e, t("main.persistBlockedGeneric"));   // merkt die Art und schreibt sie in die Konsole
    if (this.postponeDrain(e.kind)) new Notice(text, 8000);
  }

  /** Der nächste Drain erst nach 2, 4, 8 … höchstens 60 Minuten. `true` beim ersten Mal je Art: dann gehört eine Meldung dazu. */
  private postponeDrain(kind: string): boolean {
    const count = this.drainBlock?.kind === kind ? this.drainBlock.count + 1 : 1;
    this.drainBlock = { kind, count, until: Date.now() + Math.min(60_000 * 2 ** count, 3_600_000), endpoint: this.activeEmbeddingEndpoint ?? null };
    return count === 1;
  }

  /** Der Server antwortet, bettet aber nicht ein: einmal melden, dann in wachsendem Abstand wieder versuchen. Gerufen, wenn alles Offene schon wieder in der Warteschlange steht. */
  private noteDrainGivenUp(e: unknown): void {
    this.postponeDrain("embed");
    if (this.drainSilentReported) return;
    this.drainSilentReported = true;
    new Notice(t("main.drainServerSilent", errorMessage(e), this.embeddingModelInUse, this.pendingQueue.size), 10000);
  }

  /** Bettet der Server überhaupt ein? Gefragt mit einem Wort, wenn mehrere Notizen nacheinander scheiterten: `embedderReady()` sieht nur, ob er Modelle auflistet, nicht, ob er dieses hat. */
  private async serverEmbeds(): Promise<boolean> {
    try { return (await this.underEmbedOp("drain", () => this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true).embed(["test"]))).length > 0; } catch { return false; }
  }

  private async maybeDrainPending(): Promise<void> {
    if (this.isSwitchingIndexDir) return;
    if (this.pendingQueue.size === 0) return;
    // Gilt der Index als beschädigt, zeigt erst ein gelungenes Schreiben, dass er heil ist: Das wartet nicht auf die abgelehnten Notizen.
    if (this.indexHealthy && !this.pendingQueue.anyDue((p) => this.drainRetry.due(p, drainState(this.activeEmbeddingEndpoint, this.embeddingModelInUse, this.stampOf(p))))) return;
    if (this.pause.isPaused()) return;
    if (this.drainBlock && Date.now() < this.drainBlock.until) return;
    if (!(await this.embedderReady())) return;
    await this.drainPending();
  }

  private async drainPending(): Promise<void> {
    let written = 0;   // so viele frisch eingebettete Zeilen stehen durch diesen Lauf auf der Platte
    let otherDevice = false, paused = false;
    // Mutate+build+persist serialisiert über runIndexOp (Fix 1) — analog den anderen drei Live-Pfaden.
    await this.runIndexOp(async () => {
      if (this.unloaded || this.isSwitchingIndexDir) return;
      // Indexer und Ordner erst hier greifen, nicht vor der Kette: ein Ordnerwechsel oder `resolveAndReconnectEmbedder` tauscht sie, während der Drain wartet.
      // Danach einmal gesnapshottet, damit Update, `buildIndex` und `persist` auf derselben Instanz laufen.
      const li = this.liveIndexer;
      const dir = this.settings?.indexDir;
      // Ersetzte ein Modellwechsel den Indexer im Lauf, trägt der Ersatz den Stand von vorher und schriebe ihn mit dem nächsten Ereignis zurück: neu säen.
      const nachziehen = (index: VectorIndex): void => {
        if (this.liveIndexer !== li && dir === this.settings?.indexDir) this.liveIndexer.init(index, li.stampsSnapshot());
      };
      // Erst hier herausnehmen: zwei überlappende Drains strichen sonst einander die laufenden Pfade aus der Warteliste.
      const paths = this.pendingQueue.drain((p) => this.drainRetry.due(p, drainState(this.activeEmbeddingEndpoint, this.embeddingModelInUse, this.stampOf(p))));
      if (paths.length === 0 && this.indexHealthy) return;
      let done: string[] = [];
      const settled = new Set<string>();
      try {
        this.embeddingProgress.isEmbedding = true;
        // Vor dem Einbetten fragen wie `runHeal`: sperrt der Guard das Schreiben ohnehin (anderes Modell, Container unlesbar), wäre jede Anfrage vergeblich.
        const gate = await li.checkModelAgainstDisk("heal");
        if (!gate.allowed) throw new PersistBlockedError(gate.kind ?? "model-mismatch", gate.message ?? "Persist verweigert.");
        const failed: string[] = [];
        const rejected = new Map<string, string>();   // davon vom Server abgelehnt, mit dem Stand (`drainState`), für den das gilt
        let inARow = 0;             // gescheiterte Notizen nacheinander, seit der Server zuletzt etwas eingebettet hat
        let askAfter = DRAIN_FAILURES_IN_A_ROW;
        let unsaved = false;        // im Speicher steht etwas, das noch nicht im Index auf der Platte ist
        let saved = false;          // dieser Lauf hat den Index geschrieben
        let givenUp: unknown = null;   // der letzte Fehler, wenn der Server gar nicht einbettet
        // Zeilen, deren Stempel zum Stand auf der Platte passt, sind aktuell und werden nicht neu eingebettet; ein Nullvektor ist es trotz Stempel nicht.
        const stamps = li.stampsSnapshot();
        const rows = li.buildIndex();
        const dead = new Set(findDeadVectorPaths(rows.paths, rows.vectors, rows.dim));
        let embedded = 0;
        for (const path of paths) {
          if (this.unloaded) break;
          // Zwischenstand: Index und Warteliste alle paar hundert eingebettete Notizen, damit ein Schließen der App den Lauf nicht verliert. Gescheiterte zählen nicht: ein Server ohne das
          // Modell löste sonst alle 200 Versuche ein Schreiben des ganzen Index aus, in dem nichts Neues stand.
          if (embedded >= DRAIN_CHECKPOINT) {
            const batch = embedded;
            embedded = 0;
            try {
              await persistLive(li, this.reloadWatch);
              written += batch;
              unsaved = false; saved = true;
              this.index = this.takeRows(li);   // vor `settle`: ein Neusäen dazwischen nähme sonst die alte Zeile
              nachziehen(this.index);
              this.indexHealthy = true;
              this.drainBlock = null;
              await this.pendingQueue.settle(done);
              for (const p of done) settled.add(p);
              done = [];
              this.syncProgress();
            } catch (e) {
              // Viele leer gewordene Notizen am Anfang: ob der Lauf insgesamt schrumpft, entscheidet erst der Schluss-Schreibvorgang.
              // Liegt dort inzwischen der Index eines anderen Geräts, hört der Lauf auf: erst zusammenführen, dann weiter.
              if (!(e instanceof PersistBlockedError && e.kind === "shrink") || await this.blockedByOtherDevice(e)) throw e;
            }
          }
          done.push(path);
          // Seit dem Vormerken ausgeschlossen (Umbenennen, geänderte Einstellung): nicht einbetten.
          if (isExcluded(this.app, this.settings?.exclude ?? [], path)) continue;
          const now = this.stampOf(path);
          const old = stamps.get(path);
          if (now && old && old[0] === now[0] && old[1] === now[1] && !dead.has(path)) {
            unsaved = true;   // Sie wartet noch, obwohl ihre Zeile stimmt: Das letzte Schreiben kann gescheitert sein. Ob, weiß hier niemand, also einmal schreiben.
            continue;
          }
          let content: string;
          try { content = await readForEmbedding(this.app.vault.adapter, path); }
          catch { continue; /* Datei gelöscht oder unlesbar — überspringen */ }
          // Aufhören statt warten: Der Einbetter hielte bis zum Fortsetzen die Reihe an, und mit ihr Löschen, Umbenennen und Neuladen. Ohne `await` bis zum Aufruf, sonst wartet er doch.
          if (this.pause.isPaused()) { paused = true; done.pop(); break; }
          try {
            const result = await this.underEmbedOp("drain", () => li.update(path, content, now));
            embedded++;
            unsaved = true;
            if (result !== "empty") { inARow = 0; askAfter = DRAIN_FAILURES_IN_A_ROW; }   // eine leere Notiz fragt den Server nicht
            if (now) this.stampGap.stamped(path);
            if (result === "empty") this.emptyNotePaths.add(path); else this.emptyNotePaths.delete(path);
            this.drainFailedReported.delete(path);
          } catch (e) {
            // Ein Embedding-Fehler (zu große Notiz, Zeitüberschreitung, Server) ist kein Löschen: zurücklegen und zählen wie der Voll-Reindex
            // (`report.failed`), gemeldet einmal je Notiz, damit ein dauerhaft scheiternder Pfad nicht jede Minute eine Notice wirft.
            console.warn(`vault-rag: Drain konnte ${path} nicht einbetten`, e);
            failed.push(path);
            done.pop();
            rejected.set(path, drainState(this.activeEmbeddingEndpoint, this.embeddingModelInUse, now));
            // Drei nacheinander: liegt es am Server statt an den Notizen, scheiterten alle übrigen genauso, bei Tausenden Wartenden jede Minute von vorn.
            if (++inARow < askAfter) continue;
            if (this.pause.isPaused()) { paused = true; break; }   // die Probe käme gar nicht hinaus
            if (!(await this.serverEmbeds())) {
              givenUp = e;
              for (const p of failed.slice(-inARow)) rejected.delete(p);   // an ihnen lag es nicht: Sie kommen mit dem Server zurück
              break;
            }
            inARow = 0;
            askAfter = Math.min(askAfter * 2, 48);   // die Grenze ist zugleich, was höchstens ins Leere geht, wenn der Server jetzt ausfällt
          }
        }
        for (const p of paths) { const state = rejected.get(p); if (state === undefined) this.drainRetry.forget(p); else this.drainRetry.failed(p, state); }
        this.drainEmbedFailures += failed.length;
        if (givenUp !== null || paused) {
          // Alles Unversuchte zurück in die Warteschlange, die gescheiterten dahinter: Der nächste Versuch beginnt mit anderen Notizen.
          const finished = new Set([...done, ...settled, ...failed]);
          await this.pendingQueue.addMany([...paths.filter((p) => !finished.has(p)), ...failed]);
        } else if (failed.length > 0) {
          await this.pendingQueue.addMany(failed);
          const neu = failed.filter((p) => !this.drainFailedReported.has(p));
          for (const p of neu) this.drainFailedReported.add(p);
          if (neu.length > 0) new Notice(t("main.drainEmbedFailed", neu.length));
        }
        // clear() nicht aufrufen: sonst gehen Pfade verloren, die während des Laufs neu reinkamen.
        // buildIndex ERST nach erfolgreichem persist (Begründung s. handleModify): ein geblockter
        // Persist lässt `this.index` unberührt, statt ihn mit einem fremden Modell zu stempeln.
        // Ohne Neues wird nicht geschrieben: eine Notiz, die immer scheitert, schriebe sonst jede Minute den ganzen Index. Ausnahme: Nach einem geblockten Schreiben zeigt erst ein gelungenes, dass
        // der Index wieder heil ist, auch wenn gerade keine Notiz eingebettet werden kann.
        if (unsaved || !this.indexHealthy) {
          await persistLive(li, this.reloadWatch);
          written += embedded;
          saved = true;
          this.index = this.takeRows(li);
          nachziehen(this.index);
          this.indexHealthy = true;
        }
        if (saved || (givenUp === null && !paused)) this.drainBlock = null;   // sonst wächst der Abstand weiter
        if (givenUp === null && !paused) this.drainSilentReported = false;
        // Erst jetzt aus der Warteliste streichen: gescheiterte stehen per `addMany` wieder in der Liste, neu Hinzugekommene bleiben. Beim Entladen nur das Erledigte.
        await this.pendingQueue.settle(this.unloaded ? done : paths);
        if (givenUp !== null) this.noteDrainGivenUp(givenUp);
        this.syncProgress();
        if (saved) this.refresh();
      } catch (e) {
        otherDevice = await this.blockedByOtherDevice(e);
        if (otherDevice) console.debug("vault-rag: Ein anderes Gerät hat seinen Index geschickt; erst zusammenführen, dann weiter");
        else if (e instanceof PersistBlockedError) this.noteDrainBlock(e);
        else console.warn("vault-rag: Drain fehlgeschlagen", e);
        // Ein geblockter Persist (unreadable/shrink/model-mismatch) heißt, dass seit dem letzten Zwischenstand keine dieser Notizen
        // auf der Platte gelandet ist: zurücklegen, sonst trüge sie nichts je wieder ein (besonders nach dem Auto-Heal-Restore).
        // Was im Speicher schon neu ist, erkennt der nächste Lauf am Stempel und schreibt es ohne neue Anfrage.
        await this.pendingQueue.addMany(paths.filter((p) => !settled.has(p)));
        await this.pendingQueue.settle(paths);
        this.syncProgress();
      } finally {
        this.embeddingProgress.isEmbedding = false;
      }
    });
    // Aus der Sicherung kommen die Zeilen zurück, wenn ein anderes Gerät die Datei ersetzt, während Obsidian zu ist.
    if (written > MERGE_WRITE_BACK && !this.unloaded) void this.snapshotIndex();
    if (otherDevice) await this.maybeReload();
  }

  vaultMarkdownPaths(): string[] {
    return this.vaultMarkdownFiles().map(f => f.path);
  }

  /** Alle Markdown-Pfade des Tresors, ungefiltert (die Einstellungszeile „Ausschlüsse“ zählt daran, wie viele Pfade ein Eintrag trifft; `vaultMarkdownPaths` hat die ausgeschlossenen schon entfernt). */
  allMarkdownPaths(): string[] {
    return this.app.vault.getMarkdownFiles().map(f => f.path);
  }

  /** Wie `vaultMarkdownPaths`, aber mit den TFiles — die tragen `stat` (mtime/size) im Speicher,
   *  ohne Dateizugriff. Grundlage des Waechters gegen veraltete Vektoren. */
  private vaultMarkdownFiles(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter(f => {
      const p = f.path;
      if (p.startsWith(".")) return false;
      if (isExcluded(this.app, this.settings.exclude, p)) return false;
      if (p.startsWith(this.settings.indexDir + "/")) return false;
      return true;
    });
  }

  /** Datei-Stempel je Pfad fuer `findStaleVectorPaths` — aus `TFile.stat`, kostet nichts. */
  private vaultStamps(): Map<string, [number, number]> {
    const m = new Map<string, [number, number]>();
    for (const f of this.vaultMarkdownFiles()) m.set(f.path, [f.stat.mtime, f.stat.size]);
    return m;
  }

  /** Stempel EINER Datei — fuer die Live-Pfade (update) und als `stampFor`-Callback. */
  private stampOf(path: string): [number, number] | undefined {
    const f = this.app.vault.getFileByPath(path);
    return f ? [f.stat.mtime, f.stat.size] : undefined;
  }

  /**
   * Ein `disablePlugin` beendet einen laufenden `reindexAll` NICHT von selbst: der Promise
   * lebt weiter, arbeitet seine Pfadliste ab, belegt den Embedding-Endpunkt und schreibt am
   * Ende seinen Container — in ein Plugin hinein, das es nicht mehr gibt. Der Abbruchwunsch
   * beendet ihn an der naechsten Gruppengrenze; der bis dahin erreichte Stand ist vollstaendig
   * und wird geschrieben.
   */
  onunload(): void {
    this.unloaded = true;
    this.stopIndexRuns();
    this.expireHeldOffer();
  }

  /** Bricht den startenden oder laufenden Voll-Reindex ab (`reindex-cancel` am CLI). `false`: es lief keiner, nichts wurde angefasst, auch nicht der Nachzug. */
  private cancelRunningReindex(): boolean {
    if (this.reindexRun === null) return false;
    this.stopIndexRuns();
    return true;
  }

  /** Der Befehl „Stop reindexing the vault“: Voll-Reindex oder Nachzug fehlender Notizen. `false`: es lief keiner von beiden. */
  private cancelIndexRun(): boolean {
    if (this.reindexRun === null && !this.healSlot.running()) return false;
    this.stopIndexRuns();
    return true;
  }

  /** `reindexRun` steht vom Start bis zum Ende des Laufs: solange `running` wahr ist, weist `startReindex` ab. */
  private reindexState(): ReindexState {
    const running = this.reindexRun !== null;
    const progress = running ? this.embeddingProgress.reindex : null;
    return { running, healing: this.healSlot.running(), done: progress?.done ?? 0, total: progress?.total ?? 0, last: this.lastReindex };
  }

  /** Bittet jeden Lauf aufzuhören: den Voll-Reindex an der nächsten Gruppengrenze, den Nachzug vor der nächsten Notiz. */
  private stopIndexRuns(): void {
    this.reindexRun?.abort();
    this.healRun?.abort();
    for (const li of this.runningIndexers) li.cancelReindex();
    this.liveIndexer?.cancelReindex();   // verpufft, wenn dort kein Lauf aktiv ist
  }

  /** Der Indexer, auf den ein Live-Ereignis (Ändern, Löschen, Umbenennen) schreibt. Während eines Voll-Reindex ist das der rechnende: nur er zeichnet die Pfade auf, die der
   *  Lauf am Ende über den Snapshot legt, und nur er schreibt den Endstand. Ersetzt `applyEmbeddingResolution` `this.liveIndexer` mitten im Lauf (Modellname geändert), schriebe
   *  ein Ereignis auf den Ersatz, und der Endstand des Laufs überschriebe es: die neu angelegte Notiz fehlte im Index (Doku-Vault, 2026-11-21: 11 Notizen). */
  private indexerForLive(): LiveIndexer {
    return this.reindexingIndexer ?? this.liveIndexer;
  }

  /** Merkt `li` für den Abbruch, solange `fn` läuft. */
  private async whileRunning<T>(li: LiveIndexer, fn: () => Promise<T>): Promise<T> {
    this.runningIndexers.add(li);
    try { return await fn(); } finally { this.runningIndexers.delete(li); }
  }

  /** Was ein Voll-Reindex jetzt täte: welche Notizen, mit welchem Modell. Liest nur, ohne Netz (Grundlage eines Probelaufs); `startReindex` führt den Plan aus,
   *  den es nach der Erreichbarkeitsprüfung rechnet (die Auflösung der Endpunkte kann das Modell ändern). */
  private reindexPlan(): ReindexPlan {
    return { paths: this.vaultMarkdownPaths(), model: this.embeddingModelInUse };
  }

  /** Startet einen Voll-Reindex und kehrt zurück, sobald er läuft, ohne auf sein Ende zu warten. Während ein Lauf unterwegs ist, wird ein zweiter abgewiesen: der
   *  Platz wird vor dem ersten `await` belegt. Zur Abweisung zeigt es keine Meldung, die baut der Aufrufer. `finished` wirft nie. */
  async startReindex(offerWhenHeld = false): Promise<ReindexStart> {
    if (this.healSlot.running()) return { started: false, reason: "healing" };
    const run = this.reindexSlot.begin();
    if (!run) return { started: false, reason: "running" };
    this.reindexRun = run;
    const release = (): void => { this.reindexRun = null; run.finish(); };
    let finished: Promise<void> | null = null;
    try {
      const ready = await this.embedderReady();
      if (run.signal.aborted) return { started: false, reason: "cancelled" };
      if (!ready) return { started: false, reason: "unreachable" };
      const plan = this.reindexPlan();
      this.expireHeldOffer();
      finished = this.runReindex(plan, run, offerWhenHeld)
        .catch((e: unknown) => { this.lastReindex = "failed"; console.warn("vault-rag: reindexVault failed", e); })
        .finally(release);
      return { started: true, plan, finished };
    } finally {
      if (finished === null) release();
    }
  }

  /** Der Voll-Reindex für Befehl und Knopf: meldet eine Abweisung und kehrt erst am Ende des Laufs zurück. `true`: ein Lauf wurde gestartet. */
  async reindexVault(): Promise<boolean> {
    if (this.settings?.excludeUnconfirmed === true && !(await this.confirmExclusions())) return false;
    if (this.pause.isPaused()) new Notice(t("main.embedderPaused"));   // der Lauf wartet an der Gruppengrenze, bis es weitergeht
    const start = await this.startReindex(true);
    if (!start.started) {
      new Notice(t(REINDEX_NOT_STARTED[start.reason]));
      return false;
    }
    await start.finished;
    this.showHeldOffer();
    return true;
  }

  /** Der Lauf selbst. Bis zum ersten `await` steht der Fortschritt: wer nach `startReindex` fragt oder abbricht, trifft ihn. */
  private async runReindex(plan: ReindexPlan, run: Run, offerWhenHeld = false): Promise<void> {
    const allPaths = plan.paths;
    const total = allPaths.length;
    const notice = new Notice(t("main.indexingProgress", 0, total), 0);
    // Statusleiste fürs Reindex einblenden (falls aus), damit man die Notice wegklicken kann
    // und den Fortschritt unten weiterverfolgt; am Ende auf das Setting zurücksetzen.
    const releaseStatus = this.statusBar?.reveal();
    this.embeddingProgress.isEmbedding = true;
    this.embeddingProgress.reindex = { done: 0, total };
    this.updateStatusBar();
    const emptyBefore = new Set(this.emptyNotePaths);
    // Den Indexer, der rechnet, vor dem ersten await festhalten (wie `healVault`): mit dem Endpunkt-Manager löst jedes `embed` neu auf, und
    // `applyEmbeddingResolution` ersetzt dabei `this.liveIndexer` durch einen aus dem alten Index gesäten. Die Vektoren des Laufs stecken in `li`;
    // `buildIndex`/`persist` auf `this.liveIndexer` schrieben den Stand von vor dem Lauf (llm-setup, 2026-11-03: 2 h 14 min Rechenzeit, `count: 0`).
    const li = this.liveIndexer;
    const dir = this.settings.indexDir;
    this.reindexingIndexer = li;
    const wasReady = li.isReady();   // für den gehaltenen Lauf: dann steht im Indexer nur der frische Teil
    let altBis = 0;   // so viele Notizen waren fertig, solange noch das Modell des Plans aufgelöst war
    let erreicht = 0;   // so viele Notizen hat der Lauf entschieden; nach einem Abbruch tragen die übrigen ihre alte Zeile
    let ersteAndere = -1;   // Notizen vor dieser Zahl rechnete noch das Modell des Plans
    let letzteAndere = 0;   // bis zu dieser Zahl rechnete zuletzt ein anderes Modell; A→B→A liegt dazwischen
    try {
      const report = await this.underEmbedOp("reindex", () => this.whileRunning(li, () => li.reindexAll(
        allPaths,
        (p) => readForEmbedding(this.app.vault.adapter, p),
        (done, _indexed, tot) => {
          if (this.embeddingModelInUse === plan.model) altBis = done;
          else { if (ersteAndere < 0) ersteAndere = done - 1; letzteAndere = done; }
          erreicht = done;
          this.embeddingProgress.reindex = { done, total: tot };
          this.updateStatusBar();
          notice.setMessage(t("main.indexingProgress", done, tot));
        },
        (p) => this.stampOf(p),
      )));
      // Voll-Reindex hat den ganzen Vault gelesen → frischeste Leer-Klassifikation. Nach einem
      // ABBRUCH gilt das nicht: `skippedEmpty` kennt dann nur die bis dahin gesehenen leeren
      // Notizen, und ein Ersetzen wuerfe alle uebrigen bekannten Leeren weg — sie erschienen
      // danach als Phantom-Defizit in der Delta-Anzeige. Bei Abbruch wird deshalb ergaenzt.
      // Auch ohne Abbruch kennt `skippedEmpty` nur den Snapshot vom Start: was die Live-Handler WAEHREND des
      // Laufs veraendert haben (leer geworden / wieder gefuellt), steht im Unterschied zu `emptyBefore`
      // und bleibt erhalten, statt von der Zuweisung ueberschrieben zu werden.
      if (report.cancelled) for (const p of report.skippedEmpty) this.emptyNotePaths.add(p);
      else {
        const liveAdded = [...this.emptyNotePaths].filter(p => !emptyBefore.has(p));
        const liveRemoved = [...emptyBefore].filter(p => !this.emptyNotePaths.has(p));
        const next = new Set([...report.skippedEmpty, ...liveAdded]);
        for (const p of liveRemoved) next.delete(p);
        this.emptyNotePaths = next;
      }
      // Bevor der Suchindex ersetzt wird. `report.held`: Notizen scheiterten, deren alte Zeile sich nicht behalten ließ (anderes Modell, Container unlesbar oder nie geladen);
      // geschrieben wurde nichts darüber, und `persist` verweigert es. Nach einem Abbruch zusätzlich die eigene Frage an die Platte: die Sperre des Kits greift nicht, wenn der
      // Bestand im Speicher vollständig ist, `persist("reindex")` prüft kein Modell und schriebe ihn dann über einen unlesbaren oder fremden Container.
      const platte = report.cancelled ? await li.checkModelAgainstDisk("heal") : null;
      // Der Indexer sieht einen Abbruch nur an der Gruppengrenze. Kam er während der Pause in der letzten Gruppe, scheitert deren Anfrage (`EmbeddingPausedError`) und der Lauf endet
      // ohne weitere Grenze: der Bericht sagt dann „gescheitert“, gemeint war „abgebrochen“.
      const abgebrochen = report.cancelled || run.signal.aborted;
      // `rolledBack`: der abgebrochene Lauf hat seine Zeilen verworfen und nichts geschrieben (anderes Modell oder Container unlesbar);
      // den Bestand im Speicher nicht als neuen Suchindex bauen und schreiben.
      if (report.held || report.rolledBack || (platte !== null && !platte.allowed)) {
        if (report.held) {
          if (offerWhenHeld && !report.cancelled && report.added > 0) {   // ohne eine eingebettete Notiz schriebe ein Ja nur Verlust
            const mark = await this.containerMark(dir);
            if (!run.signal.aborted && dir === this.settings.indexDir) this.holdForOffer(li, dir, mark, report);
          }
          this.reseedFromSearchIndex(wasReady);
          await this.queueFailedNotes(report.failed);
        }
        this.lastReindex = abgebrochen ? "cancelled" : report.added === 0 ? "failed" : "incomplete";
        notice.setMessage(report.held
          ? this.blockedMessage("incomplete", t("main.indexingFailed"))
          : t(platte?.kind === "unreadable" ? "main.indexingCancelledUnreadable" : "main.indexingCancelledUnchanged", report.added, total));
        return;
      }
      this.index = this.takeRows(li);
      // Löste der Endpunkt im Lauf ein anderes Modell auf, stammen die Vektoren von ihm, `li` trägt aber noch den alten Namen: mit dem neuen stempeln, sonst sperrt der
      // Modell-Guard jedes spätere Live-Schreiben. Was vor dem Wechsel gerechnet oder aus dem alten Bestand behalten wurde, geht in die Warteschlange.
      // Auch nach einem Abbruch: nach einem Wechsel schreibt der Indexer selbst nichts, die Zeilen nach dem Wechsel stammen aber vom neuen Modell. Dann gehen
      // zusätzlich die nicht erreichten Notizen (alte Zeilen) in die Warteschlange.
      const stempel = report.added > 0 && this.liveIndexer !== li && this.activeEmbeddingEndpoint !== null && this.embeddingModelInUse !== plan.model
        ? this.embeddingModelInUse || undefined : undefined;
      // Kehrte der Endpunkt zum Modell des Plans zurück (A→B→A), steht der Endzustand auf dem Namen des Plans, die Zeilen dazwischen stammen aber von B: `report.modelSwitched`
      // meldet es, die Notizen im Fenster der anderen Modelle (mit einer Notiz Rand, weil ein Wechsel mitten in einer Gruppe liegen kann) gehen in die Warteschlange.
      const zwischen = report.modelSwitched && !stempel && ersteAndere >= 0 ? allPaths.slice(Math.max(0, ersteAndere - 1), letzteAndere + 1) : [];
      const nachzubetten = stempel ? [...new Set([...allPaths.slice(0, altBis), ...(report.cancelled ? allPaths.slice(erreicht) : []), ...report.kept])] : [...zwischen];
      // Was der Drain neu rechnen soll, verliert den Stempel schon im Container: sonst hielte er die Zeile für aktuell, auch nach einem Neustart oder auf einem anderen Gerät.
      const ohneStempel = li.stampsSnapshot();
      let verworfen = false;
      for (const p of [...nachzubetten, ...report.failed]) verworfen = ohneStempel.delete(p) || verworfen;
      if (verworfen) { li.init(this.index, ohneStempel); this.rowStamps = ohneStempel; }
      if (stempel) this.index.manifest.embedding_model = stempel;
      // Totalausfall: keine Notiz neu gerechnet. Ein Schreiben gäbe dem alten Stand ein neues `built_at`, und das ist das Alter, nach dem die Auto-Heilung eine Sicherung
      // beurteilt (`decideHealWrite`); dazu entstünde eine Sicherung ohne neuen Inhalt. Ist die Platte unlesbar oder fremd, wird wie bisher geschrieben.
      const nichtsNeues = !report.cancelled && report.added === 0 && report.failed.length > 0 && (await li.checkModelAgainstDisk("heal")).allowed;
      if (!nichtsNeues) {
        // Erst nach dem Verwerfen zählen, und nur, wenn der Stand auch geschrieben wird: Beim Totalausfall behält die Platte ihre Stempel.
        this.adoptRunStamps(li, this.index, { complete: !report.cancelled && report.kept.length === 0 && !verworfen, verworfen });
        await li.persist("reindex", stempel);
      }
      this.indexHealthy = true;
      this.refresh();
      if (!nichtsNeues) void this.snapshotIndex();
      // Notizen, deren Embedding im Lauf scheiterte (Anfrage zu lang, Frist, Endpunkt gestört), tragen ihre alte Zeile oder fehlen: sie in die Warteschlange legen (der 60-s-Drain
      // holt sie) und es sagen, statt „Vault indiziert“ zu melden (Doku-Vault, 2026-11-21: eine 76-KB-Notiz fehlte still).
      // Ersetzte `applyEmbeddingResolution` den Indexer im Lauf, trägt `this.liveIndexer` noch den Stand von vor dem Lauf: das nächste Live-Ereignis schriebe ihn über den Endstand
      // (gesperrt vom Schrumpf-Guard, der Index stünde auf „nicht gesund“). Neu säen aus dem Stand des Laufs, mit dem Modellnamen, den die Platte jetzt trägt (der Modell-Guard
      // vergleicht genau diesen) und den Stempeln des Laufs.
      if (this.liveIndexer !== li) {
        const gesaet = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), this.settings.indexDir, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), this.index.manifest.embedding_model, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
        gesaet.init(this.index, li.stampsSnapshot());
        this.liveIndexer = gesaet;
      }
      await this.queueFailedNotes([...report.failed, ...nachzubetten]);
      this.lastReindex = abgebrochen ? "cancelled" : report.failed.length === 0 ? "ok" : report.added === 0 ? "failed" : "incomplete";
      notice.setMessage(abgebrochen
        ? t("main.indexingCancelled", report.added, total)
        : report.failed.length > 0
          ? t("main.indexingCompleteWithFailures", report.added, report.failed.length) + (report.kept.length > 0 ? t("main.indexingKeptSuffix", report.kept.length) : "")
          : t("main.indexingComplete", report.added));
    } catch (e) {
      this.lastReindex = "failed";
      console.warn("vault-rag: reindexVault failed", e);
      notice.setMessage(this.persistBlockedMessage(e, t("main.indexingFailed")));
    } finally {
      if (this.reindexingIndexer === li) this.reindexingIndexer = null;
      this.embeddingProgress.reindex = null;
      this.embeddingProgress.isEmbedding = false;
      this.syncProgress();
      releaseStatus?.();
      window.setTimeout(() => notice.hide(), 4000);
    }
  }

  /** Nach einem Lauf, der den Bestand ersetzt oder nach einem Abbruch mischt. `complete`: jede Zeile ist neu gerechnet und gestempelt; sonst zählen die Stempel des Indexers.
   *  `verworfen`: kein einziger Stempel heißt dann „alle sollen neu gebettet werden“, nicht „Altbestand ohne Stempel-Feld“. */
  private adoptRunStamps(li: LiveIndexer, index: VectorIndex, { complete, verworfen }: { complete: boolean; verworfen: boolean }): void {
    if (complete) { this.stampGap.settle(); return; }
    const stamps = li.stampsSnapshot();
    this.stampGap.load(index.paths, stamps.size === 0 && !verworfen ? undefined : index.paths.map((p) => stamps.get(p) ?? ([0, 0] as [number, number])));
  }

  /** Stand von `index.bin` als Vergleichswert (Änderungszeit und Größe); `null`: keiner zu bekommen. */
  private async containerMark(dir: string): Promise<string | null> {
    try {
      const stat = await this.app.vault.adapter.stat(`${dir}/${CONTAINER_FILE}`);
      return stat ? `${stat.mtime}:${stat.size}` : null;
    } catch { return null; }
  }

  /** Legt den gehaltenen Lauf für das Fenster beiseite. Der Indexer des Laufs gehört danach dem Angebot allein: die Live-Ereignisse brauchen einen anderen, den der Aufrufer aus dem Suchindex sät. Ohne `await`, damit zwischen beidem kein Ereignis den Lauf-Indexer trifft. */
  private holdForOffer(li: LiveIndexer, dir: string, mark: string | null, report: ReindexReport): void {
    if (this.liveIndexer === li) this.liveIndexer = new LiveIndexer(trackOwnWrites(this.app.vault.adapter, (p) => this.adoptOwnIndexWrite(p)), dir, this.countedEmbedder(() => `indexer:${this.embedOp}`, "wait", true), this.embeddingModelInUse, { dim: 256, modelOfLastEmbed: () => this.embeddingModelInUse });
    this.reindexingIndexer = null;
    this.heldOffer = { id: ++this.heldOfferCount, li, dir, mark, atRisk: report.atRisk, failed: [...report.failed], kept: report.kept.length, renamed: new Set(), shown: false };
  }

  private expireHeldOffer(): void {
    this.heldOffer = null;
    this.heldWindowAbort?.abort();
  }

  /** Das Fenster zum Angebot, ohne darauf zu warten. Solange eines offen ist, öffnet sich keines daneben; ein verfallenes Angebot schließt sein Fenster, ein neueres kommt danach. Das ältere Fenster schreibt nichts mehr. Der Rückruf trägt nur die Nummer, nicht den Indexer. */
  private showHeldOffer(): void {
    const offer = this.heldOffer;
    if (!offer || offer.shown || this.heldWindowOpen) return;
    offer.shown = true;
    this.heldWindowOpen = true;
    void this.askHeldOffer(offer.id, offer.atRisk);
  }

  private async askHeldOffer(id: number, atRisk: readonly string[] | null): Promise<void> {
    const lines = atRisk === null
      ? [t("confirm.heldRebuild.unreadable")]
      : [t("confirm.heldRebuild.message", atRisk.length), ...atRisk.slice(0, 5), ...(atRisk.length > 5 ? [t("confirm.heldRebuild.more", atRisk.length - 5)] : [])];
    let ok = false;
    const abort = new AbortController();
    this.heldWindowAbort = abort;
    try {
      ok = await confirmAction(this.app, { title: t("confirm.heldRebuild.title"), message: lines, confirmLabel: t("confirm.heldRebuild.confirm"), cancelLabel: t("confirm.heldRebuild.cancel"), warning: true, signal: abort.signal });
    } finally {
      this.heldWindowOpen = false;
      this.heldWindowAbort = null;
    }
    await this.answerHeldOffer(id, ok);
    this.showHeldOffer();
  }

  private async answerHeldOffer(id: number, ok: boolean): Promise<void> {
    const offer = this.heldOffer;
    if (offer?.id !== id) { if (ok) new Notice(t("main.heldExpired"), 10000); return; }
    if (!ok) { this.expireHeldOffer(); return; }
    await this.runIndexOp(() => this.writeHeldRebuild(offer));
  }

  /** Was außer der Unvollständigkeit gegen das Schreiben aus dem Fenster spricht (`acceptIncomplete` höbe im Kit auch die Sperre über einem unlesbaren Container auf): die Datei ist nicht mehr die, über die gefragt wurde, oder ihre Lesbarkeit passt nicht zur Frage. `null`: nichts. */
  private async heldWriteRefusal(offer: HeldOffer): Promise<string | null> {
    if (offer.mark === null || await this.containerMark(offer.dir) !== offer.mark) return t("main.heldIndexChanged");
    const unreadable = (await offer.li.checkModelAgainstDisk("heal")).kind === "unreadable";
    if (unreadable === (offer.atRisk === null)) return null;
    return t(unreadable ? "main.heldIndexUnreadable" : "main.heldIndexChanged");
  }

  /** Das Ja zum Angebot, unter `runIndexOp`. `this.liveIndexer` wird an Ort und Stelle neu gesät: wartende Ereignisse halten genau diese Instanz. */
  private async writeHeldRebuild(offer: HeldOffer): Promise<void> {
    const refusal = await this.heldWriteRefusal(offer);
    if (this.heldOffer !== offer) { new Notice(t("main.heldExpired"), 10000); return; }   // während der Prüfung verfallen
    this.expireHeldOffer();
    if (refusal !== null) { new Notice(refusal, 10000); return; }
    // Das Ja ersetzt den Stand auf der Platte. Die letzte Sicherung stammt vom Laden oder vom letzten Lauf, nicht von den Änderungen seither: erst sichern, sonst nicht schreiben.
    // Direkt `writeSnapshot`: `snapshotIndex` überspringt einen als ungesund markierten Index (so steht er nach einem geblockten Drain) und ist hier nicht wiedereintrittsfähig.
    // Bei unlesbarer Datei (`atRisk === null`) gibt es nichts zu sichern.
    if (offer.atRisk !== null) {
      const saved = await this.writeSnapshot();
      if (saved === null) { new Notice(t("main.heldNoBackup"), 10000); return; }
      this.replacedBackup = saved;   // die Rotation nach dem Schreiben darf sie nicht entfernen
    }
    try {
      await offer.li.persist("reindex", undefined, { acceptIncomplete: true });
    } catch (e) {
      console.warn("vault-rag: gehaltener Neuaufbau nicht geschrieben", e);
      new Notice(this.persistBlockedMessage(e, t("main.indexingFailed")), 10000);
      return;
    }
    const index = offer.li.buildIndex();
    this.index = index;
    this.rowStamps = offer.li.stampsSnapshot();
    this.liveIndexer.init(index, this.rowStamps);
    this.indexHealthy = true;
    this.drainBlock = null;
    this.drainRetry.clear();
    this.adoptRunStamps(offer.li, index, { complete: offer.kept === 0, verworfen: false });
    await this.queueFailedNotes([...offer.failed, ...offer.renamed]);
    this.syncProgress();
    this.refresh();
    new Notice(t("main.heldWritten", index.count), 10000);
    void this.snapshotIndex();   // fire-and-forget: läuft selbst über runIndexOp
  }

  /** Gescheiterte Notizen für den Nachzug vormerken. Der Lauf kann einen Pfad nennen, den er nicht als Auftrag hatte (neuer Name einer während eines Modellwechsels umbenannten
   *  Notiz); vorgemerkt wird, was es als Datei gibt. */
  private async queueFailedNotes(failed: readonly string[]): Promise<void> {
    const retry = failed.filter((p) => !p.startsWith(".") && this.app.vault.getFileByPath(p) !== null);
    if (retry.length > 0) await this.pendingQueue.addMany(retry);
  }

  /** Nach einem gehaltenen Voll-Reindex bleibt der Suchindex, wie er ist, und der Indexer wird wieder aus ihm gesät, mit dessen Stempeln. Ohne Suchindex
   *  (nie geladen) bleibt die Sperre des Kits; war der Indexer vor dem Lauf nicht bereit, ist er es wieder nicht. */
  private reseedFromSearchIndex(wasReady: boolean): void {
    if (this.index) this.liveIndexer.init(this.index, this.rowStamps);
    if (!wasReady) this.liveIndexer.markUnready();   // `reindexAll` und `init` machen ihn bereit
  }

  /** Entfernt Zeilen, deren Notiz nicht mehr im Vault liegt (verschoben, umbenannt oder gelöscht, ohne dass ein Ereignis ankam). Nur am Desktop und nur für Zeilen, deren Datei hier seit
   *  `DEAD_ROW_GRACE_MS` durchgehend fehlt (`dead_rows.ts`: ein Sync-Rückstand darf eine lebende Zeile nicht töten). Verweigert, wenn es die Hälfte des Index oder mehr wäre
   *  (`isSuspiciousShrink`: ein halb synchronisierter Vault). Schreibt mit dem Grund `heal`: der Modell-Guard gilt, der Schrumpf-Guard der Live-Änderungen (±1) nicht. */
  async sweepDeadRows(): Promise<{ removed: number; waiting: number; refused: boolean }> {
    const nichts = { removed: 0, waiting: 0, refused: false };
    if (Platform.isMobile) return nichts;   // der Desktop räumt ab; ein Handy schriebe einen Stand zurück, der hinter dem des Desktops liegen kann
    if (await this.reloadWatch.foreignWaiting()) return nichts;   // erst zusammenführen: Ob es zu viele tote Zeilen sind, zeigt nur der vereinte Stand
    const index = this.index;
    if (!index || !this.liveIndexer.isReady() || !this.indexHealthy) return nichts;
    if (this.isSwitchingIndexDir || this.indexOpsRunning > 0 || this.embeddingProgress.isEmbedding) return nichts;
    if (this.vaultMarkdownPaths().length === 0) return nichts;   // Vault noch nicht geladen: „alles fehlt“ ist dann keine Beobachtung
    const fileExists = (p: string) => this.app.vault.getFileByPath(p) !== null;
    const gone = index.paths.filter((p) => !fileExists(p));
    const obs = this.deadRows.observe(gone, fileExists);
    if (obs.due.length === 0) return { removed: 0, waiting: obs.waiting, refused: false };
    if (isSuspiciousShrink(index.count, index.count - obs.due.length)) {
      new Notice(t("main.deadRowsRefused", obs.due.length, index.count), 10000);
      return { removed: 0, waiting: obs.waiting, refused: true };
    }
    await this.snapshotIndex();   // den Stand vor dem Entfernen sichern (läuft über runIndexOp, darum davor und nicht darin)
    let removed = 0;
    await this.runIndexOp(async () => {
      const li = this.liveIndexer;   // im Vorgang, siehe handleDelete
      try {
        const gate = await li.checkModelAgainstDisk("heal");
        if (!gate.allowed) return;
        // Zwischen Beobachtung und Schreiben kann eine Datei zurückgekehrt sein (Sync, Umbenennen zurück): nur wer noch fehlt.
        const still = obs.due.filter((p) => this.app.vault.getFileByPath(p) === null && (this.index?.rowFor(p) ?? -1) >= 0);
        if (still.length === 0) return;
        if (await this.reloadWatch.foreignWaiting()) return;   // `heal` fragt nicht nach der Größe der Datei: unmittelbar davor noch einmal
        for (const p of still) { li.remove(p); this.stampGap.stamped(p); this.emptyNotePaths.delete(p); }
        // buildIndex ERST nach erfolgreichem persist (wie handleDelete): ein geblockter Persist darf `this.index` nicht umschreiben.
        await li.persist("heal");
        this.index = this.takeRows(li);
        removed = still.length;
        this.deadRows.swept(still);
      } catch (e) {
        if (e instanceof PersistBlockedError) { this.indexHealthy = false; new Notice(this.persistBlockedMessage(e, t("main.persistBlockedGeneric")), 8000); }
        else console.warn("vault-rag: sweepDeadRows failed", e);
      }
    });
    if (removed > 0) {
      new Notice(t("main.deadRowsRemoved", removed), 8000);
      this.syncProgress();
      this.refresh();
      void this.snapshotIndex();
    }
    return { removed, waiting: obs.waiting + obs.due.length - removed, refused: false };
  }

  /** Delta-Reindex: nur im Vault vorhandene, aber nicht indizierte Notizen nachziehen. */
  /** Zieht die fehlenden Notizen nach. Während eines Voll-Reindex oder eines anderen Nachzugs meldet er das und tut nichts. */
  async healVault(): Promise<void> {
    if (this.settings?.excludeUnconfirmed === true) {
      if (!(await this.confirmExclusions())) return;
      if (!this.indexHealthy) { await this.attemptAutoHeal(); return; }   // zieht auch nach, was fehlt
    }
    if (this.reindexSlot.running()) { new Notice(t("main.healBlockedByReindex")); return; }
    const run = this.healSlot.begin();
    if (!run) { new Notice(t("main.healAlreadyRunning")); return; }
    this.healRun = run;
    try { await this.runHeal(run); } finally { this.healRun = null; run.finish(); }
    void this.maybeDrainPending();
  }

  private async runHeal(run: Run): Promise<void> {
    await this.maybeReload();   // was ein anderes Gerät schon geschickt hat, fehlt nicht
    await this.sweepDeadRows();   // braucht keinen Embedder; wer hier fällig ist, wird mit dem Delta-Reindex abgeräumt
    if (this.pause.isPaused()) new Notice(t("main.embedderPaused"));
    if (!(await this.embedderReady())) {
      new Notice(t("main.embeddingUnreachableHealAborted"));
      return;
    }
    // liveIndexer einmal snapshotten (Repo-Konvention, vgl. handleDelete/drainPending/attemptAutoHeal):
    // ein paralleles fire-and-forget resolveAndReconnectEmbedder() (z.B. aus dem Einstellungs-Tab)
    // darf this.liveIndexer über die awaits hinweg nicht neu zuweisen — sonst prüfte das Gate
    // Instanz A und Instanz B embeddete/persistierte, also genau die Garantie, die das Gate gibt.
    const li = this.liveIndexer;
    if (!li.isReady()) {
      // isReady() false heißt: kein geladener Index ODER Schreibschutz nach Load-/Heal-Fehler —
      // „kein Index geladen" allein wäre in der zweiten Lage sachlich falsch.
      new Notice(t("main.noSafeBaseIndex"));
      return;
    }
    // Modell-Verträglichkeit VOR dem Embedden klären (Disk-Wahrheit, dieselbe Regel wie in
    // persist()). Ein erst am Ende blockierter Heal ließe die fremden Vektoren in der Vektor-Map
    // des Indexers zurück — nichts macht sie rückgängig, und der nächste regulär erlaubte Persist
    // schriebe sie mit. Nicht embedden ist billiger als zurückrollen.
    const gate = await li.checkModelAgainstDisk("heal");
    if (!gate.allowed) {
      new Notice(this.blockedMessage(gate.kind, t("main.healAbortedIndexUnreadable")), 10000);
      return;
    }
    const vaultPaths = this.vaultMarkdownPaths();
    const indexPaths = [...(this.index ? this.index.paths : [])];
    const { missing } = diffIndexVsVault(indexPaths, vaultPaths);
    // Geänderte holt der Drain nach, sobald dieser Lauf fertig ist: Das Fenster zählt sie mit, und wer dort „Später“ wählt, kommt nur über diesen Befehl wieder dran.
    const { changed } = this.unqueuedNotes();
    await this.pendingQueue.addMany(changed);
    this.syncProgress();
    if (changed.length > 0) new Notice(t("main.changedQueued", changed.length), 8000);
    if (missing.length === 0) { if (changed.length === 0) new Notice(t("main.indexAlreadyComplete")); return; }
    // Bekannte leere Pfade nicht erneut embedden — Fortschritt/Meldung zählen sonst 179
    // statt der 1 echten Lücke (inkonsistent zur Index-Zustand-Zeile).
    const { embeddable, knownEmpty } = splitHealTargets(missing, this.emptyNotePaths);
    if (embeddable.length === 0) { new Notice(healResultMessage(0, knownEmpty.length, 0)); return; }
    // Bis hier kennt der Indexer keinen Abbruch; ab `healMissing` (unten, ohne `await` dazwischen) trägt er ihn selbst.
    if (run.signal.aborted) { new Notice(t("main.healCancelledBeforeStart")); return; }
    const notice = new Notice(t("main.healingProgress", 0, embeddable.length), 0);
    const releaseStatus = this.statusBar?.reveal();
    this.embeddingProgress.isEmbedding = true;
    this.embeddingProgress.reindex = { done: 0, total: embeddable.length };
    this.updateStatusBar();
    try {
      const gelesen = new Map<string, [number, number] | undefined>();
      const report = { added: 0, skippedEmpty: [] as string[], failed: [] as string[], cancelled: false }, tot = embeddable.length;
      // In Abschnitten, damit bei einem Absturz höchstens einer verloren geht. Der Zwischenstand schreibt als `live`: Er überschreibt keinen ungelesenen Index eines anderen Geräts, und scheitert er,
      // entscheidet das Schreiben am Ende.
      await this.underEmbedOp("heal", () => this.whileRunning(li, async () => {
        for (let from = 0; from < tot && !report.cancelled; from += DRAIN_CHECKPOINT) {
          if (run.signal.aborted) { report.cancelled = true; break; }
          const part = await li.healMissing(
            embeddable.slice(from, from + DRAIN_CHECKPOINT).filter((p) => (this.index?.rowFor(p) ?? -1) < 0),   // seit Beginn des Laufs von einem anderen Gerät geliefert: schon da
            (p) => { gelesen.set(p, this.stampOf(p)); return readForEmbedding(this.app.vault.adapter, p); },
            (done) => {
              this.embeddingProgress.reindex = { done: from + done, total: tot };
              this.updateStatusBar();
              notice.setMessage(t("main.healingProgress", from + done, tot));
            },
            (p) => gelesen.get(p),
          );
          report.added += part.added; report.skippedEmpty.push(...part.skippedEmpty); report.failed.push(...part.failed); report.cancelled = part.cancelled;
          if (part.added === 0 || part.cancelled || from + DRAIN_CHECKPOINT >= tot) continue;
          await this.runIndexOp(async () => {
            try { await persistLive(li, this.reloadWatch); this.index = this.takeRows(li); } catch (e) { console.warn("vault-rag: Zwischenstand nicht geschrieben", e); }
          });
        }
      }));
      // Leer-Set aktualisieren: bekannte Leere bleiben, frisch entdeckte kommen dazu.
      this.emptyNotePaths = new Set([...knownEmpty, ...report.skippedEmpty]);
      // buildIndex ERST nach erfolgreichem persist (wie handleModify/drainPending): ändert sich die
      // Platte zwischen Gate und Schreiben, bleibt `this.index` sauber statt fremd gestempelt.
      await this.runIndexOp(async () => { await li.persist("heal"); this.index = this.takeRows(li); });
      this.indexHealthy = true;
      this.refresh();
      void this.snapshotIndex();
      notice.setMessage(report.cancelled
        ? t("main.healCancelled", report.added, embeddable.length)
        : healResultMessage(report.added, knownEmpty.length + report.skippedEmpty.length, report.failed.length));
      await this.queueFailedNotes(report.failed);   // der Server fiel unterwegs aus: Der Drain versucht es wieder
    } catch (e) {
      console.warn("vault-rag: healVault failed", e);
      notice.setMessage(this.persistBlockedMessage(e, t("main.healingFailed")));
    } finally {
      this.embeddingProgress.reindex = null;
      this.embeddingProgress.isEmbedding = false;
      this.syncProgress();
      releaseStatus?.();
      window.setTimeout(() => notice.hide(), 4000);
    }
  }

  currentHits(): Hit[] {
    const f = this.app.workspace.getActiveFile();
    if (!f) return [];
    const r = this.facade.related(f.path);
    return r.kind === "hits" ? r.hits : [];
  }

  refresh() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const v = leaf.view;
      if (v instanceof VaultRetrievalView) v.refreshContext();
    }
  }

  /** Eigene Umformatier-Funktionen geändert: die Leiste im offenen Hub neu aufbauen. */
  refreshReformatTransforms(): void { this.reformatPanel?.rebuild(); }

  /** Die Einstellung „Standardmodus“ hat sich geändert: Das offene Panel nimmt sie, ohne die Vorlagenwahl zu verwerfen. */
  refreshSmartApplyMode(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      if (leaf.view instanceof VaultRetrievalView) leaf.view.refreshSmartApplyMode();
    }
  }

  /** Offene Smart-Apply-Cockpits sofort neu ranken (z.B. nach Vorlagenpfad-Änderung). */
  refreshSmartApplyRanking(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const v = leaf.view;
      if (v instanceof VaultRetrievalView) v.refreshRanking();
    }
  }

  /** Die Befehle am Obsidian-CLI (`vault-retrieval:status`, `:related`, `:search`, `:pause`, `:resume`; Beschreibungen in `cli_actions.ts`). Auf einer App ohne die API
   *  meldet die Kit-Hilfe nichts an. */
  private registerCli(): CliRegistration {
    const cli = cliBinding({
      api: this.api,
      pause: this.pause,
      activeNotePath: () => { const f = this.app.workspace.getActiveFile(); return f && f.extension === "md" ? f.path : null; },
      minSimilarity: () => this.settings.minSim,
      queuedNotes: () => this.pendingQueue.size,
      indexDelta: () => this.indexDelta(),
      mcpRunning: () => this.mcpServerRunning(),
      embeddingModel: () => this.embeddingModelInUse,
      indexFolder: () => this.settings.indexDir,
      reindex: {
        plan: () => this.reindexPlan(),
        start: () => this.startReindex(),
        cancel: () => this.cancelRunningReindex(),
        state: () => this.reindexState(),
      },
    });
    return registerCliActions(this.plugin, cli.actions, { state: cli.state });
  }

  embeddingPaused(): boolean { return this.pause.isPaused(); }

  /** Pause setzen oder beenden. Ein gesperrter Speicher meldet sich als Notice (Folge wäre nur Last, kein Datenverlust). */
  setEmbeddingPaused(paused: boolean): void {
    if (!paused && this.pause.isHeld()) {
      void this.confirmExclusions().then((ok) => {
        if (ok && this.pause.isPaused()) this.setEmbeddingPaused(false);
        if (ok && !this.indexHealthy) void this.attemptAutoHeal();   // eine alte Sicherung wartete auf diese Bestätigung
        this.settingTab?.update();
      });
      return;
    }
    try { this.pause.setPaused(paused); }
    catch (e) { if (e instanceof EmbeddingPauseStorageError) new Notice(t("pause.storageUnavailable")); else throw e; }
  }

  /** Die ausgeschlossenen Pfade sind verloren (`excludeUnconfirmed`): zeigt die jetzt ausgeschlossenen Pfade und lässt sie bestätigen. Erst ein Ja gibt das Einbetten frei. Sofort `true`, wenn nichts offen ist. */
  private async confirmExclusions(): Promise<boolean> {
    if (!this.pause.isHeld()) return true;
    this.exclusionsAsked ??= this.askExclusions().finally(() => { this.exclusionsAsked = null; });
    if (!(await this.exclusionsAsked) || this.unloaded) return false;
    this.settings.excludeUnconfirmed = false;
    await this.saveSettings();
    this.pause.refresh();
    return true;
  }

  /** Fragt, bis das Ja zu den Pfaden gehört, die dann gelten: Kommen während der Frage Einstellungen von einem anderen Gerät an, zeigt ein neues Fenster deren Pfade. */
  private async askExclusions(): Promise<boolean> {
    const list = (): string => this.settings.exclude.filter((p) => p.trim() !== "").join(", ");
    for (;;) {
      const shown = list();
      const yes = await confirmAction(this.app, {
        title: t("confirm.exclusions.title"),
        message: [shown !== "" ? t("confirm.exclusions.list", shown) : t("confirm.exclusions.none"), t("confirm.exclusions.why")],
        confirmLabel: t("confirm.exclusions.confirm"),
        cancelLabel: t("confirm.exclusions.cancel"),
        warning: false,
      });
      if (!yes || this.unloaded || !this.pause.isHeld() || list() === shown) return yes;
    }
  }

  /** Die Pause hat sich geändert (hier oder in einem anderen Vault-Fenster): Statusleiste, Panels, Nachziehen beim Fortsetzen. */
  private onPauseChange(paused: boolean): void {
    if (paused && !this.releasePauseStatusBar) this.releasePauseStatusBar = this.statusBar?.reveal() ?? null;
    else if (!paused && this.releasePauseStatusBar) { this.releasePauseStatusBar(); this.releasePauseStatusBar = null; }
    this.updateStatusBar();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const v = leaf.view;
      if (v instanceof VaultRetrievalView) v.emitEmbeddingPause(paused);
    }
    // Fortsetzen: aufgelaufene Änderungen sofort nachziehen, nicht erst nach bis zu 60 s.
    if (!paused) { void this.maybeDrainPending(); void this.offerCompletion(); }
  }

  private updateStatusBar(): void {
    const bar = this.statusBar;
    if (!bar) return;
    if (!this.indexHealthy) { bar.set(t("status.indexCorrupt")); return; }
    const p = this.embeddingProgress;
    if (this.pause.isPaused()) {
      bar.set(p.pendingNotes > 0 ? t("status.pausedPending", p.pendingNotes) : t("status.paused"));
    } else if (p.reindex) {
      bar.set(t("status.reindexing", p.reindex.done.toLocaleString(), p.reindex.total.toLocaleString()));
    } else if (p.isEmbedding) {
      bar.set(t("status.embedding"));
    } else if (p.pendingNotes > 0) {
      bar.set(t("status.countPending", p.embeddedNotes.toLocaleString(), p.pendingNotes));
    } else {
      bar.set(t("status.count", p.embeddedNotes.toLocaleString()));
    }
  }

  /** Während der Pause ist die Statusleiste ein Knopf (Zustands-Knopf-Regel §8: Text + `aria-pressed`, nie nur Farbe). */
  private statusPauseAttrs(el: HTMLElement, paused: boolean): void {
    if (paused) {
      el.setAttribute("role", "button"); el.setAttribute("aria-pressed", "true"); el.setAttribute("tabindex", "0");
      el.setAttribute("aria-label", t("status.pausedTooltip"));
    } else {
      el.removeAttribute("role"); el.removeAttribute("aria-pressed"); el.removeAttribute("tabindex"); el.removeAttribute("aria-label");
    }
  }

  /** Der Vorlagen-Ordner, der für Smart Apply gilt (Übersteuerung, sonst Obsidians Ordner, sonst „Templates/“); wird bei jedem Aufruf frisch gelesen, damit eine Änderung in Obsidian ohne Neustart wirkt. */
  async templateFolder(): Promise<string> {
    return effectiveTemplateDir(this.settings.templateDir, await readTemplatesFolder(this.app));
  }

  /** Der Schalter in den Einstellungen; Reindex und Pause blenden die Leiste unabhängig davon vorübergehend ein. */
  setStatusBarVisible(show: boolean): void {
    this.statusBar?.setVisible(show);
  }

  private syncProgress(): void {
    this.embeddingProgress.embeddedNotes = this.liveIndexer.noteCount;
    this.embeddingProgress.pendingNotes = this.pendingQueue.size;
    this.updateStatusBar();
  }

  private async runSearch(query: string): Promise<SearchResult> {
    return this.facadeFor("search-panel").search(query);
  }

  // SEAM-VERTRAG (5): templatePath="" → auto-detect; non-empty → direkt verwenden (Picker entfällt).
  private async proposeSmartApply(
    notePath: string,
    templatePath: string,
    mode: ApplyMode,
    onToken: (t: string) => void,
    onReasoning: (t: string) => void,
    onContentReset?: () => void,
  ): Promise<ApplyProposal> {
    const core = this.smartApply;
    if (!core) throw new Error(t("main.smartApplyDisabled"));
    if (templatePath !== "") {
      // Explizite Vorlage aus dem Cockpit-Dropdown — direkt verwenden, kein detect().
      return core.propose(notePath, templatePath, mode, onToken, onReasoning, undefined, undefined, onContentReset);
    }
    // Auto-detect: detect() ONCE — avoid double embed+search sweep.
    const detection = await core.detect(notePath);
    let tpl = detection.templatePath;
    if (!tpl) {
      const folder = await this.templateFolder();
      const list = templateFilesUnder(this.app.vault.getMarkdownFiles().map(f => f.path), folder);
      if (list.length === 1) {
        tpl = list[0]!;
      } else if (list.length === 0) {
        new Notice(t("main.noTemplateFound", folder));
        throw new Error("keine-vorlage");
      } else {
        throw new Error("vorlage-waehlen");
      }
    }
    // SEAM-VERTRAG (7): Live-Stream-Callbacks der View durchreichen (genau ein Stream in propose).
    return core.propose(notePath, tpl, mode, onToken, onReasoning, undefined, detection, onContentReset);
  }

  /** Liest+parst die Vorlage und liefert ihren defaultMode; Fallback auf den Settings-Default, wenn sie keinen (gültigen)
   *  Modus angibt oder nicht gelesen/geparst werden kann (z.B. noch keine Auswahl getroffen). */
  private async templateDefaultMode(templatePath: string): Promise<ApplyMode> {
    try {
      const text = await this.app.vault.adapter.read(templatePath);
      return parseTemplate(text).defaultMode ?? this.settings.smartApplyDefaultMode;
    } catch {
      return this.settings.smartApplyDefaultMode;
    }
  }

  /** Das Token für den Server; fehlt noch eines, wird es erzeugt und gespeichert. `""`: Auf diesem Gerät lag schon eines, der Schlüsselbund gibt es gerade nicht her (gesperrt meldet Obsidian wie fehlend), ein neues
   *  überschriebe es und spräche die eingerichteten Clients aus. Entsperren und neu starten holt das alte, „Neu generieren“ setzt bewusst ein neues. */
  ensureMcpToken(): string {
    if (this.settings.mcpToken) return this.settings.mcpToken;
    let kept = "";
    try { kept = this.mcpSecretStore()?.get(this.mcpSecretId()) ?? ""; } catch (e) { console.warn("vault-retrieval: MCP-Token im Schluesselbund:", errorMessage(e)); }
    if (kept !== "") { this.settings.mcpToken = kept; return kept; }
    if (this.deviceSecrets.held({ account: "mcp-token", target: "mcp-token" })) return "";
    this.storeMcpToken(generateToken());
    void this.saveSettings();
    return this.settings.mcpToken;
  }

  private mcpSecretId(): string { return secretIdWithin(this.manifest.id, "mcp-token", this.settings.vaultSalt); }
  private hasSecret(id: string): boolean {
    try { return id !== "" && (this.mcpSecretStore()?.get(id) ?? "") !== ""; } catch { return true; }
  }
  private mcpSecretStore() { return secretStorageAvailable(this.app) ? this.deviceSecrets.store : null; }
  /** Legt ein Token in den Schlüsselbund und merkt, was die Datei tragen darf (nie das Token, solange er es hält). */
  private storeMcpToken(token: string): void {
    // Ein neues Token gehört der festen Kennung, die alte wird nicht mehr zurückgeholt.
    this.settings.mcpTokenSecretId = this.mcpSecretId();
    this.settings.mcpTokenPreviousSecretId = "";
    const r = persistSecretValue(token, this.mcpSecretStore(), this.mcpSecretId());
    if (r.error) console.warn("vault-retrieval: MCP-Token im Schluesselbund:", r.error);
    this.settings.mcpToken = r.value;
    this.mcpTokenInFile = r.persisted;
  }

  mcpServerRunning(): boolean { return this.mcpServer !== null; }
  mcpServerAddress(): string | null { return this.mcpServer?.url ?? null; }

  mcpStartError(): StartErrorReason | null { return this.mcpLastStartError; }

  /** Neuen Token erzeugen, persistieren und dem laufenden Server geben (gilt ab der nächsten Anfrage, kein Neustart). Alte Clients werden ungültig; der Rückgabewert sagt, ob welche verbunden waren. */
  async rotateMcpToken(): Promise<McpTokenRotation> {
    const next = generateToken();
    this.storeMcpToken(next);
    await this.saveSettings();
    if (this.mcpServer) return this.mcpServer.rotateToken(next);
    // Stand der Server nicht, weil das alte Token nicht lesbar war, startet er jetzt mit dem neuen.
    if (this.settings.mcpEnabled && this.mcpLastStartError?.kind === "token-unreadable") await this.restartMcpServer();
    return { rotated: true, clientsAffected: false, lastClientAt: null };
  }

  /** Ruft den eigenen Loopback-Server wie ein externer Client (initialize) und klassifiziert. */
  async mcpSelfCheck(): Promise<SelfCheckResult> {
    const url = this.mcpServerAddress();
    if (!url) return "unreachable";
    const body = JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "vault-retrieval-selfcheck", version: this.manifest.version } },   // i18n-exempt: JSON-RPC-Client-Kennung (Protokoll, kein UI-Text)
    });
    const r = await requestWithTimeout({
      url, method: "POST",
      headers: {
        "Authorization": `Bearer ${this.settings.mcpToken}`,
        [MCP_SELF_HEADER]: "1",   // der Selbsttest ist kein verbundener Client (Hinweis beim Token-Wechsel)
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
      },
      body,
    }, { timeoutMs: 5000 });
    if (!r.ok && r.kind !== "http") {
      console.warn("vault-rag: MCP-Selbsttest fehlgeschlagen", r.message);
      return classifySelfCheck({ networkError: true, status: 0, bodyText: "" });
    }
    return classifySelfCheck({ networkError: false, status: r.status, bodyText: r.text });
  }

  /** Startet den Server, wenn aktiviert und Desktop. Idempotent (stoppt vorher).
   *  Läuft serialisiert über runMcpOp (Fix 2) — siehe doStartMcpServer. */
  async startMcpServerIfEnabled(): Promise<void> {
    return this.runMcpOp(() => this.doStartMcpServer());
  }

  private async doStartMcpServer(searchPorts = false): Promise<void> {
    await this.stopMcpServer();
    if (Platform.isMobile || !this.settings.mcpEnabled) return;
    const token = this.ensureMcpToken();
    if (token === "") { this.reportMcpStartError({ kind: "token-unreadable" }); return; }
    try {
      const { startVaultMcpHost } = await import("./mcp/host");
      // Lese-Schutz für externe Agents: es passieren nur Pfade, die Obsidian selbst als
      // Vault-Datei kennt. Bewusst über die Vault-API statt über node:fs/realpath — der
      // Store-Scan flaggt jeden direkten fs-Zugriff ("Direct Filesystem Access"), und ein
      // Symlink, den Obsidian als Vault-Datei listet, liest Obsidian ohnehin selbst.
      // Path-Traversal ist damit strenger abgedeckt als zuvor (Spec 2026-07-23).
      const { makeVaultReadGuard } = await import("../core/mcp/vault_read_guard");
      this.guardedRead = makeVaultReadGuard(
        (rel) => this.app.vault.getFileByPath(normalizePath(rel)) !== null,
        (rel) => this.app.vault.adapter.read(rel),
      );
      const tools = new McpTools(this.facadeFor("mcp"), linkStructure(this.app, () => this.settings.exclude));
      const r = await startVaultMcpHost({
        port: this.settings.mcpPort, token, tools, version: this.manifest.version, searchPorts,
        onError: (e) => console.warn("vault-rag: MCP-Anfrage fehlgeschlagen", e),
      });
      if (!r.ok) { this.reportMcpStartError(mapStartError(r)); return; }
      this.mcpServer = r.host;
      this.mcpLastStartError = null;
      if (r.host.moved) {
        // Die Port-Suche lief nur auf Wunsch (Einschalten, Knopf): der gewählte Port wird gespeichert, damit Snippet und nächster Start ihn tragen.
        this.settings.mcpPort = r.host.port;
        await this.saveSettings();
        new Notice(t("main.mcpPortMoved", String(r.host.requestedPort), String(r.host.port)), 10000);
      }
    } catch (e) {
      console.warn("vault-rag: MCP-Server-Start fehlgeschlagen", e);
      this.reportMcpStartError({ kind: "other", raw: errorMessage(e) });
    }
  }

  private reportMcpStartError(reason: StartErrorReason): void {
    this.mcpLastStartError = reason;
    this.mcpServer = null;
    new Notice(t("main.mcpStartFailed", describeStartError(reason)), 8000);
  }

  async stopMcpServer(): Promise<void> {
    if (this.mcpServer) { try { await this.mcpServer.close(); } catch { /* egal */ } this.mcpServer = null; }
  }

  /** Vollständiger Neustart (nach Toggle/Port-Änderung in den Settings). Serialisiert
   *  über denselben mcpOpChain wie startMcpServerIfEnabled — konkurrierende Aufrufe (z.B. schnell
   *  hintereinander getippte Port-Änderungen) können sich dadurch nicht überholen.
   *  `searchPorts`: bei belegtem Port den nächsten freien nehmen und speichern (nur auf Wunsch: Einschalten, Knopf). */
  async restartMcpServer(opts: { searchPorts?: boolean } = {}): Promise<void> {
    return this.runMcpOp(() => this.doStartMcpServer(opts.searchPorts === true));
  }

  async saveSettings() {
    const functions = this.settings.functions;
    await this.saveData(this.stored());
    this.afterSave(functions);
  }

  /** Was in `data.json` steht. */
  private stored(): Record<string, unknown> {
    const functions = this.settings.functions;
    return { ...this.settings, functions: functions ?? {}, ...smartApplyMirror(functions), mcpToken: this.mcpTokenInFile };
  }

  /** `functions`: der Stand, der eben gespeichert wurde. */
  private afterSave(functions = this.settings.functions): void {
    // Was jetzt auf der Platte steht, ist das Ziel eines Zurücksetzens (auch während eine frühere Wahl noch auflöst).
    for (const [id, state] of Object.entries(this.choiceWrites ?? {})) state.saved = functionChoice(functions, id);
    // Modell, Denkstufe und Endpunkt stehen in den Einstellungen: die Modellzeilen der offenen Hubs folgen jeder Änderung.
    this.refreshModelBars();
  }

  /** Die Modellzeilen (Chat, Smart Apply) in allen offenen Hubs neu zeichnen; `models: true` lädt auch die Listen neu (Endpunkt gewechselt). */
  refreshModelBars(opts: { models?: boolean } = {}): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_HUB)) {
      const v = leaf.view;
      if (v instanceof VaultRetrievalView) v.refreshModelBars(opts);
    }
  }
}
