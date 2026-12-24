// vendored from obsidian-kit@0.167.0, src/apps/vault-retrieval/obsidian/chat_view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { setIcon, type App } from "obsidian";
import { prepareChatAsk, sentFromMeta, type AskDeps } from "../core/chat_ask";
import { chatSendFailure } from "../core/chat_error";
import type { ChatClient } from "./chat_client";
import { ContextPanel, ContextPanelDeps } from "../core/context_panel";
import { debounced } from "../../../kit/debounce";
import { newTurnId } from "./lab_client";
import { MODE_CHAT } from "../core/request_profile";
import { TabId } from "../core/hub_panel";
import type { ModelBarPanel } from "./hub_view";
import { getLang, t } from "../../../kit/i18n";
import { isTruncated } from "../../../kit/sampling-profiles";
import { EMPTY_CHAT, type ChatHistory, type ChatModelMessage } from "../../../kit/chat-history";
import { buildChatWindow, type ChatSendHandlers, type ChatSendResult, type ChatWindow, type ChatWindowOptions } from "../../../kit-obsidian/chat-window";
import { buildModelBar, type ModelBar, type ModelBarConnection } from "../../../kit-obsidian/model-bar";
import type { ThinkingControlOptions } from "../../../kit-obsidian/thinking-control";
import type { ChatArchive } from "../../../kit/chat-archive-store";
import { noteName } from "../../../kit/rel-path";
import { buildKodaHandoffButton, type KodaHandoffButton } from "../../../kit-obsidian/koda-handoff";
import { formatHandoffTranscript, type HandoffMessage } from "../../../kit/koda-handoff-source";

export const VIEW_TYPE_CHAT = "vault-rag-chat";

/** Der Auto-Kontext sucht beim Tippen mit dieser Verzögerung (wie vor dem Chat-Fenster). */
const CONTEXT_DEBOUNCE_MS = 400;

export interface ChatViewDeps extends ContextPanelDeps, AskDeps {
  app: App;
  /** Modell und Endpunkt der Chat-Verbindung: die Modellzeile im Kopf des Fensters liest und schreibt sie. */
  llm: ModelBarConnection;
  client: () => Pick<ChatClient, "stream">;
  /** Modell der Anfrage; die Sampling-Felder (Modus `grounded`) und die Antwortprüfung baut die Verbindung des Plugins. */
  model: () => string;
  openPath: (path: string) => void;
  inputPosition: () => "bottom" | "top";
  autoK: number;
  /** Denk-Steuerung (Kit `thinking-control`) in der Modellzeile: Stufe je Modus `grounded`, Familie des aktiven Modells, Speichern. */
  thinking: Omit<ThinkingControlOptions, "containerEl">;
  enterSends: () => boolean;
  /** Der Verlauf vergangener Chats (Kit `createChatArchive`, Payload `okit-chat-history/1`): eine `.json` je Gespräch im Vault. Aufbewahrung 0 = aus. */
  archive: ChatArchive;
  /** Rendert Modell-Markdown in ein Element (Obsidian-Renderer, vom Plugin gestellt). Das Fenster neutralisiert und schützt selbst (`domGuard`). */
  renderMarkdown: (el: HTMLElement, markdown: string) => Promise<void>;
  /** Nur im Test mit dem Fake-DOM `false` (Durchgriff an den Schreiber des Kits). */
  domGuard?: ChatWindowOptions["domGuard"];
}

/** Der Chat im Hub: eine dünne Hülle um das Kit-Chat-Fenster (`buildChatWindow`, UI-STANDARD § 8 Baustein 12). Hier steht nur, was dieses Plugin selbst
 *  sagt: Kontext und Prompt (`prepareChatAsk`), der Auto-Kontext über dem Textfeld, die Quellen unter der Antwort und die Modellzeile im Kopf. Verlauf,
 *  Eingabe, Abbruch, Fehlerzeile, Kopieren und Markdown trägt das Kit. */
export class ChatPanel implements ModelBarPanel {
  readonly id: TabId = "chat";
  get label(): string { return t("panel.chat.label"); }
  readonly icon = "message-square";
  private container: HTMLElement | null = null;
  private panel: ContextPanel;
  private win: ChatWindow | null = null;
  private bar: ModelBar | null = null;
  private readonly contextQuery = debounced((q: string): void => { void this.panel.setQuery(q); }, CONTEXT_DEBOUNCE_MS, window);
  /** Der Verlauf lebt im Panel, nicht im Fenster: das Panel bleibt über `destroy()` und ein erneutes `mount()` hinweg dieselbe Instanz. Das ist der Arbeitsstand der Ansicht
   *  (Sitzung); der Verlauf vergangener Chats (`deps.archive`) ist der Speicher im Vault und eine andere Sache. */
  private history: ChatHistory = EMPTY_CHAT;
  private handoff: KodaHandoffButton | null = null;
  /** Die Datei des laufenden Gesprächs im Verlauf (Name und erstes Speichern), vom Speicher gemerkt. Nach `destroy()` und `mount()` bekommt das neue Fenster sie über `load()`
   *  zurück, sonst hielte es das wiederhergestellte Gespräch für ungespeichert und legte beim nächsten Speichern eine zweite Datei mit dem Anfang des ersten an. */
  private convo: { name: string; created: string } | null = null;

  constructor(private deps: ChatViewDeps) {
    this.panel = new ContextPanel(deps, deps.autoK, (el, name) => setIcon(el, name));
  }

  /** Baut das Fenster in den Container. Wiederholbar: ein zweiter Aufruf (nach `destroy()`) zeichnet mit dem gehaltenen Verlauf neu. */
  mount(container: HTMLElement): void {
    this.container = container;
    this.teardown();
    container.empty();
    // Der Wirt braucht eine begrenzte Höhe, sonst rollt der Verlauf nicht (Kit-Falle); die Regel steht in der styles.css.
    container.addClass("vault-rag-chat-host");
    const d = this.deps;
    // Mit einer Datei im Verlauf stellt `load()` das Gespräch samt Bezug auf sie wieder her (kein `initial`: das kennt den Bezug nicht).
    const resume = this.convo !== null && d.archive.enabled() && this.history.entries.length > 0 ? this.convo : null;
    this.win = buildChatWindow(container, {
      cls: "vault-rag-chat",
      strings: { lang: getLang(), placeholder: t("panel.chat.inputPlaceholder") },
      send: (messages, h) => this.send(messages, h),
      render: (el, markdown) => d.renderMarkdown(el, markdown),
      enterSends: () => d.enterSends(),
      inputPosition: () => d.inputPosition(),
      // Seit Kit 0.73.0 steht die Modellzeile im Einschub über dem Textfeld, und seit 0.74.0 hebt das Kit sie von dort in den Composer. Sie muss ein DIREKTES Kind des
      // Einschubs sein, sonst greift der kompakte Composer nicht. Die Rückgabe meldet sie vor der nächsten Zeichnung und bei `destroy()` ab (Kit 0.70.0).
      composer: (el) => this.drawComposer(el),
      afterAnswer: (el, entry) => {
        // Das Kit ruft den Einschub auch bei gescheiterten und abgebrochenen Antworten: Quellen gehören nur an eine fertige.
        if (entry.state !== "done") return;
        const sent = sentFromMeta(entry.meta);
        if (sent !== null) this.drawSources(el, sent.sources);
      },
      ...(resume === null ? { initial: this.history } : {}),
      archive: { store: this.archiveStore(), app: d.app, model: () => d.model(), thinking: () => d.thinking.current() },
      onChange: (h) => {
        this.history = h;
        if (h.entries.length === 0) this.convo = null;   // Neu: das nächste Gespräch ist eine neue Datei
        this.handoff?.update();
      },
      // Die Zeile sperrt sich während eines Laufs und gibt sich danach frei (Kit `running()`, 0.70.0).
      onRunChange: () => { this.bar?.update(); this.handoff?.update(); },
      ...(d.domGuard === undefined ? {} : { domGuard: d.domGuard }),
    });
    if (resume !== null) this.win.load(this.history, resume);
    // Die Suche beim Tippen: das Fenster hat keinen Rückruf für das Textfeld, das Ereignis bubbelt aber bis zur Wurzel. Im selben Wurzelknoten liegt auch
    // der Auto-Kontext (seine Knöpfe lösen kein `input` aus), gefiltert wird deshalb am Ziel.
    this.win.rootEl.addEventListener("input", (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el?.hasClass("okit-chat-input")) this.contextQuery.schedule((el as HTMLTextAreaElement).value);
    });
  }

  /** Die Notizen, die als Quellen oder Auto-Kontext in die Antworten eingingen. */
  private handoffPaths(): string[] | undefined {
    const sent = this.history.entries.flatMap((e) => (e.kind === "assistant" && e.state === "done" ? [sentFromMeta(e.meta)] : []));
    // Fehlt bei einer Antwort die Angabe, ist die Herkunft unbekannt, nicht leer.
    return sent.includes(null) ? undefined : [...new Set(sent.flatMap((s) => s?.sources ?? []))];
  }

  /** Der Gesprächstext für „In Koda weiterreden“: Fragen und fertige Antworten, keine Einstellungen. */
  private handoffText(): string {
    const messages = this.history.entries.flatMap((e): HandoffMessage[] =>
      e.kind === "user" ? [{ role: "user" as const, content: e.text }]
        : e.kind === "assistant" && e.state === "done" ? [{ role: "assistant" as const, content: e.text }] : []);
    return formatHandoffTranscript(messages, { user: t("panel.chat.you"), assistant: t("panel.chat.assistant") });
  }

  /** Der Einschub über dem Textfeld: die Modellzeile (direktes Kind, das Kit hebt sie in den Composer) und die Kontextzeile mit den Chips des Auto-Kontexts. */
  private drawComposer(el: HTMLElement): () => void {
    const d = this.deps;
    const bar = buildModelBar({
      app: d.app,
      containerEl: el,
      llm: d.llm,
      label: t("panel.chat.label"),
      strings: { lang: getLang() },
      thinking: d.thinking,
      // Null-sicher: das Fenster ruft `composer` schon im Konstruktor, `win` ist dann noch nicht zugewiesen.
      disabled: () => this.win?.running() ?? false,
    });
    this.bar = bar;
    this.panel.mount(el.createDiv({ cls: "vault-rag-chat-context" }));
    this.handoff = buildKodaHandoffButton(el, { app: d.app, lang: getLang() === "de" ? "de" : "en", from: "Vault Retrieval", text: () => this.handoffText(), paths: () => this.handoffPaths() });
    return () => {
      this.handoff = null;
      bar.destroy();
      if (this.bar === bar) this.bar = null;
    };
  }

  /** Der Speicher des Verlaufs, mit einem Blick auf das, was er schreibt: der Name der Datei des laufenden Gesprächs (`convo`). */
  private archiveStore(): ChatArchive {
    const store = this.deps.archive;
    return {
      enabled: () => store.enabled(),
      save: async (input) => {
        const saved = await store.save(input);
        if (saved !== null) this.convo = { name: saved.name, created: input.created ?? new Date().toISOString() };
        return saved;
      },
      list: () => store.list(),
      load: (name) => store.load(name),
      remove: (name) => store.remove(name),
      exportNote: (name, render) => store.exportNote(name, render),
    };
  }

  /** Befehl „Start new chat“: dasselbe wie ein Klick auf Neu im Fenster, also mit seiner Rückfrage bei Aufbewahrung 0 und seiner Sperre (leeres Gespräch, laufende Antwort).
   *  `win.clear()` wäre unbedingt und ließe den Befehl ein ungesichertes Gespräch ohne Rückfrage verwerfen, der Knopf fragt. */
  newChat(): void {
    const btn = this.win?.rootEl.querySelector<HTMLButtonElement>(".okit-chat-new");
    if (btn && !btn.disabled) btn.click();
  }

  /** Die Modellzeile im Einschub des Fensters (Ziel von „Denken umschalten“). */
  modelBar(): ModelBar | null { return this.bar; }

  /** Befehl „Open past chats…“. Ohne Verlauf, im Lauf und ohne Fenster tut es nichts. */
  openArchive(): void { this.win?.openArchive(); }

  /** Nach einer geänderten Aufbewahrung folgt der Verlauf-Knopf des Fensters (0 = aus). */
  refreshArchive(): void { this.win?.refresh(); }

  /** Gibt es ein Fenster (die Ansicht ist offen)? Die Befehle gibt es nur dann. */
  isMounted(): boolean { return this.win !== null; }

  private drawSources(el: HTMLElement, sources: string[]): void {
    if (sources.length === 0) return;
    const row = el.createDiv({ cls: "vault-rag-chat-sources" });
    for (const p of sources) {
      const chip = row.createEl("button", { cls: "vault-rag-chat-source", attr: { type: "button", "aria-label": p }, text: noteName(p) });
      setIcon(chip.createSpan({ cls: "vault-rag-chat-source-icon" }), "file-text");
      chip.addEventListener("click", () => { this.deps.openPath(p); });
    }
  }

  /** Eine Runde: Kontext und Prompt bauen, streamen, Fehler dem Fenster so geben, dass die Begründung des Servers erhalten bleibt. */
  private async send(messages: readonly ChatModelMessage[], h: ChatSendHandlers): Promise<ChatSendResult> {
    const d = this.deps;
    // Die Frage ist gesendet: die Entprellung darf nicht mit dem alten Text nachfeuern und die Chips nach dem Zurücksetzen neu schreiben
    // (das programmatische Leeren des Textfelds löst kein `input` aus).
    this.contextQuery.cancel();
    const paths = this.panel.currentPaths();
    this.panel.reset();
    let ask;
    try {
      ask = await prepareChatAsk(messages, paths, d);
    } catch {
      throw new Error(t("chatSession.contextLoadFailed"));
    }
    h.setMeta(ask.sent);
    try {
      const res = await d.client().stream(
        ask.messages,
        (c) => { h.onToken(c); },
        (r) => { h.onReasoning(r); },
        h.signal,
        {
          model: d.model(),
          mode: MODE_CHAT,
          onContentReset: () => { h.onContentReset(); },
          trace: { feature: "chat", app: d.app, contextPaths: ask.sent.sources, promptTemplate: ask.preamble, turnId: newTurnId() },
        },
      );
      return { ok: true, content: res.content, reasoning: res.reasoning, ...(isTruncated(res.finishReason) ? { truncated: true } : {}) };
    } catch (e) {
      const failure = chatSendFailure(e);
      if (failure === null) throw e;
      return failure;
    }
  }

  /** Pause an/aus: Auto-Kontext ruht bzw. sucht die letzte Eingabe neu (Spec 2026-09-17 §3.3). */
  onEmbeddingPause(paused: boolean): void { if (paused) this.panel.onPause(); else this.panel.onResume(); }

  /** Tab wird sichtbar: Modell, Endpunkt und Denkstufe können in den Einstellungen geändert worden sein. */
  onShow(): void { this.bar?.update(); }

  /** Modell oder Endpunkt haben sich außerhalb der Zeile geändert (Einstellungen, Manager): die Zeile zeichnet sich aus dem Zustand neu;
   *  `models: true` lädt zusätzlich die Liste neu (der Endpunkt oder die Liste der Endpunkte hat sich geändert). */
  refreshModelBar(opts: { models?: boolean } = {}): void {
    this.bar?.update();
    if (opts.models === true) void this.bar?.refresh();
  }

  private teardown(): void {
    this.contextQuery.cancel();
    this.win?.destroy();   // meldet auch die Modellzeile ab (Abmelde-Rückgabe des Kopfs)
    this.win = null;
    this.bar = null;
  }

  destroy(): void {
    this.teardown();
    this.container?.removeClass("vault-rag-chat-host");
  }
}
