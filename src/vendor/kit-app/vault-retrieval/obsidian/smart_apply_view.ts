// vendored from obsidian-kit@0.178.0, src/apps/vault-retrieval/obsidian/smart_apply_view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { setIcon, Notice, type App } from "obsidian";
import { formatElapsed } from "../../../kit/elapsed";
import { getLang, t } from "../../../kit/i18n";
import type { FmValue, FmChange, FmRow, Confidence } from "../core/frontmatter";
import type { ApplyProposal, ApplyResult, ApplySelection } from "./smart_apply";
import { assembleProposedText, defaultSelection } from "./smart_apply";
import type { TemplateRank } from "../core/template_ranker";
import type { ThinkingControlOptions } from "../../../kit-obsidian/thinking-control";
import { buildModelBar, type ModelBar, type ModelBarConnection } from "../../../kit-obsidian/model-bar";
import type { TabId } from "../core/hub_panel";
import type { ModelBarPanel } from "./hub_view";
import type { ApplyMode } from "../core/note_restructurer";
import { requestText } from "../core/request_text";
import { buildReasoningBlock, buildStreamArea, type StreamArea } from "../../../kit-obsidian/stream-area";
import { errorMessage } from "../../../kit/error-message";
import { debounced } from "../../../kit/debounce";
import { noteName } from "../../../kit/rel-path";
import { clipWithin } from "../../../kit/text-clip";
import { oneLine } from "../../../kit/visible-line";
import { makeActivatable } from "../../../kit-obsidian/activatable";

// Re-export for consumers (e.g. tests) that import from this module
export type { ApplyProposal, ApplyResult, SectionDiff } from "./smart_apply";

// ── Deps ────────────────────────────────────────────────────────────────────

export interface SmartApplyViewDeps {
  build: (notePath: string, templatePath: string, mode: ApplyMode, onToken: (t: string) => void, onReasoning: (t: string) => void, onContentReset?: () => void) => Promise<ApplyProposal>;
  accept: (p: ApplyProposal, selection: ApplySelection, auditTrail: boolean) => Promise<ApplyResult>;
  reroll: (p: ApplyProposal, templatePath: string, mode: ApplyMode, onToken: (t: string) => void, onReasoning: (t: string) => void, onContentReset?: () => void) => Promise<ApplyProposal>;
  openPath: (p: string) => void;
  abort: () => void;
  activeNotePath: () => string | null;
  app: App;
  /** Modell und Endpunkt dieser Aufgabe für die Modellzeile (Kit `buildModelBar`): ein Adapter, weil Smart Apply sein Modell in einem eigenen Feld hält
   *  (`smartApplyEndpoint`, `smartApplyModel`) und sonst dem Chat folgt. */
  llm: ModelBarConnection;
  rankTemplates: (notePath: string) => Promise<TemplateRank[]>;
  /** Denk-Steuerung (Kit `thinking-control`) in der Modellzeile, Modus `structured`. */
  thinking: Omit<ThinkingControlOptions, "containerEl">;
  ping: () => Promise<boolean>;
  /** Grund, warum der gewählte Endpunkt nicht gilt (abgeschaltet, gelöscht, ohne Schlüssel); `null`: er ist nur nicht erreichbar. */
  offlineReason?: () => Promise<string | null>;
  /** Liest+parst die Vorlage, liefert ihren defaultMode (ohne eigene Angabe oder bei Lesefehler: Settings-Default). */
  templateDefaultMode: (templatePath: string) => Promise<ApplyMode>;
}

// ── Constants ─────────────────────────────────────────────────────────────────

export const VIEW_TYPE_SMART_APPLY = "vault-rag-smart-apply";

type CockpitState = "idle" | "running" | "diff" | "applied" | "stale" | "error";

const CHANGE_ICON: Record<FmChange, string> = {
  unveraendert: "minus",
  geaendert: "pencil",
  neu: "plus",
  entfernt: "trash-2",
};

// Form (Symbol) trägt die Bedeutung, nicht nur Farbe — lesbar auch bei Farbsehschwäche.
const CONF_SYMBOL: Record<Confidence, string> = { hoch: "●", mittel: "◐", niedrig: "○" };
/** Die gespeicherten Namen sind deutsch und bleiben es; angezeigt wird die Sprache der Oberfläche. */
const CONF_LEVEL: Record<Confidence, string> = { hoch: "high", mittel: "medium", niedrig: "low" };

export const MODE_LABELS: { id: ApplyMode; labelKey: string }[] = [
  { id: "deterministisch", labelKey: "smartApply.modeDeterministic" },
  { id: "additiv", labelKey: "smartApply.modeAdditive" },
  { id: "transformativ", labelKey: "smartApply.modeTransformative" },
];

/** EINE Wahrheit für die Block-Zählung — ersetzt die zwei Inline-Ternaries. */
export function blockCountLabel(n: number): string {
  return n === 1 ? t("smartApply.blocks.singular", n) : t("smartApply.blocks.plural", n);
}

// ── SmartApplyPanel (persistent cockpit) ─────────────────────────────────────────

export class SmartApplyPanel implements ModelBarPanel {
  readonly id: TabId = "smart-apply";
  get label(): string { return t("smartApply.label"); }
  readonly icon = "wand-2";
  private container!: HTMLElement;
  private visible = false;
  private dirty = false;

  // State machine
  private state: CockpitState = "idle";
  private proposal: ApplyProposal | null = null;
  private lastUndo: (() => Promise<void>) | null = null;
  private lastRedo: (() => Promise<void>) | null = null;
  // Nach einem Undo (undone=true) bleibt das Panel im applied-Zustand, der Button wird zum Redo.
  private undone = false;
  private errorText = "";
  private templateHint = "";

  // Live stream buffers (die laufende Karte haengt auf diesen — Streaming-Antwortbereich
  // aus dem Kit, s. renderRunning()).
  private streamText = "";
  private reasoningText = "";
  private streamArea: StreamArea | null = null;
  private elapsedEl: HTMLElement | null = null;

  // Header refs
  private bar: ModelBar | null = null;
  private connEl: HTMLElement | null = null;

  // Connection cache — populated by refreshConn, filled synchronously on every render
  private ranking: TemplateRank[] = [];
  private expandedRanks = false;
  private userOverrodeTemplate = false;
  private rankGen = 0;
  /** Nach einem Notizwechsel. Ohne `reset`: Ob die Klicks noch gelten, sagt {@link choicesFor}; ein Klick in der Wartezeit gehört schon zur neuen Notiz. */
  private readonly recompute = debounced((): void => { void this.recomputeRanking(); }, 400, window);
  private connected: boolean | null = null;
  private offlineReason: string | null = null;
  private selectedTemplate = "";
  // Pfad der Notiz, für die zuletzt gerankt wurde — macht onFileOpen pfad-bewusst (s.u.).
  private lastContextPath: string | null = null;
  /** Notiz, für die `selectedTemplate` gerankt wurde. */
  private rankedPath: string | null = null;

  // Timer / guards
  private timer: number | null = null;
  private workStart = 0;
  private accepting = false;

  // Non-deterministic Smart Apply (Task 10): Modus-Wahl, granulare Auswahl, Audit-Trail-Toggle.
  private selectedMode: ApplyMode = "deterministisch";
  /** Der Nutzer hat den Modus für diese Notiz angeklickt. Bis dahin folgt er der gewählten Vorlage ({@link seedMode}). */
  private userPickedMode = false;
  private modeGen = 0;
  /** Das laufende Lesen des Modus; `start()` wartet darauf, sonst liefe eine eben gewählte Vorlage im Modus der vorigen. */
  private modeRead: Promise<void> = Promise.resolve();
  /** Notiz, zu der die Klicks des Nutzers (Vorlage, Modus) gehören. */
  private choicesFor: string | null = null;
  /** Die laufende oder letzte Rangliste. */
  private rankRun: Promise<void> = Promise.resolve();
  private selection: ApplySelection = { inferredKeys: new Set(), additionIds: new Set() };
  private auditTrail = false;

  constructor(private deps: SmartApplyViewDeps) {}

  mount(container: HTMLElement): void {
    this.container = container;
    this.container.addClass("vault-rag-sa-root");
    this.render();
    void this.initAsync().catch(() => {});
  }

  private async initAsync(): Promise<void> {
    await this.refreshConn();
    await this.recomputeRanking();
  }

  /** Tab wird sichtbar — kontextsensitiv: holt einen ausstehenden Recompute nach. */
  onShow(): void {
    this.visible = true;
    this.bar?.update();   // Modell, Stufe oder Stufenwahl koennen in den Einstellungen geaendert worden sein
    if (this.dirty) { this.recompute.schedule(); this.dirty = false; }
  }

  /** Tab wird versteckt. */
  onHide(): void {
    this.visible = false;
  }

  /** Aktive Notiz gewechselt (zentral vom Hub gerufen, ersetzt die früher selbst-registrierten
   *  active-leaf-change/file-open-Events). Nur wenn sichtbar sofort ranken, sonst dirty merken.
   *  main.refresh() ruft notifyFileOpen() bei JEDEM Index-Reload (nicht nur bei echtem Notizwechsel) —
   *  bleibt der Pfad gleich, ist es kein Notizwechsel: kein Recompute, kein Reset der manuellen Wahl. */
  onFileOpen(path: string | null): void {
    if (path === this.lastContextPath) return;
    this.lastContextPath = path;
    if (this.visible) { this.recompute.schedule(); this.dirty = false; } else { this.dirty = true; }
  }

  /** Modell, Endpunkt oder Denkstufe haben sich außerhalb des Panels geändert (Einstellungen, Manager). */
  refreshModelBar(opts: { models?: boolean } = {}): void {
    this.bar?.update();
    if (opts.models === true) void this.bar?.refresh();
  }

  /** Die Modellzeile im Kopf des Panels (Ziel von „Denken umschalten“). */
  modelBar(): ModelBar | null { return this.bar; }

  destroy(): void {
    this.bar?.destroy();
    this.bar = null;
    this.stopTimer();
    this.recompute.cancel();
  }

  // ── Render ────────────────────────────────────────────────────────────────

  private render(): void {
    const c = this.container;
    // Das Kit gibt eine alte Modellzeile nicht frei: vor dem Leeren abmelden, sonst zeichnet sie weiter in einen abgehängten Knoten.
    this.bar?.destroy();
    this.bar = null;
    c.empty();
    // Re-build resets transient element refs (no leaks across re-renders).
    this.streamArea = null;
    this.elapsedEl = null;
    this.renderHeader(c);
    const body = c.createDiv({ cls: "vault-rag-sa-body" });
    switch (this.state) {
      case "idle": this.renderIdle(body); break;
      case "running": this.renderRunning(body); break;
      case "diff": this.renderDiff(body); break;
      case "applied": this.renderApplied(body); break;
      case "stale": this.renderStale(body); break;
      case "error": this.renderError(body); break;
    }
  }

  // ── Header (always visible) ─────────────────────────────────────────────────

  private renderHeader(c: HTMLElement): void {
    const header = c.createDiv({ cls: "vault-rag-sa-header" });

    // Verbindungsstatus zuerst, als eigene ruhige Zeile (gibt dem Modell-Dropdown darunter Platz).
    this.renderConnStatus(header);

    // Modell und Denk-Steuerung in einer Zeile (Kit `buildModelBar`); gesperrt, solange ein Vorschlag berechnet wird.
    this.bar = buildModelBar({
      app: this.deps.app,
      containerEl: header,
      llm: this.deps.llm,
      label: t("smartApply.label"),
      strings: { lang: getLang() },
      thinking: this.deps.thinking,
      disabled: () => this.state === "running",
    });

    const row2 = header.createDiv({ cls: "vault-rag-sa-header-row" });

    const running = this.state === "running";
    // Auch ohne feststehende Vorlage sperren: `start()` reicht `selectedTemplate` an `build()`
    // durch, und ein leerer Pfad laesst den Lauf mit `vorlage-waehlen` still auf idle zurueckfallen
    // (s. catch in runBuild). Fuer den Nutzer sieht das aus wie "rechnet noch" — Smart Apply
    // braucht legitim Minuten. Den Fehlgriff verhindern statt ihn hinterher zu erklaeren.
    const canRun = !running && this.selectedTemplate !== "";
    const runBtn = row2.createEl("button", { cls: "vault-rag-sa-run mod-cta", text: t("smartApply.runLabel") });
    runBtn.toggleClass("is-disabled", !canRun);
    // Die Klasse allein reicht nicht: Obsidians Theme kennt fuer <button> kein `.is-disabled`
    // (gemessen 2026-09-11 auf 1.14.0 — opacity 1, cursor default, derselbe Hintergrund wie
    // aktiv). Sichtbar wird die Sperre erst ueber die eigene Regel in styles.css; fuer
    // Screenreader traegt der Knopf zusaetzlich aria-disabled.
    runBtn.setAttribute("aria-disabled", String(!canRun));
    runBtn.addEventListener("click", () => { if (canRun) void this.start(); });

    const stopBtn = row2.createEl("button", { cls: "vault-rag-sa-stop", text: t("smartApply.stop") });
    stopBtn.toggleClass("is-disabled", !running);
    stopBtn.setAttribute("aria-disabled", String(!running));
    stopBtn.addEventListener("click", () => this.deps.abort());

    this.renderModeControl(header);
    this.renderAuditToggle(header);
    this.renderRankList(header);
  }

  /** Modus-Segmented-Control: Deterministisch|Additiv|Transformativ (transformativ = Slice 2, disabled).
   *  WCAG 1.4.1: aktiver Modus über Text+`is-active`-Klasse, nicht nur Farbe. */
  private renderModeControl(header: HTMLElement): void {
    const wrap = header.createDiv({ cls: "vault-rag-sa-mode" });
    for (const m of MODE_LABELS) {
      const disabled = m.id === "transformativ";
      const seg = wrap.createEl("button", { cls: "vault-rag-sa-mode-btn", text: t(m.labelKey) });
      seg.toggleClass("is-disabled", disabled);
      seg.toggleClass("is-active", this.selectedMode === m.id);
      if (!disabled) {
        seg.addEventListener("click", () => {
          // Nur den Modus setzen + neu rendern — konsistent mit selectTemplate/Audit-Toggle.
          // Der Run läuft ausschließlich über „Auf aktive Notiz anwenden" (runBtn).
          this.claimChoices();
          this.selectedMode = m.id;
          this.userPickedMode = true;
          this.render();
        });
      }
    }
  }

  /** Audit-Trail-Toggle: „Provenienz behalten" — steuert, ob erschlossene/ergänzte Anteile im
   *  finalen Text markiert werden (`%%erschlossen: …%%` / `smartapply_erschlossen`). Ändert nur
   *  die Live-Vorschau (reassemble), löst nie einen neuen Stream aus. */
  private renderAuditToggle(header: HTMLElement): void {
    const wrap = header.createDiv({ cls: "vault-rag-sa-audit" });
    const checkbox = wrap.createEl("input", { cls: "vault-rag-sa-audit-check" });
    checkbox.setAttribute("type", "checkbox");
    checkbox.checked = this.auditTrail;
    checkbox.addEventListener("change", () => {
      this.auditTrail = checkbox.checked;
      this.reassemble();
    });
    wrap.createSpan({ cls: "vault-rag-sa-audit-label", text: t("smartApply.provenance") });
    // Erklaerung in Alltagssprache (UI-STANDARD §10): „Provenienz“ allein sagt nicht, was
    // im Ergebnis passiert. Der Text haengt per aria-describedby am Schalter.
    const desc = header.createDiv({ cls: "vault-rag-sa-audit-desc", text: t("smartApply.provenanceHelp") });
    desc.id = "vault-rag-sa-audit-desc";
    checkbox.setAttribute("aria-describedby", desc.id);
  }

  private renderRankList(header: HTMLElement): void {
    const wrap = header.createDiv({ cls: "vault-rag-sa-ranklist" });
    if (this.ranking.length === 0) {
      wrap.createDiv({ cls: "vault-rag-sa-rank-empty", text: t("smartApply.noTemplate") });
      return;
    }
    if (this.ranking.every(r => r.source === "fallback")) {
      wrap.createDiv({ cls: "vault-rag-sa-rank-note", text: t("smartApply.offlineRanking") });
    }
    const maxScore = Math.max(0, ...this.ranking.map(r => r.score));
    const TOP_N = 5;
    const visible = this.expandedRanks ? this.ranking : this.ranking.slice(0, TOP_N);
    for (const r of visible) {
      const row = wrap.createDiv({ cls: "vault-rag-sa-rank-row" });
      const selected = r.templatePath === this.selectedTemplate;
      row.toggleClass("is-selected", selected);
      makeActivatable(row, () => this.selectTemplate(r.templatePath));
      row.createSpan({ cls: "vault-rag-sa-rank-radio", text: selected ? "◉" : "○" });
      row.createSpan({ cls: "vault-rag-sa-rank-name", text: r.type });
      const pct = r.source === "confirmed" ? 100 : (maxScore > 0 ? Math.round((r.score / maxScore) * 100) : 0);
      const bar = row.createDiv({ cls: "vault-rag-sa-rank-bar" });
      bar.style.setProperty("--vault-rag-sa-rank-pct", `${pct}%`);
      const isConfirmed = r.source === "confirmed";
      const pctLabel = isConfirmed ? t("smartApply.rankFmType") : `${pct}%`;
      row.createSpan({ cls: "vault-rag-sa-rank-pct", text: pctLabel });
    }
    if (this.ranking.length > TOP_N && !this.expandedRanks) {
      const more = wrap.createDiv({ cls: "vault-rag-sa-rank-more", text: t("smartApply.moreRanks", this.ranking.length - TOP_N) });
      makeActivatable(more, () => { this.expandedRanks = true; this.render(); });
    }
  }

  /** Rankt für die aktive Notiz neu. `reset` oder eine andere Notiz als zuvor verwirft die Klicks des Nutzers. */
  private recomputeRanking(reset = false): Promise<void> {
    return (this.rankRun = this.rank(reset));
  }

  private async rank(reset: boolean): Promise<void> {
    const path = this.deps.activeNotePath();
    // Am Pfad erkannt, nicht nur am Aufrufer: Ein Lauf ohne `reset` kann den des Notizwechsels überholen.
    if (reset || (path !== null && path !== this.choicesFor)) {
      this.userOverrodeTemplate = false;
      this.userPickedMode = false;
      this.expandedRanks = false;
    }
    if (path !== null) this.choicesFor = path;
    this.lastContextPath = path;   // seedet/hält onFileOpen's Vergleichsbasis aktuell
    if (path === null) { this.ranking = []; this.render(); return; }
    const gen = ++this.rankGen;
    let ranks: TemplateRank[] = [];
    try { ranks = await this.deps.rankTemplates(path); } catch { ranks = []; }
    if (gen !== this.rankGen) return; // veraltet — neuerer Lauf gewinnt
    this.ranking = ranks;
    this.rankedPath = path;
    if (!this.userOverrodeTemplate) this.selectedTemplate = ranks[0]?.templatePath ?? "";
    await this.seedMode();
    if (gen !== this.rankGen) return;
    this.render();
  }

  /** Der Modus der gewählten Vorlage (ohne eigene Angabe: die Einstellung). Ein Klick des Nutzers gilt, auch wenn er während des Lesens kommt. */
  private seedMode(): Promise<void> {
    const gen = ++this.modeGen;
    const template = this.selectedTemplate;
    if (template === "" || this.userPickedMode) return Promise.resolve();
    return (this.modeRead = (async () => {
      let mode: ApplyMode;
      try { mode = await this.deps.templateDefaultMode(template); } catch { return; }
      if (gen === this.modeGen && !this.userPickedMode) this.selectedMode = mode;
    })());
  }

  /** Ein Klick gilt für die Notiz, die jetzt offen ist. Frühere Klicks zu einer anderen gelten damit nicht mehr. */
  private claimChoices(): void {
    const path = this.deps.activeNotePath();
    if (path === null || path === this.choicesFor) return;
    this.userOverrodeTemplate = false;
    this.userPickedMode = false;
    this.choicesFor = path;
  }

  private selectTemplate(path: string): void {
    this.claimChoices();
    this.selectedTemplate = path;
    this.userOverrodeTemplate = true;
    this.render();
    this.refreshMode();
  }

  /** Den Modus neu bestimmen, ohne die Vorlagenwahl anzutasten (auch von außen: die Einstellung „Standardmodus“ hat sich geändert). */
  refreshMode(): void {
    const before = this.selectedMode;
    void this.seedMode().then(() => { if (this.selectedMode !== before) this.render(); });
  }

  /** Von außen aufrufbar (z.B. nach Vorlagenpfad-Änderung in den Settings): sofort neu ranken. */
  refreshRanking(): void {
    void this.recomputeRanking(true);
  }

  /** Verbindungsstatus als eigene, ruhige Kopfzeile. Die Form (Icon) trägt die Bedeutung,
   *  Farbe ist nur ein sekundärer Hinweis — lesbar auch bei Farbsehschwäche (WCAG 1.4.1). */
  private renderConnStatus(parent: HTMLElement): void {
    this.connEl = parent.createDiv({ cls: "vault-rag-sa-conn" });
    const dot = this.connEl.createSpan({ cls: "vault-rag-conn-dot" });
    const label = this.connEl.createSpan({ cls: "vault-rag-sa-conn-label" });
    if (this.connected === null) {
      dot.toggleClass("is-checking", true);
      setIcon(dot, "loader");
      label.setText(t("smartApply.llmChecking"));
    } else if (this.connected) {
      dot.toggleClass("is-ok", true);
      setIcon(dot, "circle-check");
      label.setText(t("smartApply.llmConnected"));
    } else {
      dot.toggleClass("is-error", true);
      setIcon(dot, "circle-x");
      label.setText(this.offlineReason ?? t("smartApply.llmOffline"));
    }
    this.connEl.setAttribute("aria-label", t("smartApply.recheckAria"));
    this.connEl.setAttribute("title", t("smartApply.recheckTitle"));
    makeActivatable(this.connEl, () => void this.refreshConn(), { label: t("smartApply.recheckAria") });
    const refresh = this.connEl.createSpan({ cls: "vault-rag-sa-conn-refresh clickable-icon" });
    setIcon(refresh, "refresh-cw");
    refresh.setAttribute("aria-label", t("smartApply.recheckTitle"));
    makeActivatable(refresh, (e) => { e?.stopPropagation(); void this.refreshConn(); }, { label: t("smartApply.recheckTitle") });
  }

  private async refreshConn(): Promise<void> {
    this.connected = null;
    this.render();
    const ok = await this.deps.ping();
    this.offlineReason = ok ? null : ((await this.deps.offlineReason?.()) ?? null);
    this.connected = ok;
    this.render();
  }

  // ── Body: idle ──────────────────────────────────────────────────────────────

  private renderIdle(c: HTMLElement): void {
    c.createDiv({
      cls: "vault-rag-sa-idle",
      text: t("smartApply.pickNote"),
    });
    if (this.templateHint) {
      c.createDiv({ cls: "vault-rag-sa-template-hint", text: this.templateHint });
    }
  }

  // ── Body: running ─────────────────────────────────────────────────────────────

  private renderRunning(c: HTMLElement): void {
    const wrap = c.createDiv({ cls: "vault-rag-sa-running" });
    this.elapsedEl = wrap.createDiv({ cls: "vault-rag-sa-elapsed" });
    this.elapsedEl.setText(t("smartApply.working", formatElapsed(0)));

    // Streaming-Antwortbereich aus dem Kit (§8, obsidian-kit@0.35.0). Voll-Rerender-Bauart:
    // renderRunning() baut den Bereich EINMAL je Lauf (state wechselt genau einmal auf
    // "running", s. runBuild), onToken/onReasoning haengen per setTail/appendReasoning an
    // dieselbe Instanz an, statt jeden Chunk neu zu rendern.
    // Verhaltenswechsel zum Eigenbau: der Gedankenblock steht waehrend des Streams offen
    // (vorher auch schon so), der Roh-Stream (Protokoll-JSON des Modells, kein Markdown)
    // ist jetzt IMMER sichtbar statt hinter einem zugeklappten Details-Element — der Kit-
    // Bereich kennt keine zweite, unabhaengig klappbare Flaeche neben dem Gedankenblock.
    this.streamArea = buildStreamArea(wrap, {
      strings: { reasoning: t("smartApply.thinkingSummary"), copyReasoning: t("smartApply.copyReasoning") },
      cls: "vault-rag-sa-running-stream",
      reasoningOpen: true,
    });
    if (this.reasoningText !== "") this.streamArea.setReasoning(this.reasoningText);
    this.streamArea.setTail(this.streamText);
  }

  private onToken(chunk: string): void {
    this.streamText += chunk;
    this.streamArea?.setTail(this.streamText);
    this.streamArea?.followTail();
  }

  /** Der bisher gezeigte Antworttext war Denken (Gemma 4 ohne Öffner): Anzeige leeren, der Rest kommt über `onToken`. */
  private onContentReset(): void {
    this.streamText = "";
    this.streamArea?.setTail("");
  }

  private onReasoning(chunk: string): void {
    this.reasoningText += chunk;
    this.streamArea?.appendReasoning(chunk);
  }

  // ── Body: diff ────────────────────────────────────────────────────────────────

  private renderDiff(c: HTMLElement): void {
    const p = this.proposal;
    if (!p) { this.renderIdle(c); return; }
    const wrap = c.createDiv({ cls: "vault-rag-sa-diff" });

    this.renderGuardScan(wrap, p);
    this.renderFrontmatter(wrap, p);
    this.renderReflow(wrap, p);
    this.renderRawDetails(wrap, p);
    this.renderActions(wrap, p);
    this.renderReasoning(wrap, p.reasoning);
  }

  private truncate(s: string, max: number): string {
    return clipWithin(oneLine(s), max);
  }

  private renderReflow(c: HTMLElement, p: ApplyProposal): void {
    // Kein Routing (z.B. assignment-parse-Fehler) → weder Reflow-Zeilen noch ein
    // irreführendes „nichts verloren". Der Scan-Kopf zeigt den Fehler.
    if (p.sectionDiff.length === 0 && p.unassigned.length === 0) return;
    const sec = c.createDiv({ cls: "vault-rag-sa-reflow" });
    sec.createDiv({ cls: "vault-rag-sa-section-title", text: t("smartApply.bodyReflow") });
    for (const sd of p.sectionDiff) {
      const row = sec.createDiv({ cls: "vault-rag-sa-reflow-row" });
      row.toggleClass("is-empty", sd.blockIds.length === 0);
      const head = row.createDiv({ cls: "vault-rag-sa-reflow-head" });
      head.createSpan({ cls: "vault-rag-sa-reflow-heading", text: sd.heading.replace(/^#+\s*/, "") });
      const n = sd.blockIds.length;
      head.createSpan({
        cls: "vault-rag-sa-reflow-count",
        text: n === 0 ? "—" : blockCountLabel(n),
      });
      if (sd.provenance) {
        row.createDiv({ cls: "vault-rag-sa-reflow-prov", text: this.truncate(sd.provenance, 80) });
      }
      for (const add of p.additions.filter((a) => a.targetHeading === sd.heading)) {
        const addRow = row.createDiv({ cls: "vault-rag-sa-add" });
        addRow.createSpan({ cls: "vault-rag-sa-add-marker", text: t("smartApply.added") });
        addRow.createSpan({ cls: "vault-rag-sa-add-text", text: this.truncate(add.text, 80) });
        this.renderPick(addRow, add.confidence, this.truncate(add.text, 80), this.selection.additionIds, add.id);
      }
    }
    const left = sec.createDiv({ cls: "vault-rag-sa-leftover" });
    const icon = left.createSpan({ cls: "vault-rag-sa-leftover-icon" });
    if (p.unassigned.length === 0) {
      left.toggleClass("is-ok", true);
      setIcon(icon, "circle-check");
      left.createSpan({ cls: "vault-rag-sa-leftover-label", text: t("smartApply.nothingLost") });
    } else {
      left.toggleClass("is-warn", true);
      setIcon(icon, "alert-triangle");
      const n = p.unassigned.length;
      left.createSpan({
        cls: "vault-rag-sa-leftover-label",
        text: t("smartApply.unassignedCount", blockCountLabel(n)),
      });
      const list = sec.createDiv({ cls: "vault-rag-sa-leftover-list" });
      for (const b of p.unassigned) {
        list.createDiv({ cls: "vault-rag-sa-leftover-item", text: this.truncate(b.text, 80) });
      }
    }
  }

  private detectionLabel(d: ApplyProposal["detection"]): string {
    if (d.confidence === "confirmed") return t("smartApply.detectFromFrontmatter");
    if (d.source === "rag") return t("smartApply.detectAuto");
    return t("smartApply.manualChoice");
  }

  private renderGuardScan(c: HTMLElement, p: ApplyProposal): void {
    const banner = c.createDiv({ cls: "vault-rag-sa-guard" });
    banner.toggleClass("is-ok", p.hardOk);
    banner.toggleClass("is-error", !p.hardOk);

    const status = banner.createDiv({ cls: "vault-rag-sa-scan-status" });
    const sIcon = status.createSpan({ cls: "vault-rag-sa-scan-status-icon" });
    setIcon(sIcon, p.hardOk ? "circle-check" : "circle-x");
    status.createSpan({
      cls: "vault-rag-sa-scan-status-label",
      text: p.hardOk ? t("smartApply.readyToApply") : t("smartApply.applyBlocked"),
    });

    banner.createDiv({
      cls: "vault-rag-sa-scan-tpl",
      text: t("smartApply.templateLine", p.type, this.detectionLabel(p.detection)),
    });

    const assigned = p.sectionDiff.reduce((sum, sd) => sum + sd.blockIds.length, 0);
    const total = assigned + p.unassigned.length;
    const setCount = p.fmRows.filter((row) => !this.isMutedRow(row)).length;
    banner.createDiv({
      cls: "vault-rag-sa-scan-stats",
      text: t("smartApply.summary", assigned, total, p.unassigned.length, setCount),
    });

    if (!p.hardOk) {
      const list = banner.createDiv({ cls: "vault-rag-sa-guard-list" });
      for (const ch of p.checks.filter((x) => !x.ok)) {
        list.createDiv({
          cls: "vault-rag-sa-guard-fail",
          text: `${ch.id}${ch.detail ? ": " + ch.detail : ""}`,
        });
      }
    }
  }

  private renderRawDetails(c: HTMLElement, p: ApplyProposal): void {
    const det = c.createEl("details", { cls: "vault-rag-sa-raw" });
    det.createEl("summary", { cls: "vault-rag-sa-raw-sum", text: t("smartApply.showRaw") });
    const surfaces = det.createDiv({ cls: "vault-rag-sa-surfaces" });

    const origCol = surfaces.createDiv({ cls: "vault-rag-sa-surface" });
    origCol.createDiv({ cls: "vault-rag-sa-surface-title", text: t("smartApply.original") });
    origCol.createEl("pre", { cls: "vault-rag-sa-orig", text: p.originalText });

    const propCol = surfaces.createDiv({ cls: "vault-rag-sa-surface" });
    propCol.createDiv({ cls: "vault-rag-sa-surface-title", text: t("smartApply.proposal") });
    propCol.createEl("pre", { cls: "vault-rag-sa-prop", text: p.proposedText });
  }

  private fmCell(v: FmValue | undefined): string {
    if (v === undefined) return "—";
    return Array.isArray(v) ? v.join(", ") : String(v);
  }

  private hasValue(v: FmValue | undefined): boolean {
    if (v === undefined) return false;
    return Array.isArray(v) ? v.length > 0 : String(v).trim() !== "";
  }

  /** Zurückhaltend (ausklappbar): unverändert ODER neu-aber-leer. Alles andere ist „gesetzt", auch ein Vorschlag des Modells: sein Wert steht nicht in `proposed`, geschrieben wird er trotzdem. */
  private isMutedRow(row: FmRow): boolean {
    return row.change === "unveraendert" || (row.change === "neu" && row.source !== "inferred" && !this.hasValue(row.proposed));
  }

  /** Einschätzung und Kästchen eines Vorschlags. Beide in einer Hülle: Allein in der nächsten Zeile sähe das Kästchen aus, als gehöre es zum Vorschlag darunter.
   *  Die Einschätzung hat Form und Text, nicht nur Farbe (`● high` / `◐ medium` / `○ low`), in der Sprache der Oberfläche. */
  private renderPick(parent: HTMLElement, confidence: Confidence, name: string, chosen: Set<string>, id: string): void {
    const pick = parent.createSpan({ cls: "vault-rag-sa-pick" });
    pick.createSpan({ cls: `vault-rag-sa-conf is-${confidence}`, text: `${CONF_SYMBOL[confidence]} ${requestText("request.level", CONF_LEVEL[confidence])}` });
    const checkbox = pick.createEl("input", { cls: "vault-rag-sa-conf-check" });
    checkbox.setAttribute("aria-label", t("smartApply.adopt", name));
    checkbox.setAttribute("type", "checkbox");
    checkbox.checked = chosen.has(id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) chosen.add(id);
      else chosen.delete(id);
      this.reassemble();
    });
  }

  private renderFmRow(parent: HTMLElement, row: FmRow, p: ApplyProposal): void {
    const r = parent.createDiv({ cls: "vault-rag-sa-fm-row" });
    r.toggleClass(`is-${row.change}`, true);
    const icon = r.createSpan({ cls: "vault-rag-sa-fm-icon" });
    setIcon(icon, CHANGE_ICON[row.change] ?? "minus");
    r.createSpan({ cls: "vault-rag-sa-fm-key", text: row.key });
    r.createSpan({ cls: "vault-rag-sa-fm-orig", text: this.fmCell(row.original) });

    // M1: bei change==="unveraendert" gewinnt der nicht-leere ORIGINAL-Wert in mergeFrontmatter —
    // der inferred-Wert wird nie geschrieben. Checkbox/Badge wären dann ein wirkungsloser No-op
    // und widersprächen der Raw-Preview (die den Original-Wert zeigt) — also nur als gewöhnliche
    // Zeile rendern, kein Badge/Checkbox.
    if (row.source === "inferred" && row.confidence && row.change !== "unveraendert") {
      // CRITICAL (Task 8/10 seam): der Basis-fmRow.proposed ist "" (kein acceptInferred beim
      // Basis-Merge) — der tatsächliche erschlossene Wert lebt in assembly.assignment.frontmatter.
      const inferredValue = p.assembly.assignment.frontmatter[row.key]?.value;
      r.createSpan({ cls: "vault-rag-sa-fm-prop", text: this.fmCell(inferredValue) });
      this.renderPick(r, row.confidence, row.key, this.selection.inferredKeys, row.key);
    } else {
      r.createSpan({ cls: "vault-rag-sa-fm-prop", text: this.fmCell(row.proposed) });
    }
  }

  private renderFrontmatter(c: HTMLElement, p: ApplyProposal): void {
    if (p.fmRows.length === 0) return;
    const sec = c.createDiv({ cls: "vault-rag-sa-fm" });
    sec.createDiv({ cls: "vault-rag-sa-section-title", text: t("smartApply.frontmatterTitle") });

    const setRows = p.fmRows.filter((row) => !this.isMutedRow(row));
    const mutedRows = p.fmRows.filter((row) => this.isMutedRow(row));

    if (setRows.length > 0) {
      const setBox = sec.createDiv({ cls: "vault-rag-sa-fm-set" });
      const head = setBox.createDiv({ cls: "vault-rag-sa-fm-head" });
      head.createSpan({ cls: "vault-rag-sa-fm-icon" });
      head.createSpan({ cls: "vault-rag-sa-fm-key" });
      head.createSpan({ cls: "vault-rag-sa-fm-orig", text: t("smartApply.original") });
      head.createSpan({ cls: "vault-rag-sa-fm-prop", text: t("smartApply.proposal") });
      for (const row of setRows) this.renderFmRow(setBox, row, p);
    }

    if (mutedRows.length > 0) {
      const empty = mutedRows.filter((row) => row.change === "neu").length;
      const unchanged = mutedRows.length - empty;
      const det = sec.createEl("details", { cls: "vault-rag-sa-fm-muted" });
      const parts: string[] = [];
      if (empty > 0) parts.push(t("smartApply.fmEmptyCount", empty));
      if (unchanged > 0) parts.push(t("smartApply.fmUnchangedCount", unchanged));
      det.createEl("summary", { cls: "vault-rag-sa-fm-muted-sum", text: t("smartApply.fmFieldsSummary", parts.join(" · ")) });
      for (const row of mutedRows) this.renderFmRow(det, row, p);
    }
  }

  private renderActions(c: HTMLElement, p: ApplyProposal): void {
    const bar = c.createDiv({ cls: "vault-rag-sa-actions" });

    const apply = bar.createEl("button", { cls: "vault-rag-sa-apply mod-cta", text: t("smartApply.applyBtn") });
    apply.toggleClass("is-disabled", !p.hardOk);
    apply.addEventListener("click", () => { if (p.hardOk) void this.onAccept(p); });

    bar.createEl("button", { cls: "vault-rag-sa-discard", text: t("smartApply.discardBtn") })
      .addEventListener("click", () => this.onDiscard());

    bar.createEl("button", { cls: "vault-rag-sa-reroll", text: t("smartApply.regenerateBtn") })
      .addEventListener("click", () => void this.onReroll(p));

    bar.createEl("button", { cls: "vault-rag-sa-open-tpl", text: t("smartApply.openTemplate") })
      .addEventListener("click", () => this.deps.openPath(p.templatePath));
  }

  private renderReasoning(c: HTMLElement, reasoning: string): void {
    if (!reasoning) return;
    // Kit-Baustein (§8): derselbe Block wie im Strom (`okit-stream-reasoning`), zugeklappt, mit Kopier-Knopf.
    buildReasoningBlock(c, { text: reasoning, strings: { summary: t("smartApply.reasoningSummary"), copyReasoning: t("smartApply.copyReasoning") } });
  }

  // ── Body: applied ─────────────────────────────────────────────────────────────

  private renderApplied(c: HTMLElement): void {
    const path = this.proposal?.notePath ?? "";
    const name = noteName(path);
    const box = c.createDiv({ cls: "vault-rag-sa-applied" });
    box.toggleClass("is-ok", !this.undone);
    box.toggleClass("is-undone", this.undone);
    // Status über Text + Icon-Form kodiert (nicht Farbe) — WCAG 1.4.1.
    box.setText(this.undone ? t("smartApply.undone", name) : t("smartApply.applied", name));
    const icon = box.createSpan({ cls: "vault-rag-sa-applied-icon" });
    setIcon(icon, this.undone ? "undo-2" : "check");

    const bar = c.createDiv({ cls: "vault-rag-sa-actions" });
    // EIN Toggle-Button: nach dem Anwenden „Rückgängig", nach einem Undo „Wiederherstellen".
    const toggleBtn = bar.createEl("button", {
      cls: "vault-rag-sa-undo",
      text: this.undone ? t("smartApply.restore") : t("smartApply.undo"),
    });
    toggleBtn.toggleClass("is-redo", this.undone);
    const canAct = this.undone ? !!this.lastRedo : !!this.lastUndo;
    toggleBtn.toggleClass("is-disabled", !canAct);
    toggleBtn.addEventListener("click", () => {
      if (this.undone) { if (this.lastRedo) void this.onRedo(); }
      else { if (this.lastUndo) void this.onUndo(); }
    });
  }

  // ── Body: stale ───────────────────────────────────────────────────────────────

  private renderStale(c: HTMLElement): void {
    const box = c.createDiv({ cls: "vault-rag-sa-stale" });
    box.setText(t("smartApply.noteChanged"));

    const bar = c.createDiv({ cls: "vault-rag-sa-actions" });
    bar.createEl("button", { cls: "vault-rag-sa-rebuild mod-cta", text: t("smartApply.rebuildApply") })
      .addEventListener("click", () => void this.onRebuild());

    bar.createEl("button", { cls: "vault-rag-sa-discard", text: t("smartApply.discardBtn") })
      .addEventListener("click", () => this.onDiscard());
  }

  // ── Body: error ───────────────────────────────────────────────────────────────

  private renderError(c: HTMLElement): void {
    const box = c.createDiv({ cls: "vault-rag-sa-error" });
    box.setText(this.errorText || t("smartApply.genericError"));
    c.createDiv({ cls: "vault-rag-sa-actions" })
      .createEl("button", { cls: "vault-rag-sa-discard", text: t("smartApply.back") })
      .addEventListener("click", () => this.onDiscard());
  }

  // ── Run timer ─────────────────────────────────────────────────────────────────

  private startTimer(): void {
    this.workStart = Date.now();
    const tick = (): void => {
      if (this.elapsedEl) {
        this.elapsedEl.setText(t("smartApply.working", formatElapsed(Date.now() - this.workStart)));
      }
    };
    tick();
    this.timer = window.setInterval(tick, 500);
  }

  private stopTimer(): void {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
  }

  // ── Behaviors ───────────────────────────────────────────────────────────────

  /** Baut proposedText aus der aktuellen granularen Auswahl neu zusammen — ohne LLM-Call. */
  private reassemble(): void {
    if (this.proposal) {
      if (this.proposal.hardOk) this.proposal.proposedText = assembleProposedText(this.proposal.assembly, this.selection, this.auditTrail);
      this.render();
    }
  }

  /** "Auf aktive Notiz anwenden" handler. Never throws. */
  async start(): Promise<void> {
    await this.modeRead;
    if (this.state === "running") return;
    const path = this.deps.activeNotePath();
    if (path === null) {
      new Notice(t("smartApply.noActiveNote"));
      return;
    }
    // Nur wenn die Rangliste noch zu einer anderen Notiz gehört: sonst beginnt der Lauf ohne Umweg.
    if (this.rankedPath !== path) {
      await this.rankActiveNote();
      await this.modeRead;
      // Während des Wartens kann ein zweiter Klick den Lauf schon begonnen haben.
      if ((this.state as string) === "running") return;
    }
    const target = this.deps.activeNotePath() ?? path;
    const templatePath = this.selectedTemplate;
    if (templatePath === "") { new Notice(t("smartApply.chooseTemplate")); return; }
    await this.runBuild(() => this.deps.build(target, templatePath, this.selectedMode, (chunk) => this.onToken(chunk), (chunk) => this.onReasoning(chunk), () => this.onContentReset()));
  }

  /** Befehlspalette: lädt die Vorlagen-Rangfolge, falls noch keine Wahl steht, und startet den Lauf wie der Knopf. */
  async runFromCommand(): Promise<void> {
    if (this.state === "running") return;
    if (this.selectedTemplate === "") await this.recomputeRanking();
    await this.rankActiveNote();
    if (this.selectedTemplate === "") { new Notice(t("smartApply.chooseTemplate")); return; }
    await this.start();
  }

  /** Wartet, bis die Rangliste der offenen Notiz steht: Nach einem Notizwechsel (verdeckter Reiter, Neuberechnung noch verzögert oder überholt)
   *  gehörte die Vorlage sonst noch zur vorigen. */
  private async rankActiveNote(): Promise<void> {
    for (let path = this.deps.activeNotePath(); path !== null && this.rankedPath !== path; path = this.deps.activeNotePath()) {
      void this.recomputeRanking();
      await this.latestRanking();
    }
    await this.latestRanking();
  }

  /** Wartet, bis keine Rangliste mehr läuft: Ein überholter Lauf endet, bevor der neuere fertig ist. */
  private async latestRanking(): Promise<void> {
    for (let run: Promise<void> | null = null; run !== this.rankRun;) { run = this.rankRun; await run; }
  }

  /** Shared build→diff pipeline used by start(), reroll() and stale-rebuild. */
  private async runBuild(builder: () => Promise<ApplyProposal>): Promise<void> {
    this.streamText = "";
    this.reasoningText = "";
    this.templateHint = "";
    this.proposal = null;
    this.lastUndo = null;
    this.lastRedo = null;
    this.undone = false;
    this.state = "running";
    this.render();
    this.startTimer();
    try {
      const proposal = await builder();
      this.proposal = proposal;
      this.selection = defaultSelection(proposal.assembly);
      // I1 (WYSIWYG): propose() hardcodes the preview with auditTrail=false; reconcile it here
      // with the live toggle so a fresh build's preview never disagrees with what persistApply()
      // will actually write (which always uses this.auditTrail). Pure re-assembly, no new stream.
      if (proposal.hardOk) proposal.proposedText = assembleProposedText(proposal.assembly, this.selection, this.auditTrail);
      this.state = "diff";
    } catch (e) {
      const msg = errorMessage(e);
      if (msg === "abgebrochen") {
        this.errorText = t("smartApply.discardedState");
        this.state = "error";
      } else if (msg === "vorlage-waehlen" || msg === "keine-vorlage") {
        this.state = "idle";
        this.errorText = "";
        this.templateHint = t("smartApply.autoDetectFailed");
      } else {
        this.errorText = msg;
        new Notice(t("smartApply.error", msg));
        this.state = "error";
      }
    } finally {
      this.stopTimer();
    }
    this.render();
  }

  private async onAccept(p: ApplyProposal): Promise<void> {
    if (this.accepting) return;
    this.accepting = true;
    try {
      const res = await this.deps.accept(p, this.selection, this.auditTrail);
      if (res.written) {
        this.lastUndo = res.undo ?? null;
        this.lastRedo = res.redo ?? null;
        this.undone = false;
        this.state = "applied";
      } else if (res.reason === "stale") {
        this.state = "stale";
      }
      // reason === "blocked" → stay in diff (guard banner already explains it)
    } catch (e) {
      new Notice(t("smartApply.error", errorMessage(e)));
    } finally {
      this.accepting = false;
    }
    this.render();
  }

  private onDiscard(): void {
    this.proposal = null;
    this.lastUndo = null;
    this.lastRedo = null;
    this.undone = false;
    this.streamText = "";
    this.reasoningText = "";
    this.errorText = "";
    this.templateHint = "";
    this.state = "idle";
    this.render();
  }

  private async onReroll(p: ApplyProposal): Promise<void> {
    const templatePath = this.selectedTemplate || p.templatePath;
    await this.runBuild(() => this.deps.reroll(p, templatePath, this.selectedMode, (chunk) => this.onToken(chunk), (chunk) => this.onReasoning(chunk), () => this.onContentReset()));
  }

  /** Stale rebuild: re-build against current note, accept again if hardOk. */
  private async onRebuild(): Promise<void> {
    const path = this.proposal?.notePath ?? this.deps.activeNotePath();
    if (path === null || path === undefined) {
      new Notice(t("smartApply.noActiveNote"));
      this.state = "idle";
      this.render();
      return;
    }
    const templatePath = this.selectedTemplate || (this.proposal?.templatePath ?? "");
    await this.runBuild(() => this.deps.build(path, templatePath, this.selectedMode, (chunk) => this.onToken(chunk), (chunk) => this.onReasoning(chunk), () => this.onContentReset()));
    if (this.state === "diff" && this.proposal && this.proposal.hardOk) {
      await this.onAccept(this.proposal);
    }
  }

  private async onUndo(): Promise<void> {
    const undo = this.lastUndo;
    if (!undo) return;
    try {
      await undo();
    } catch (e) {
      new Notice(t("smartApply.error", errorMessage(e)));
      return; // Write fehlgeschlagen → Zustand nicht togglen (bliebe sonst inkonsistent zur Platte)
    }
    // Im applied-Zustand bleiben, aber als „rückgängig gemacht" — der Button wird zu Redo.
    this.undone = true;
    this.render();
  }

  private async onRedo(): Promise<void> {
    const redo = this.lastRedo;
    if (!redo) return;
    try {
      await redo();
    } catch (e) {
      new Notice(t("smartApply.error", errorMessage(e)));
      return;
    }
    this.undone = false;
    this.render();
  }
}
