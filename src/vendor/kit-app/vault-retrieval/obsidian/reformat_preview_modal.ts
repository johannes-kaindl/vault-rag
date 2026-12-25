// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/obsidian/reformat_preview_modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, Modal, ButtonComponent, Notice } from "obsidian";
import { waitingMessage, truncationKey, canApplyWithoutReview } from "../core/reformat_progress";
import { t } from "../../../kit/i18n";
import { buildStreamArea, type StreamArea } from "../../../kit-obsidian/stream-area";
import { writeClipboard } from "../../../kit/clipboard";
import { createRunSlot } from "../../../kit/run-slot";
import { errorMessage } from "../../../kit/error-message";

export interface ReformatPreviewOpts {
  /** Der markierte Ur-Text (nur Anzeige). */
  original: string;
  /** Startet einen Stream: ruft onToken je Token, resolved mit dem Volltext und dem
   *  `finish_reason` des Servers, bricht bei signal ab. `blocked` ist ein fertiger Grund-Text,
   *  wenn der Aufrufer das Ergebnis nicht anwendbar findet (Link-Zaehlung, Welle 14): dann
   *  bleibt „Anwenden" gesperrt und die Statuszeile nennt den Grund. `invalid` ist ebenso ein fertiger Text
   *  (ein Diagramm, das sich nicht zeichnen lässt), sperrt aber nicht: der Nutzer kann es selbst richten.
   *  `onReset` verwirft den gezeigten Text; `note` steht dort, bis der nächste kommt. */
  stream: (onToken: (t: string) => void, signal: AbortSignal, onReset?: (note?: string) => void) => Promise<{ text: string; finishReason?: string; blocked?: string; invalid?: string }>;
  /** Wird bei „Anwenden" mit dem finalen Ergebnis aufgerufen. */
  onApply: (result: string) => void;
  /** Einstellung „Vorschau“ aus: das erste vollständige Ergebnis wird sofort eingesetzt und das Fenster schließt sich. Das Fenster bleibt als
   *  Fortschrittsanzeige mit Abbrechen (Verwerfen) und ist nur dann eine Vorschau, wenn das Ergebnis abgeschnitten, leer, von der
   *  Link-Zählung beanstandet oder ein ungültiges Diagramm ist. „Neu generieren“ setzt immer eine Vorschau voraus. */
  autoApply?: boolean;
  /** Überschrift der Vorschau statt „Umformatieren – Vorschau“. */
  title?: string;
  /** Beschriftung über `original` statt „Original“. */
  originalLabel?: string;
}

/** Zeigt Ur-Text vs. gestreamtes Ergebnis; Anwenden/Neu generieren/Kopieren/Verwerfen.
 *  Destruktiv erst bei Anwenden.
 *
 *  Der Ergebnisbereich kommt aus dem Kit (§8, `buildStreamArea`) — kein Reasoning (der
 *  Stream hier liefert keine getrennten Denk-Tokens, `stream` kennt nur `onToken`), aber
 *  derselbe Statuszeilen-/Scroll-Vertrag wie die anderen Streaming-Bereiche. `scrollEl`
 *  zeigt auf das Modal selbst: vorher trug das Ergebnisfeld einen EIGENEN Scrollbereich
 *  (`max-height: 40vh; overflow: auto`) neben dem des Modals — zwei Ebenen für dieselbe
 *  Geste. `okit-stream--host-scroll` schaltet den inneren Scroll ab, das Modal rollt jetzt
 *  als Ganzes (Quicktask d, Johannes 2026-09-15). */
export class ReformatPreviewModal extends Modal {
  /** Ein Lauf zugleich: „Neu erzeugen“ ersetzt den laufenden (Kit `createRunSlot`), `close` bricht ihn ab. */
  private readonly slot = createRunSlot();
  private result = "";
  private area: StreamArea | null = null;
  private applyBtn: ButtonComponent | null = null;
  private copyBtn: ButtonComponent | null = null;
  private waitTimer: number | null = null;

  constructor(app: App, private opts: ReformatPreviewOpts) { super(app); }

  private stopWaitTimer(): void {
    if (this.waitTimer !== null) { window.clearInterval(this.waitTimer); this.waitTimer = null; }
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("vault-rag-reformat-modal");
    contentEl.createEl("h2", { text: this.opts.title ?? t(this.opts.autoApply === true ? "reformatPreview.titleAuto" : "reformatPreview.title") });
    contentEl.createEl("p", { cls: "vault-rag-reformat-label", text: this.opts.originalLabel ?? t("reformatPreview.original") });
    contentEl.createEl("pre", { cls: "vault-rag-reformat-original", text: this.opts.original });
    contentEl.createEl("p", { cls: "vault-rag-reformat-label", text: t("reformatPreview.result") });
    this.area = buildStreamArea(contentEl, {
      strings: { reasoning: t("reformatPreview.thinking") },
      cls: "vault-rag-reformat-stream",
      scrollEl: contentEl,
    });
    this.area.bodyEl.addClass("vault-rag-reformat-result");
    const row = contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(row).setButtonText(t("reformatPreview.discard")).onClick(() => this.close());
    new ButtonComponent(row).setButtonText(t("reformatPreview.regenerate")).onClick(() => void this.run(false));
    this.copyBtn = new ButtonComponent(row).setButtonText(t("reformatPreview.copy"))
      .setDisabled(true)
      .onClick(() => {
        void writeClipboard(this.result, {
          onCopied: () => new Notice(t("reformatPreview.copied")),
          onFailed: () => new Notice(t("reformatPreview.copyFailed")),
        });
      });
    // (a) Anwenden bleibt gesperrt, solange der Lauf steht — ButtonComponent.setDisabled
    // setzt das echte disabled-Attribut (anders als die eigene `.is-disabled`-Klasse auf
    // rohen <button>s im Smart-Apply-Cockpit, s. dortiger Gotcha); Obsidians Theme stylt das
    // korrekt, kein zusaetzlicher Guard noetig.
    this.applyBtn = new ButtonComponent(row).setButtonText(t("reformatPreview.apply")).setCta()
      .setDisabled(true)
      .onClick(() => { this.opts.onApply(this.result); this.close(); });
    void this.run(this.opts.autoApply === true);
  }

  private async run(auto = false): Promise<void> {
    this.stopWaitTimer();
    const run = this.slot.begin({ supersede: true });
    if (run === null) return;   // mit `supersede` nie; der Typ kennt den Fall
    this.result = "";
    this.applyBtn?.setDisabled(true);
    this.copyBtn?.setDisabled(true);
    this.area?.reset();
    this.area?.statusEl.setText("");

    // Wartezustand bis zum ersten Token: ohne ihn ist ein kalter Modell-Start nicht von
    // einem Haenger zu unterscheiden — der leere Ergebnisbereich sagt nichts.
    const startedAt = Date.now();
    let firstToken = false;
    this.area?.setTail(waitingMessage(0));
    this.waitTimer = window.setInterval(() => {
      if (!run.isCurrent() || firstToken) return;
      this.area?.setTail(waitingMessage(Date.now() - startedAt));
    }, 1000);

    try {
      const out = await this.opts.stream((tok) => {
        if (!run.isCurrent()) return;
        // Erstes Token: Wartetext verwerfen, ab hier zeigt der Stream sich selbst.
        if (!firstToken) { firstToken = true; this.stopWaitTimer(); }
        this.result += tok;
        this.area?.setTail(this.result);
        this.area?.followTail();
      }, run.signal, (note = "") => {
        // Der bisher gezeigte Text war Denken (Gemma 4 ohne Öffner) oder ein Diagramm, das neu angefragt wird: verwerfen, die Antwort kommt danach.
        if (!run.isCurrent()) return;
        this.result = "";
        this.area?.setTail(note);
      });
      if (!run.isCurrent()) return;
      this.stopWaitTimer();
      this.result = out.text;
      if (auto && canApplyWithoutReview(out)) { this.opts.onApply(out.text); this.close(); return; }
      this.contentEl.querySelector("h2")?.setText(this.opts.title ?? t("reformatPreview.title")); // das Ergebnis braucht eine Prüfung: ab hier ist es eine Vorschau
      this.area?.setTail(out.text);
      // Abgeschnitten ist nicht kaputt: der Text bleibt anwendbar, der Hinweis nennt nur den Grund.
      const key = truncationKey(out.finishReason);
      this.area?.statusEl.setText(out.blocked ?? [key ? t(key) : "", out.invalid ?? ""].filter((s) => s !== "").join(" "));
      this.applyBtn?.setDisabled(out.text.trim().length === 0 || out.blocked !== undefined);
      this.copyBtn?.setDisabled(out.text.trim().length === 0);
    } catch (e) {
      if (!run.isCurrent()) return;
      this.stopWaitTimer();
      this.contentEl.querySelector("h2")?.setText(this.opts.title ?? t("reformatPreview.title"));
      this.area?.setTail(t("reformatPreview.error", errorMessage(e)));
      this.applyBtn?.setDisabled(true);
      this.copyBtn?.setDisabled(true);
    } finally {
      run.finish();   // gibt den Platz frei, wenn dieser Lauf noch der aktuelle ist
    }
  }

  onClose(): void {
    this.slot.abort();
    this.stopWaitTimer();
    this.area = null;
    this.contentEl.empty();
  }
}
