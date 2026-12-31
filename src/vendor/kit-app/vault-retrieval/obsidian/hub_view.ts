// vendored from obsidian-kit@0.176.0, src/apps/vault-retrieval/obsidian/hub_view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { ItemView, WorkspaceLeaf, type ViewStateResult } from "obsidian";
import { letModEnterThrough } from "../../../kit-obsidian/mod-enter";
import type { HubPanel, TabId } from "../core/hub_panel";
import { buildHubInto, type HubController } from "../../../kit-obsidian/hub";
import type { ModelBar } from "../../../kit-obsidian/model-bar";
import { getLang } from "../../../kit/i18n";

export const VIEW_TYPE_HUB = "vault-retrieval-hub";

/** Die Modellzeile eines Panels, soweit der Befehl „Denken umschalten“ sie braucht. */
export type PanelModelBar = Pick<ModelBar, "toggleThinking">;
/** Ein Panel mit Modellzeile (Chat, Smart Apply, Umformatieren); `null`, solange keine gezeichnet ist. */
export interface ModelBarPanel extends HubPanel { modelBar(): PanelModelBar | null }
const hasModelBar = (p: HubPanel | undefined): p is ModelBarPanel => p !== undefined && "modelBar" in p;

export class VaultRetrievalView extends ItemView {
  private ctrl: HubController<TabId> | null = null;

  /** `onRelease` bekommt die Panels, wenn das Blatt schließt: das Plugin hält sie für die nächste View (Chat-Verlauf und Panel-Zustand überleben das Blatt). */
  constructor(leaf: WorkspaceLeaf, private panels: HubPanel[], private navState: TabId, private onRelease?: (panels: HubPanel[]) => void) {
    super(leaf);
  }

  getViewType(): string { return VIEW_TYPE_HUB; }
  getDisplayText(): string { return "Vault Retrieval"; }
  getIcon(): string { return "layers"; }

  async onOpen(): Promise<void> {
    letModEnterThrough(this);
    this.ctrl = buildHubInto(this.contentEl, this.panels, this.navState, { overflow: "menu", iconOnlyBelow: 400, lang: getLang() });
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.emitFileOpen()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.emitFileOpen()));
  }

  async onClose(): Promise<void> {
    this.ctrl?.destroy();
    this.ctrl = null;
    this.contentEl.empty();
    this.onRelease?.(this.panels);
  }

  private emitFileOpen(): void {
    this.ctrl?.notifyFileOpen(this.app.workspace.getActiveFile()?.path ?? null);
  }

  // ── Public API für main.ts ────────────────────────────────────────────────
  showTab(id: TabId): void { this.ctrl?.setTab(id); this.navState = id; }
  refreshContext(): void { this.emitFileOpen(); }
  /** Pause-Zustand an alle Panels weitergeben, die ihn anzeigen. */
  emitEmbeddingPause(paused: boolean): void { for (const p of this.panels) p.onEmbeddingPause?.(paused); }
  /** Modellzeilen aller Panels neu zeichnen (Modell, Endpunkt oder Denkstufe wurden außerhalb geändert). */
  refreshModelBars(opts: { models?: boolean } = {}): void { for (const p of this.panels) p.refreshModelBar?.(opts); }
  /** Die Modellzeile des sichtbaren Tabs, sonst `null`: jede Aufgabe hat ihre eigene Denkstufe, eine verdeckte Zeile bleibt deshalb unberührt. */
  visibleModelBar(): PanelModelBar | null {
    const id = this.ctrl?.currentTab();
    const panel = this.panels.find((p) => p.id === id);
    return hasModelBar(panel) ? panel.modelBar() : null;
  }
  /** Das Panel mit dieser Id (für Befehle des Plugins, die ein bestimmtes Panel ansprechen). */
  panelById(id: TabId): HubPanel | undefined { return this.panels.find(p => p.id === id); }
  refreshSmartApplyMode(): void {
    const sa = this.panels.find(p => p.id === "smart-apply") as { refreshMode?: () => void } | undefined;
    sa?.refreshMode?.();
  }

  refreshRanking(): void {
    const sa = this.panels.find(p => p.id === "smart-apply") as { refreshRanking?: () => void } | undefined;
    sa?.refreshRanking?.();
  }

  getState(): Record<string, unknown> { return { tab: this.ctrl?.currentTab() ?? this.navState }; }
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const tab = (state as { tab?: TabId } | null)?.tab;
    if (tab) { this.navState = tab; this.ctrl?.setTab(tab); }
    return super.setState(state, result);
  }
}
