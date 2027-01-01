// vendored from obsidian-kit@0.178.0, src/obsidian/chat-window.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * Chat-Fenster (UI-STANDARD §8, Baustein 12): Verlauf, Eingabe, Ablauf, Abbruch, Fehlerzeile und Leerzustand eines Fach-Chats.
 *
 * ## Warum dieses Modul NICHT sendet
 *
 * Vier Plugins haben ein Chat-Fenster je für sich gebaut (vault-rag `chat_view.ts`, kuro-gamification `KuroChatPanel.ts`,
 * settings-assistant `chat-view.ts`, dazu die Logik in neurovim-obsidian). Gleich war der Ablauf — Rundenliste, Denkblock offen
 * während des Laufs, Mitscrollen nur von unten, Senden/Stop, „Neu“, eine Fehlerzeile je Runde, fehlgeschlagene Runden gehen
 * nicht ans Modell. Verschieden war alles, was Fachsache ist: was über der Eingabe steht, was unter einer Antwort hängt.
 * Dieses Modul baut deshalb die Hülle und lässt diese Stellen als Einschübe (`composer`, `afterAnswer`, `header`) offen; den
 * Transport reicht das Plugin als `send(messages, handlers)` herein, das Fenster kennt keinen Endpunkt, keinen System-Prompt
 * und keinen Kontext. Spec: `25_Coding/obsidian-plugins/obsidian-kit/_SDD/2026-10-10-chat-fenster-design.md` (Welle 16, mit Johannes) und die
 * Delta-Spec `2026-10-23-chat-fenster-design.md`; der Verlauf selbst ist code-kit `chat-history`.
 *
 * ## Was das Fenster erzwingt
 *
 * 1. **Die Eingabe verschwindet erst, wenn die Frage im Verlauf steht** (Entscheidung Johannes 2026-10-11): wirft ein Schritt davor,
 *    bleibt der Entwurf im Feld und die Frage wird zurückgenommen.
 * 2. **Eine Laufnummer verwirft alles, was ein alter Lauf noch meldet** (nach „Neu“, Abbruch, Abbau).
 * 3. **Gescheiterte und abgebrochene Runden gehen nicht ans Modell** (`historyForModel`).
 * 4. **Antworten werden immer als Markdown über `createStableWriter` gezeigt**: Neutralisierung als Grenze, `domGuard` als Netz.
 *    Es gibt keinen `raw`-Ausgang. Nutzereinträge sind Klartext.
 * 5. **Begründung nur bei `http` und `network`.** `http` zeigt die Begründung des Servers (Entscheidung Johannes 2026-10-11: eine falsche Vermutung bei einem 401 wäre
 *    schlimmer als keine). `network` zeigt seit 0.70.0 eine Zeile Detail des Transports (Entscheidung Johannes 2026-10-25, überstimmt die vom 2026-10-11 für diese Art:
 *    ein Netzfehler ohne Anlass ist für Nutzer und Support unbrauchbar, und der Grund der alten Entscheidung galt für `network` nicht), durch die Schwärzung des Kits
 *    (`redactText` mit den Geheimnis-Regeln: Schlüssel, Token, Bearer, PEM) geschickt und auf 200 Zeichen gekürzt; ein Schlüssel ohne bekanntes Muster wird nicht erkannt.
 *    Bei `timeout`, `overflow`, `truncated` und allem anderen werden `detail` und `body` nie gezeigt (bei `timeout` steht die Frist schon in der Zeile, gerundet).
 *
 * ## Fallen beim Übernehmen
 *
 * 1. **Das Kit injiziert kein CSS.** `CHAT_WINDOW_CSS` gehört zusammen mit `STREAM_AREA_CSS` und `COPY_BUTTON_CSS` (seit 0.89.0 nicht mehr in den beiden anderen enthalten) in die `styles.css` des Consumers.
 * 2. **`render` kommt vom Plugin** (`MarkdownRenderer.render` braucht dessen `App` und `Component`), wie beim `StableMarkdownWriter`.
 * 3. **`refresh()` zeichnet nie das Textfeld**, damit ein getippter Entwurf einen Neuaufbau überlebt.
 * 4. **Kein `role="log"`** am Verlauf: es ist implizit live und sagte jedes Token an. Angesagt wird nur die Zustandszeile.
 * 5. **Laufzustand, Teil-Refresh, Abmelde-Hook (seit 0.70.0).** `running()` und `onRunChange` melden den Lauf; der Wirt sperrt damit, was während des Laufs
 *    gesperrt sein soll (die Modellzeile), statt den Verlauf nach einem `streaming`-Eintrag abzusuchen und ein `bar.update()` in `send` zu setzen.
 *    `refreshHeader()` und `refreshComposer()` zeichnen nur den jeweiligen Einschub neu; `refresh()` zeichnet weiter alles, und nur über `refresh()`
 *    wechselt die Eingabeposition (`inputPosition`). `header` und `composer` dürfen eine Abmeldung zurückgeben (`return () => { bar.destroy(); }`), die das
 *    Fenster vor der nächsten Zeichnung des Einschubs und bei `destroy()` ruft, genau einmal je Zeichnung.
 * 6. **Namen (`labels`, seit 0.70.0).** Der Name gehört zur Figur und damit dem Wirt: er reicht seine übersetzten Namen herein, das Kit bringt keine Texte dafür mit.
 *    Mit Namen steht die Frage in einer inneren Spalte (Name über Text), damit die Zeile mit dem Kopier-Knopf nicht zerreißt; `.okit-chat-turn.is-user .okit-chat-text`
 *    trifft weiter, ein Selektor mit Kindkombinator (`>`) träfe nicht mehr. `textContent` eines Turns enthält den Namen, Kopieren und Modellnachrichten nie.
 * 7. **Verlauf (`archive`, seit 0.73.0).** Mit der Option legt das Fenster jedes Gespräch nach jeder abgeschlossenen Runde (auch bei Abbruch und Fehler) in den Speicher
 *    (`chat-archive`), ein Verlauf-Knopf öffnet den Dialog, und **Neu fragt nicht mehr nach, solange der Verlauf an ist** (es legt ab, leert und sagt es). Ohne `archive` ist das
 *    DOM unverändert und Neu leert ohne Rückfrage wie bisher. Vier Regeln, jede mit Test und Gegenprobe: gespeichert wird am Ende von `endRun`, nicht in `onChange` (das feuert
 *    schon beim Absenden, die Antwort gibt es dann noch nicht); `clear()` sichert **vor** dem Überschreiben und **setzt den Bezug auf die Datei zurück** (sonst schriebe das nächste
 *    Gespräch in die Datei des alten); „im Verlauf abgelegt“ steht nur da, wenn die Datei den Stand hat (sonst fragt Neu „trotzdem neu?“); `win.clear()` selbst bleibt unbedingt
 *    (Wirte und Treiber rufen es). Aufbewahrung 0 heißt kein Verlauf: dann fragt Neu mit `confirmAction`. Ändert der Wirt die Aufbewahrung, ruft er `refresh()` (der Knopf folgt dort).
 *    `destroy()` speichert nicht: der Stand der letzten Runde ist schon da. Reicht der Wirt beim Neubau dasselbe Verlaufsobjekt als `initial` zurück, schreibt das neue Fenster in dieselbe Datei weiter.
 * 8. **Beim Tippen am Telefon klappt das Fenster ein.** Solange die Eingabe den Fokus hat, tragen Wurzel und `.okit-hub-root` darüber die Klasse
 *    `okit-chat-typing`; `CHAT_WINDOW_CSS` blendet dann unter `.is-phone` Tab-Leiste des Hubs, Kopf, Modellzeile und die Kinder des `composer`-Einschubs aus
 *    (am Desktop und am Tablet ändert sich nichts). Der Auslöser ist der Fokus, nicht die Fensterhöhe (am iPhone bleibt `innerHeight` bei offener Tastatur gleich).
 *    Aufgeklappt wird erst nach dem Loslassen und einer kurzen Frist, damit der Tipp, der den Fokus nahm (Senden, Stopp, Quelle unter der Antwort), sein Ziel
 *    noch an derselben Stelle trifft. Was beim Tippen stehen soll, trägt im Einschub `okit-chat-keep`, oder `is-open`, solange der Nutzer es selbst aufgeklappt hat.
 */

import { Notice, setIcon, type App } from "obsidian";
import { buildReasoningBlock, buildStreamArea, type StreamArea } from "./stream-area";
import { createStableWriter, type StableMarkdownWriter } from "./stable-writer";
import type { DomGuardOptions } from "./dom-guard";
import { createCopyButton, type CopyButton } from "./copy-button";
import { realClock, type ClockPort } from "./clock";
import { resolveChatWindowStrings, type ChatWindowStrings, type ChatWindowStringsOverride } from "./chat-window-strings";
import { noEndpointText, resolveLlmConnectionStrings, transportMissingText } from "./llm-connection-strings";
import type { SourceKind } from "../kit/endpoint-source";
import { errorMessage } from "../kit/error-message";
import {
  EMPTY_CHAT, abortAnswer, addExt, addUser, appendAnswer, canRetry, chatRounds, clearChat, failAnswer, finishAnswer, historyForModel, parseChatHistory,
  resetAnswerText, retryLast, setAnswerMeta, startAnswer, updateExt,
  type ChatAnswerEntry, type ChatError, type ChatExtEntry, type ChatHistory, type ChatModelMessage, type JsonValue,
} from "../kit/chat-history";
import { restoreChatHistory, type ChatRecord } from "../kit/chat-archive";
import type { ThinkingLevel } from "../kit/sampling-profiles";
import type { ChatArchive } from "../kit/chat-archive-store";
import type { ChatArchiveStringsOverride } from "../kit/chat-archive-strings";
import { openChatArchive } from "./chat-archive-dialog";
import { markChatHost } from "./chat-host";
import { confirmAction } from "./confirm";
import { isRecord } from "../kit/is-record";
import { createRunSlot, type Run } from "../kit/run-slot";
import { networkReason, secondsFromDetail, serverReason } from "./chat-error-text";

export type { ChatAnswerEntry, ChatExtEntry, ChatHistory, ChatModelMessage, JsonValue } from "../kit/chat-history";

/** Wie lange der Kopier-Knopf nach dem Kopieren das Häkchen zeigt. */
/** Takt der Zeitanzeige neben der Zustandszeile. */
const TIMER_TICK_MS = 100;
/** Höchstlänge der Server-Begründung in der Fehlerzeile (ohne das „…“). */

export interface ChatSendHandlers {
  signal: AbortSignal;
  onToken(text: string): void;
  onReasoning(text: string): void;
  /** Nimmt zurück, was `onToken` bisher geliefert hat: es war das Denken (Gemma 4 ohne Öffner, `onContentReset` des Chat-Clients). */
  onContentReset(): void;
  /** Id der laufenden Antwort; für Plugins, die eigene Daten daran hängen. */
  answerId: number;
  /** Speichert Plugin-Daten an der laufenden Antwort (`meta`) und zeichnet `afterAnswer` für sie neu. */
  setMeta(meta: JsonValue): void;
}

/** Strukturelle Teilmenge von `LlmResult`: ein `LlmResult` ist ohne Umbau zuweisbar (Typtest). Gelesen werden `kind`, `status`,
 *  `body`/`detail` (nur bei `http`, und `detail` bei `timeout` für die Frist) sowie `source`/`reason`/`transport` für `no-endpoint`. */
export type ChatSendResult =
  | { ok: true; content: string; reasoning?: string; truncated?: boolean }
  | {
    ok: false; kind: string; partial?: string; status?: number; detail?: string; body?: string;
    source?: { kind: SourceKind }; reason?: string; transport?: string; timeoutSeconds?: number;
  };

export type ChatSendFailure = Extract<ChatSendResult, { ok: false }>;

export type ChatSend = (messages: readonly ChatModelMessage[], h: ChatSendHandlers) => Promise<ChatSendResult>;

export interface ChatExtensionContext {
  signal: AbortSignal;
  /** Neuer ext-Eintrag in der laufenden Runde, vor der Antwort; gibt die Id zurück. */
  emit(type: string, data: JsonValue, toModel?: ChatModelMessage[]): number;
  update(id: number, data: JsonValue, toModel?: ChatModelMessage[]): void;
  /** Text der Zustandszeile bis zum nächsten Zustandswechsel. */
  setStatus(text: string): void;
}

export interface ChatExtension {
  /** Umhüllt `send`; die erste Erweiterung der Liste ist die äußerste Hülle. */
  wrapSend?(send: ChatSend, ctx: ChatExtensionContext): ChatSend;
  /** Renderer je ext-Typ; `update` zeichnet den Eintrag neu. */
  render?: Record<string, (el: HTMLElement, entry: ChatExtEntry) => void>;
}

/** Der Verlauf des Fensters (Option `archive`). Ohne sie gibt es keinen Verlauf-Knopf, und Neu leert ohne Rückfrage. */
export interface ChatWindowArchive {
  /** Der Speicher (`createChatArchive`). Das Fenster fragt `enabled()` bei jeder Gelegenheit neu: der Wirt ändert die Aufbewahrung ohne Neuaufbau und ruft danach `refresh()`. */
  store: ChatArchive;
  /** Für den Dialog und die Rückfragen (`SuggestModal`, `confirmAction`). */
  app: App;
  /** Modell und Denkstufe, die der Kopf des Chats trägt (sie werden beim Öffnen **nicht** übernommen; es gilt die Wahl der Modellzeile). */
  model?: () => string | null;
  thinking?: () => ThinkingLevel | null;
  /** Texte des Dialogs; Vorgabe: die Sprache der Fenstertexte. */
  strings?: ChatArchiveStringsOverride;
  /** Export für einen anderen Payload als `okit-chat-history/1` (das Fenster öffnet nur den eigenen). */
  render?: (record: ChatRecord) => string | null;
  /** Der Wirt zeigt den Verlauf selbst, etwa im Tab „Verlauf“ (`ai-tabs`): Verlauf-Knopf und `openArchive()` rufen das statt des Dialogs. Den gewählten Chat gibt der Wirt an `loadRecord`. */
  openHistory?: () => void;
}

export interface ChatWindowOptions {
  send: ChatSend;
  /** Rendert Markdown in ein Element (Obsidian-Renderer, vom Plugin gestellt). */
  render: (el: HTMLElement, markdown: string) => Promise<void>;
  strings?: ChatWindowStringsOverride;
  /** Zusätzliche Klasse an der Wurzel — der Design-Scope des Consumers. */
  cls?: string;
  /** Enter sendet (Default `true`); `false` kehrt um: Umschalt+Enter sendet, Enter macht eine neue Zeile. Cmd/Strg+Enter sendet immer; dafür ruft die Ansicht in `onOpen` `letModEnterThrough` (`mod-enter`), sonst hält Obsidian die Taste an. */
  enterSends?: () => boolean;
  inputPosition?: () => "top" | "bottom";
  /** Kopfzeile des Fensters (Status, Tab-Leiste). Darf eine Abmeldung zurückgeben (seit 0.70.0): das Fenster ruft sie vor der nächsten Zeichnung
   *  des Kopfs (`refresh()`, `refreshHeader()`) und bei `destroy()`, genau einmal je Zeichnung; ein Einschub ohne Rückgabe verhält sich wie bisher. Dort gehört
   *  hin, was der Kopf angelegt hat und `empty()` nicht abräumt. Die Modellzeile steht seit 0.73.0 nicht mehr hier, sondern im `composer`. */
  header?: (el: HTMLElement) => void | (() => void);
  /** Bereich über dem Textfeld (Modellzeile seit 0.73.0, Kontext-Panel, Chips). Wie `header` mit Abmelde-Rückgabe (die Modellzeile: `return () => { bar.destroy(); }`); neu zeichnen: `refresh()` oder `refreshComposer()`. Seit 0.74.0 hebt das Fenster ein direktes Kind mit der Klasse `okit-model-bar` aus dem Einschub in den Composer (Layout, siehe `CHAT_WINDOW_CSS`).
   *  Im Leerzustand ohne Gespräch (`empty.when()`) ist der ganze `composer` samt Einschub ausgeblendet. */
  composer?: (el: HTMLElement) => void | (() => void);
  /** Bereich unter jeder Antwort (Quellen, Profil-Blöcke); wird nach dem Ende der Antwort und nach jedem `setMeta` neu gezeichnet. */
  afterAnswer?: (el: HTMLElement, entry: ChatAnswerEntry) => void;
  /** Nur Anzeige: vor der Neutralisierung auf jeden stabilen Abschnitt und den Endtext angewandt (`StableWriterOptions.transform`). */
  answerTransform?: (markdown: string) => string;
  /** `false` hält das Senden an (Befehl im Plugin erledigt); der Entwurf bleibt stehen. */
  beforeSubmit?: (text: string) => boolean | Promise<boolean>;
  /** Solange `when()` wahr ist, zeigt das Fenster eine Aufforderung mit genau einem Knopf: ohne Gespräch statt Verlauf und Eingabe, mit Gespräch (Welle 50) als Hinweis darüber (`text` und Knopf). Dann bleiben Verlauf,
   *  Eingabe und Einschub stehen, damit man nachlesen und in der Modellzeile ein anderes Modell wählen kann; nur das Senden ist gesperrt. Der Wirt baut die Modellzeile deshalb auch ohne nutzbaren Endpunkt. */
  empty?: { when: () => boolean; title: string; text: string; cta: { label: string; onClick: () => void } };
  extensions?: ChatExtension[];
  /** Ein vorhandener Verlauf (aus dem Speicher des Plugins). Eine Antwort, die laufen sollte, gilt als abgebrochen. */
  initial?: ChatHistory;
  /** Der Verlauf vergangener Chats (seit 0.73.0): Speichern nach jeder Runde, Verlauf-Knopf, Neu nach E9. */
  archive?: ChatWindowArchive;
  onChange?: (history: ChatHistory) => void;
  /** Kopieren; Default `copyToClipboard`. `true` heißt kopiert. */
  copy?: (text: string) => Promise<boolean>;
  /** Durchgriff an `createStableWriter`, Default `true`; `false` nur im Test mit dem Fake-DOM. Seit 0.70.0 auch ein `DomGuardOptions`-Objekt (`allowObsidianLinks`,
   *  `allowLocalImages`, beide Default aus) oder ein **Getter** `() => boolean | DomGuardOptions`: das Fenster ruft ihn **je Antwort** (beim Anlegen des Schreibers), ein Umschalten
   *  in den Einstellungen wirkt also auf die nächste Antwort und auf jede Zeichnung des Verlaufs (`refresh()`), ohne das Fenster neu zu bauen. Was schon gezeichnet ist, behält,
   *  was der Wächter damals entfernt hat. */
  domGuard?: boolean | DomGuardOptions | (() => boolean | DomGuardOptions);
  clock?: ClockPort;
  /** Namen über Frage und Antwort (seit 0.70.0), zum Beispiel `{ user: "Du", assistant: "Kuro" }`. Default: keine Köpfe, das DOM bleibt wie es war. Der Name ist echter Text im Turn
   *  (kein CSS-`content`), kein Fokusziel und ohne eigenes ARIA: ein Screenreader liest ihn im Fluss des Turns. Er gehört zur Figur und damit dem Wirt; das Kit kennt keine
   *  Namen und bringt keine Texte dafür mit, der Wirt reicht seine übersetzten herein. Kopieren und die Nachrichten ans Modell tragen ihn nie. Ein leerer Name zählt als keiner. */
  labels?: { user?: string; assistant?: string };
  /** Der Lauf beginnt (`true`) oder endet (`false`: ok, Fehler, Abbruch, `clear()` im Lauf), nur bei einem Wechsel, durch `guarded` gerufen (ein Wurf stört den
   *  Lauf nicht), nie nach `destroy()`. Im Rückruf stimmt `running()` mit dem Argument überein; `false` kommt, wenn Antwort und Verlauf abgeschlossen sind (vor
   *  `onChange`). Für den Wirt, der während des Laufs etwas sperrt (die Modellzeile: `disabled: () => win.running()` und hier `bar.update()`), statt dafür
   *  `win.history()` nach einem `streaming`-Eintrag abzusuchen. */
  onRunChange?: (running: boolean) => void;
  /** Würfe aus Einschüben und `onChange`. Default `console.error`. */
  onError?: (error: unknown) => void;
  /** Überschreibt den Text zu `no-endpoint` (Default: `noEndpointText` aus dem Bündel der Sprache). */
  noEndpointText?: (r: ChatSendFailure) => string;
}

export interface ChatWindow {
  readonly rootEl: HTMLElement;
  history(): ChatHistory;
  /** Läuft gerade eine Antwort? Wahr ab dem Start des Laufs (vor dem ersten Token), falsch ab seinem Ende, auch bei Abbruch und `clear()`. */
  running(): boolean;
  submit(text?: string): Promise<void>;
  abort(): void;
  clear(): void;
  draft(): string;
  setDraft(text: string): void;
  /** Alles neu: Kopf, Composer, ext-Einträge und die Bereiche unter den Antworten. Die Eingabeposition (`inputPosition`) wechselt nur hier. */
  refresh(): void;
  /** Nur den Kopf neu (seit 0.70.0): `afterAnswer`-Bereiche, Composer, Entwurf und Verlauf bleiben, wie sie sind. */
  refreshHeader(): void;
  /** Nur den Bereich über dem Textfeld neu (seit 0.70.0); sonst wie `refreshHeader()`. */
  refreshComposer(): void;
  /** Ersetzt das Gespräch durch einen Verlauf (seit 0.73.0): das laufende wird vorher gesichert (mit `archive`), eine Antwort im Zustand `streaming` gilt als abgebrochen. `source`
   *  nennt die Datei, in die der Chat zurückgeschrieben wird (der Dialog setzt sie; ohne sie gilt er als neues Gespräch). Wirft der Verlauf beim Wiederherstellen oder Zeichnen (kaputter
   *  Payload), bleibt das bisherige Gespräch samt Protokoll stehen, eine Notice sagt es, `false`. Im Lauf geschieht nichts (`false`): wer läuft, drückt erst Stopp. */
  load(history: ChatHistory, source?: { name: string; created: string }): boolean;
  /** Öffnet den Dialog „Vergangene Chats“ (mit `archive.openHistory` stattdessen die Stelle des Wirts; für den Befehl des Wirts, UI-STANDARD § 4); ohne `archive`, bei Aufbewahrung 0 und im Lauf tut es nichts. */
  openArchive(): void;
  /** Lädt einen gewählten Chat aus dem Speicher (der Tab „Verlauf“ des Wirts): wie die Wahl im Dialog. `false` mit Notice, wenn er nicht passt oder gerade eine Antwort läuft. */
  loadRecord(record: ChatRecord, entry: { name: string }): boolean;
  destroy(): void;
}

interface AnswerView {
  id: number;
  roundId: number;
  turnEl: HTMLElement;
  /** Hier hängen Denkblock und Antwortbereich; davor nichts, dahinter Aktionen, Hinweis und `afterAnswer` (Reihenfolge als Bauform). */
  contentEl: HTMLElement;
  area: StreamArea | null;
  writer: StableMarkdownWriter | null;
  actionsEl: HTMLElement;
  noteEl: HTMLElement;
  afterEl: HTMLElement;
  retryBtn: HTMLElement | null;
}

interface RoundView {
  id: number;
  el: HTMLElement;
  userTurnEl: HTMLElement;
  stepsEl: HTMLElement;
}

/** Zustandsklasse an der Wurzel und am Hub darüber, solange die Eingabe den Fokus hat. */
export const TYPING_CLASS = "okit-chat-typing";
/** So lange bleibt das Fenster nach dem Fokusverlust (und nach dem Loslassen) eingeklappt: der `click`, der den Fokus genommen hat, muss sein Ziel noch am alten Platz treffen. */
const TYPING_RELEASE_MS = 300;

/** Hält `okit-chat-typing` (`TYPING_CLASS`) an `rootEl` und am `.okit-hub-root` darüber, solange `inputEl` den Fokus hat; gibt die Abmeldung zurück (Pflicht beim Abbau).
 *  Was die Klasse ausblendet, entscheidet allein die CSS. `CHAT_WINDOW_CSS` trifft nur die Hub-Leisten und `.okit-chat`-Fenster: wer sein Chat-Fenster von Hand baut, schreibt die
 *  Regeln für die eigenen Elemente selbst, unter `.is-phone` (Muster: `.is-phone .mein-chat.okit-chat-typing > .mein-kopf { display: none; }`); Desktop und Tablet bleiben. */
export function watchTyping(rootEl: HTMLElement, inputEl: HTMLElement, clock: ClockPort = realClock): () => void {
  let hubRoot: HTMLElement | null = null;
  let timer: number | null = null;
  let blurred = false;
  let pointerDown = false;
  // Das Loslassen kann außerhalb des Fensters geschehen; das Fake-DOM der Tests kennt kein `ownerDocument`.
  const upTarget: EventTarget = (rootEl as { ownerDocument?: Document }).ownerDocument ?? rootEl;
  const cancel = (): void => { if (timer !== null) clock.clearTimeout(timer); timer = null; };
  const collapse = (on: boolean): void => {
    rootEl.toggleClass(TYPING_CLASS, on);
    if (on) {
      // Aufwärts über parentElement statt `closest` (Fake-DOM); erst beim Fokus, dann hängt das Fenster sicher im Hub.
      let el = rootEl.parentElement;
      while (el !== null && !el.classList.contains("okit-hub-root")) el = el.parentElement;
      hubRoot = el;
    }
    hubRoot?.classList.toggle(TYPING_CLASS, on);
  };
  const release = (): void => {
    cancel();
    timer = clock.setTimeout(() => {
      timer = null;
      if (pointerDown) return; // `onUp` setzt die Frist neu
      blurred = false;
      collapse(false);
    }, TYPING_RELEASE_MS);
  };
  const onFocus = (): void => { cancel(); blurred = false; collapse(true); };
  const onBlur = (): void => { blurred = true; release(); };
  const onUp = (): void => {
    pointerDown = false;
    upTarget.removeEventListener("pointerup", onUp, true);
    upTarget.removeEventListener("pointercancel", onUp, true);
    if (blurred) release();
  };
  const onDown = (): void => {
    pointerDown = true;
    upTarget.addEventListener("pointerup", onUp, true);
    upTarget.addEventListener("pointercancel", onUp, true);
  };
  inputEl.addEventListener("focus", onFocus);
  inputEl.addEventListener("blur", onBlur);
  rootEl.addEventListener("pointerdown", onDown, true);
  return () => {
    if (pointerDown) onUp();
    cancel();
    collapse(false);
  };
}

function isAbortError(e: unknown): boolean {
  return isRecord(e) && e.name === "AbortError";
}

/** Ein Gespräch im Verlauf: die Datei, in die es schreibt (`null` bis zur ersten Speicherung) und der Stand, den die Datei zuletzt bekam. Neu und `load` tauschen das Objekt aus. */
interface Convo {
  ref: { name: string; created: string } | null;
  saved: ChatHistory | null;
  /** Die letzten Stände (als JSON), die dieses Fenster aus der Datei gelesen oder in sie geschrieben hat: daran unterscheidet `loadRecord` einen älteren eigenen Stand von einer Änderung von außen. */
  seen?: readonly string[];
}

/** Der Bezug auf die Datei des Gesprächs über den Neubau des Fensters (Ansicht zu und wieder auf): Der Wirt reicht nur den Verlauf als `initial` zurück, also hängt der Bezug an diesem Objekt.
 *  Abgelegt erst bei `destroy()` (zwei lebende Fenster teilen nie eine Datei) und nur einmal abgeholt. `chain` ist ein womöglich noch laufendes Speichern, auf das das neue Fenster wartet. */
const carried = new WeakMap<ChatHistory, { convo: Convo; chain: Promise<unknown> }>();

export function buildChatWindow(parent: HTMLElement, opts: ChatWindowOptions): ChatWindow {
  const strings: ChatWindowStrings = resolveChatWindowStrings(opts.strings);
  const connectionStrings = resolveLlmConnectionStrings(opts.strings?.lang === undefined ? undefined : { lang: opts.strings.lang });
  const clock = opts.clock ?? realClock;
  const enterSends = opts.enterSends ?? ((): boolean => true);
  const extensions = opts.extensions ?? [];
  const userName = opts.labels?.user?.trim() ?? "";
  const assistantName = opts.labels?.assistant?.trim() ?? "";
  const reportError = opts.onError ?? ((e: unknown): void => { console.error(e); });
  const guarded = (fn: () => void): void => { try { fn(); } catch (e) { reportError(e); } };

  // ── Zustand ─────────────────────────────────────────────────────────────────────────────────────
  let history: ChatHistory = EMPTY_CHAT;
  if (opts.initial !== undefined) {
    // Ein Verlauf aus dem Speicher kann keine laufende Antwort fortsetzen (code-kit `chat-archive`, eine Wahrheit mit dem Verlauf-Dialog).
    history = restoreChatHistory(opts.initial);
  }
  // Der Lauf: ein Platz (code-kit `run-slot`). `running()` ist falsch, sobald der Lauf frei ist: ab dem Anfang von `endRun`, bei Neu und beim Abbau.
  const slot = createRunSlot();
  const running = (): boolean => slot.running();
  // Der laufende Lauf, für den Abbruch des Nutzers (`abort()`); ob er noch gilt, sagt `isCurrent()`.
  let activeRun: Run | null = null;
  // Was `onRunChange` zuletzt gehört hat: `false` kommt erst am Ende des Abschlusses, `running()` ist da schon seit dem Anfang von `endRun` falsch.
  let runAnnounced = false;
  let submitting = false;
  let destroyed = false;
  // Der Abbruch des Nutzers (`abort()`) bricht nur das Signal des Laufs ab (`Run.abort()`) und schließt denselben Lauf danach noch mit `endRun(…, aborted)` ab (Zeitgeber, Antwortansicht,
  // Verlauf); Neu und Abbau geben den Platz dagegen sofort frei (`slot.abort()`), ein späteres Ergebnis des alten Laufs trifft dann nichts mehr.
  let runStartedAt = 0;
  let timerHandle: number | null = null;
  let statusText = "";
  const copyButtons: CopyButton[] = [];
  const answerViews = new Map<number, AnswerView>();
  const roundViews = new Map<number, RoundView>();
  const extEls = new Map<number, HTMLElement>();
  let currentRound: RoundView | null = null;

  // ── Gerüst ──────────────────────────────────────────────────────────────────────────────────────
  const rootEl = parent.createDiv({ cls: "okit-chat" });
  // Host markieren (0.76.0, seit 0.76.1 über `markChatHost` aus chat-host.ts): der view-content, in dem das Fenster steht, trägt okit-chat-host; die Regel in CHAT_WINDOW_CSS (= CHAT_HOST_CSS) setzt dort auf dem Handy
  // im Hauptbereich den Abstand für die schwebende Navigationsleiste und nimmt ihn bei offener Tastatur zurück (einmal im Kit statt je Plugin).
  const unmarkHost = markChatHost(parent);
  for (const c of (opts.cls ?? "").split(/\s+/)) if (c !== "") rootEl.addClass(c);
  // Kopfzeile: links der Einschub `header` des Wirts, rechts oben „Neu“ (Entscheidung Johannes 2026-12-29, wie im Auftrags-Fenster). `headerEl.empty()` räumt „Neu“ nicht ab.
  const topEl = rootEl.createDiv({ cls: "okit-chat-top" });
  const headerEl = topEl.createDiv({ cls: "okit-chat-header" });
  const newBtn = topEl.createEl("button", { cls: "clickable-icon okit-chat-new", attr: { type: "button", "aria-label": strings.newChat } });
  setIcon(newBtn, "square-pen");
  const emptyEl = rootEl.createDiv({ cls: "okit-chat-empty okit-chat-hidden" });
  // Die Reihenfolge von Verlauf und Eingabe ist Bauform: bei `"top"` entsteht die Eingabe zuerst.
  let composerTop = opts.inputPosition?.() === "top";
  const firstEl = rootEl.createDiv({ cls: composerTop ? "okit-chat-composer" : "okit-chat-log" });
  const secondEl = rootEl.createDiv({ cls: composerTop ? "okit-chat-log" : "okit-chat-composer" });
  const logEl = composerTop ? secondEl : firstEl;
  const composerEl = composerTop ? firstEl : secondEl;
  const composerExtraEl = composerEl.createDiv({ cls: "okit-chat-composer-extra" });
  const inputEl = composerEl.createEl("textarea", {
    cls: "okit-chat-input",
    attr: { rows: "1", "aria-label": strings.inputLabel, placeholder: strings.placeholder },
  });
  inputEl.value = "";
  // Verlauf links, Senden rechts: seit 0.74.0 direkte Kinder des Composers (ohne Wrapper `okit-chat-buttons`), damit ein Grid sie ohne `display: contents` (Store-Warnung) umordnen kann.
  const buttonsStartEl = composerEl.createDiv({ cls: "okit-chat-buttons-start" });
  // Der Verlauf-Knopf nur mit `archive`; sichtbar nur, solange der Verlauf an ist.
  const archiveBtn = opts.archive === undefined
    ? null
    : buttonsStartEl.createEl("button", { cls: "clickable-icon okit-chat-archive", attr: { type: "button", "aria-label": strings.archive } });
  if (archiveBtn !== null) setIcon(archiveBtn, "history");
  const sendBtn = composerEl.createEl("button", { cls: "okit-chat-send mod-cta", attr: { type: "button" } });
  const statusbarEl = rootEl.createDiv({ cls: "okit-chat-statusbar" });
  const statusEl = statusbarEl.createDiv({ cls: "okit-chat-status", attr: { "aria-live": "polite" } });
  const timerEl = statusbarEl.createDiv({ cls: "okit-chat-timer", attr: { "aria-hidden": "true" } });
  const emptyHintEl = strings.emptyHistory === undefined ? null : logEl.createDiv({ cls: "okit-chat-hint", text: strings.emptyHistory });

  /** Die Zustandszeile ändert sich nur bei einem Zustandswechsel — sonst sagte ein Screenreader jedes Mal dasselbe an. */
  const setStatus = (text: string): void => {
    if (text === statusText) return;
    statusText = text;
    statusEl.setText(text);
    // Nur für den kompakten Composer (CHAT_WINDOW_CSS, Mobil, geringe Höhe): die Zustandszeile erscheint dort nur, solange die Antwort läuft (denkt, schreibt); fertig, gestoppt und Fehler stehen im Gespräch selbst.
    const live = text === strings.statusThinking || text === strings.statusWriting;
    statusbarEl.toggleClass("is-live", live);
    composerEl.toggleClass("is-live", live); // die Modellzeile weicht der Zustandszeile (ohne :has(), das der Store-Lint verbietet)
  };

  /** `inputPosition()` kann sich mit einer Einstellung ändern: `refresh()` setzt die Eingabe dann um (im echten DOM verschiebt `insertBefore`). */
  const placeComposer = (): void => {
    const top = opts.inputPosition?.() === "top";
    rootEl.toggleClass("okit-chat--input-top", top);
    if (top === composerTop) return;
    composerTop = top;
    if (top) rootEl.insertBefore(composerEl, logEl); else rootEl.insertBefore(logEl, composerEl);
  };

  /** Neu ist gesperrt, solange das Gespräch leer ist (nichts zu verwerfen) und solange ein Lauf läuft (wer läuft, drückt erst Stopp). */
  const newBlocked = (): boolean => running() || history.entries.length === 0;
  /** Der Verlauf ist an, wenn der Wirt `archive` gesetzt hat und der Speicher es sagt (Aufbewahrung über 0). */
  const archiveOn = (): boolean => opts.archive?.store.enabled() === true;
  /** Der Knopf folgt dem Verlauf (nach einer Änderung der Aufbewahrung ruft der Wirt `refresh()`) und ist im Lauf gesperrt wie Neu (F-B5). */
  const syncArchiveButton = (): void => {
    if (archiveBtn === null) return;
    archiveBtn.toggleClass("okit-chat-hidden", !archiveOn());
    archiveBtn.disabled = running();
  };
  const syncNewButton = (): void => { newBtn.disabled = newBlocked(); syncArchiveButton(); };

  /** Der Wirt kann gerade nicht antworten (kein nutzbarer Endpunkt): von Hand geht nichts hinaus. */
  const blocked = (): boolean => opts.empty?.when() === true;

  const syncSendButton = (): void => {
    const label = running() ? strings.stop : strings.send;
    sendBtn.setText(label);
    sendBtn.setAttribute("aria-label", label);
    sendBtn.toggleClass("mod-warning", running());
    sendBtn.disabled = !running() && blocked();
    syncNewButton();
  };

  const growInput = (): void => {
    // Per Skript statt `field-sizing` (Store-CSS-Lint): erst die gesetzte Höhe entfernen (die Zeilenhöhe des Feldes gilt wieder, wie bei `auto`), dann auf die Inhaltshöhe; die Höchsthöhe steht im CSS.
    // Die Höhe geht über die Custom Property `--okit-input-height` (die CSS-Regel `.okit-chat-input` liest sie): eslint-plugin-obsidianmd 0.5.0 meldet in `setCssProps` JEDE normale CSS-Eigenschaft als `no-static-styles-assignment`, auch mit berechnetem Wert; nur `--name` ist erlaubt (gemessen 2026-11-05, kuro-gamification, settings-assistant, vault-rag).
    inputEl.style.removeProperty("--okit-input-height");
    const h = inputEl.scrollHeight ?? 0;
    if (h > 0) inputEl.setCssProps({ "--okit-input-height": `${h}px` });
  };

  const focusInput = (): void => { inputEl.focus(); };
  const unwatchTyping = watchTyping(rootEl, inputEl, clock);

  // ── Kopieren ────────────────────────────────────────────────────────────────────────────────────
  // Der Knopf ist der Baustein `createCopyButton` (0.86.0); `okit-chat-copy` bleibt als Griff für Tests, Treiber und die Regeln der Konsumenten.
  const copyButton = (parentEl: HTMLElement, label: string, text: () => string): HTMLElement => {
    const handle = createCopyButton(parentEl, {
      label, text, cls: "okit-chat-copy", clock,
      ...(opts.copy !== undefined ? { copy: opts.copy, onError: reportError } : strings.copied === "" ? {} : { copiedMessage: strings.copied }),
    });
    copyButtons.push(handle);
    return handle.el;
  };

  // ── Fehlerzeile ─────────────────────────────────────────────────────────────────────────────────
  const errorText = (e: ChatError | undefined): string => {
    if (e === undefined) return strings.errGeneric;
    switch (e.kind) {
      // Gerundet gezeigt (eine gebrochene Einstellung wie 1,5 s wäre „1.5“), mindestens 1 s; der Verlauf behält den genauen Wert.
      case "timeout": return strings.errTimeout(e.seconds === undefined ? undefined : Math.max(1, Math.round(e.seconds)));
      case "network": return e.detail !== undefined && e.detail !== "" ? strings.errNetworkDetail(strings.errNetwork, e.detail) : strings.errNetwork;
      case "http": {
        const text = strings.errHttp(e.status);
        return e.detail !== undefined && e.detail !== "" ? strings.errServer(text, e.detail) : text;
      }
      case "overflow": return strings.errOverflow;
      case "truncated": return strings.errTruncated;
      case "empty": return strings.errEmpty;
      case "no-endpoint": return e.message ?? strings.errGeneric;
      case "error": return strings.errThrown(e.message ?? "");
      default: return strings.errGeneric;
    }
  };

  const noEndpointMessage = (r: ChatSendFailure): string => {
    if (opts.noEndpointText !== undefined) return opts.noEndpointText(r);
    if (r.reason === "transport-missing" && r.transport !== undefined) return transportMissingText(connectionStrings, r.transport);
    return noEndpointText(connectionStrings, r.source ?? { kind: "local" }, r.detail ?? "");
  };

  const answerEntry = (id: number): ChatAnswerEntry | null => {
    const e = history.entries.find((x) => x.id === id);
    return e?.kind === "assistant" ? e : null;
  };

  /** „Erneut senden“ steht nur an der Antwort der letzten Runde, und nur solange sie gescheitert oder abgebrochen ist. */
  const syncRetry = (view: AnswerView): void => {
    const rounds = chatRounds(history);
    const lastEntries = rounds.length > 0 ? (rounds[rounds.length - 1]?.entries ?? []) : [];
    let lastAnswerId = -1;
    for (const e of lastEntries) if (e.kind === "assistant") lastAnswerId = e.id;
    const wanted = canRetry(history) && lastAnswerId === view.id && !running() && !blocked();
    if (!wanted) {
      view.retryBtn?.remove();
      view.retryBtn = null;
      return;
    }
    if (view.retryBtn !== null) return;
    const btn = view.noteEl.createEl("button", { cls: "okit-chat-retry", attr: { type: "button" }, text: strings.retry });
    btn.addEventListener("click", () => { void retry(); });
    view.retryBtn = btn;
  };

  const syncAllRetry = (): void => { for (const v of answerViews.values()) syncRetry(v); };

  /** Hinweise unter der Antwort: Fehler, Abbruch, Abschneiden. Der Text wird einmal gebaut und nicht neu gezeichnet. */
  const drawNote = (view: AnswerView, entry: ChatAnswerEntry): void => {
    view.noteEl.empty();
    view.retryBtn = null;
    if (entry.state === "failed") view.noteEl.createSpan({ cls: "okit-chat-error", attr: { role: "alert" }, text: errorText(entry.error) });
    else if (entry.state === "aborted") view.noteEl.createSpan({ cls: "okit-chat-aborted", text: strings.abortedLine });
    else if (entry.truncated === true) view.noteEl.createSpan({ cls: "okit-chat-hint", text: strings.hintTruncated });
    syncRetry(view);
  };

  const drawAfter = (view: AnswerView): void => {
    view.afterEl.empty();
    const entry = answerEntry(view.id);
    if (opts.afterAnswer !== undefined && entry !== null && entry.state !== "streaming") guarded(() => { opts.afterAnswer?.(view.afterEl, entry); });
  };

  const drawActions = (view: AnswerView, entry: ChatAnswerEntry): void => {
    view.actionsEl.empty();
    if (entry.text !== "") copyButton(view.actionsEl, strings.copyAnswer, () => answerEntry(entry.id)?.text ?? entry.text);
  };

  // ── Einträge zeichnen ───────────────────────────────────────────────────────────────────────────
  const scrollToEnd = (): void => { logEl.scrollTop = logEl.scrollHeight ?? 0; };

  const makeRound = (text: string, id: number): RoundView => {
    const el = logEl.createDiv({ cls: "okit-chat-round" });
    const userTurnEl = el.createDiv({ cls: "okit-chat-turn is-user" });
    // Mit Namen steht Name über Text in einer inneren Spalte, damit die Zeile (Text, Kopier-Knopf) nicht zerreißt; ohne Namen bleibt das DOM wie vor 0.70.0.
    const userColEl = userName === "" ? userTurnEl : userTurnEl.createDiv({ cls: "okit-chat-user-col" });
    if (userName !== "") userColEl.createDiv({ cls: "okit-chat-name", text: userName });
    userColEl.createDiv({ cls: "okit-chat-text", text });
    copyButton(userTurnEl, strings.copyQuestion, () => text);
    const stepsEl = el.createDiv({ cls: "okit-chat-steps" });
    const view: RoundView = { id, el, userTurnEl, stepsEl };
    roundViews.set(id, view);
    currentRound = view;
    return view;
  };

  const drawExt = (round: RoundView, entry: ChatExtEntry): void => {
    let el = extEls.get(entry.id);
    if (el === undefined) {
      el = round.stepsEl.createDiv({ cls: "okit-chat-turn is-ext" });
      extEls.set(entry.id, el);
    }
    el.empty();
    const target = el;
    for (const ext of extensions) {
      const draw = ext.render?.[entry.type];
      if (draw !== undefined) { guarded(() => { draw(target, entry); }); break; }
    }
  };

  const makeAnswerView = (round: RoundView, id: number): AnswerView => {
    const turnEl = round.el.createDiv({ cls: "okit-chat-turn is-assistant" });
    if (assistantName !== "") turnEl.createDiv({ cls: "okit-chat-name", text: assistantName });
    const contentEl = turnEl.createDiv({ cls: "okit-chat-answer" });
    const actionsEl = turnEl.createDiv({ cls: "okit-chat-actions" });
    const noteEl = turnEl.createDiv({ cls: "okit-chat-note" });
    const afterEl = turnEl.createDiv({ cls: "okit-chat-after" });
    const view: AnswerView = { id, roundId: round.id, turnEl, contentEl, area: null, writer: null, actionsEl, noteEl, afterEl, retryBtn: null };
    answerViews.set(id, view);
    return view;
  };

  const makeWriter = (area: StreamArea): StableMarkdownWriter => {
    const domGuard = typeof opts.domGuard === "function" ? opts.domGuard() : opts.domGuard;   // je Antwort: ein Getter folgt der Einstellung
    return createStableWriter({
      area,
      render: opts.render,
      ...(opts.answerTransform === undefined ? {} : { transform: opts.answerTransform }),
      ...(domGuard === undefined ? {} : { domGuard }),
      clock,
    });
  };

  const areaStrings = {
    reasoning: strings.reasoning, copyReasoning: strings.copyReasoning,
    ...(strings.copiedReasoning === "" ? {} : { copiedReasoning: strings.copiedReasoning }),
  };

  const reasoningStrings = (summary: string): { summary: string; copyReasoning: string; copiedReasoning?: string } => ({
    summary, copyReasoning: strings.copyReasoning, ...(strings.copiedReasoning === "" ? {} : { copiedReasoning: strings.copiedReasoning }),
  });

  /** Eine fertige Antwort aus dem Verlauf (nicht laufend): derselbe Aufbau wie nach einem Lauf, ohne Strom. */
  const drawStaticAnswer = (round: RoundView, entry: ChatAnswerEntry): void => {
    const view = makeAnswerView(round, entry.id);
    if (entry.reasoning !== "") {
      buildReasoningBlock(view.contentEl, { text: entry.reasoning, strings: reasoningStrings(strings.reasoningDone), open: false, clock });
    }
    const area = buildStreamArea(view.contentEl, {
      strings: { reasoning: strings.reasoning }, scrollEl: logEl, bodyCls: "markdown-rendered", follow: false, clock,
    });
    view.area = area;
    if (entry.text !== "") {
      const writer = makeWriter(area);
      // Absatz für Absatz, wie der Strom: ein einziger Block hätte andere Abstände als derselbe Text nach einem Lauf (Pilot, 2026-10-23).
      for (const part of entry.text.match(/[\s\S]+?(?:\n\n|$)/g) ?? []) writer.push(part);
      writer.push("\n\n");
      writer.destroy();
    }
    drawActions(view, entry);
    drawNote(view, entry);
    drawAfter(view);
  };

  const rebuildLog = (): void => {
    for (const v of answerViews.values()) v.writer?.destroy();
    answerViews.clear();
    roundViews.clear();
    extEls.clear();
    currentRound = null;
    logEl.empty();
    if (emptyHintEl !== null) logEl.appendChild(emptyHintEl);
    for (const round of chatRounds(history)) {
      const rv = makeRound(round.user.text, round.user.id);
      for (const e of round.entries) {
        if (e.kind === "ext") drawExt(rv, e);
        else if (e.kind === "assistant") drawStaticAnswer(rv, e);
      }
    }
    syncAllRetry();
    emptyHintEl?.toggleClass("okit-chat-hidden", history.entries.length > 0);
    scrollToEnd();
  };

  // ── Leerzustand, Einschübe ──────────────────────────────────────────────────────────────────────
  const syncEmpty = (): void => {
    const off = blocked();
    const emptyNow = off && history.entries.length === 0;
    emptyEl.empty();
    if (opts.empty !== undefined && off) {
      if (emptyNow) emptyEl.createDiv({ cls: "okit-chat-empty-title", text: opts.empty.title });
      emptyEl.createEl("p", { cls: "okit-chat-empty-text", text: opts.empty.text });
      const cta = emptyEl.createEl("button", { cls: "mod-cta", attr: { type: "button" }, text: opts.empty.cta.label });
      cta.addEventListener("click", () => { guarded(() => { opts.empty?.cta.onClick(); }); });
    }
    emptyEl.toggleClass("okit-chat-hidden", !off);
    emptyEl.toggleClass("is-note", off && !emptyNow);
    logEl.toggleClass("okit-chat-hidden", emptyNow);
    composerEl.toggleClass("okit-chat-hidden", emptyNow);
    statusbarEl.toggleClass("okit-chat-hidden", emptyNow);
    syncSendButton();
  };

  // Die Abmeldung, die der Einschub bei der letzten Zeichnung zurückgegeben hat; je Zeichnung genau einmal gerufen (vor der nächsten und bei `destroy()`).
  let headerOff: (() => void) | null = null;
  let composerOff: (() => void) | null = null;
  const callOff = (off: (() => void) | null): void => { if (off !== null) guarded(off); };
  const drawHeader = (): void => {
    const off = headerOff;
    headerOff = null;
    callOff(off);
    headerEl.empty();
    if (opts.header !== undefined) guarded(() => { const r = opts.header?.(headerEl); if (typeof r === "function") headerOff = r; });
  };
  // Die Modellzeile (direktes Kind des Einschubs mit der Klasse `okit-model-bar`) wandert seit 0.74.0 in den Composer, damit das Grid sie neben Neu und Verlauf legen kann (CSS allein kann sie nicht
  // aus dem Einschub lösen, `display: contents` ist eine Store-Warnung). Darüber bleibt sie die erste Zeile über dem Einschub; ein Einschub ohne Modellzeile ändert sich nicht.
  let liftedBars: HTMLElement[] = [];
  const liftModelBar = (): void => {
    for (const c of Array.from(composerExtraEl.children) as HTMLElement[]) {
      if (!c.classList.contains("okit-model-bar")) continue;
      c.remove();
      composerEl.appendChild(c);
      liftedBars.push(c);
    }
  };
  const drawComposer = (): void => {
    const off = composerOff;
    composerOff = null;
    callOff(off);
    // Was die Abmeldung nicht entfernt hat, räumt das Fenster ab: früher leerte `empty()` des Einschubs auch die Modellzeile.
    for (const b of liftedBars) b.remove();
    liftedBars = [];
    composerExtraEl.empty();
    if (opts.composer !== undefined) guarded(() => { const r = opts.composer?.(composerExtraEl); if (typeof r === "function") composerOff = r; });
    liftModelBar();
  };

  const drawSlots = (): void => {
    drawHeader();
    drawComposer();
    for (const round of chatRounds(history)) {
      const rv = roundViews.get(round.user.id);
      if (rv === undefined) continue;
      for (const e of round.entries) if (e.kind === "ext") drawExt(rv, e);
    }
    for (const v of answerViews.values()) drawAfter(v);
  };

  // ── Zeit und Zustand ────────────────────────────────────────────────────────────────────────────
  const stopTimer = (): void => {
    if (timerHandle !== null) { clock.clearTimeout(timerHandle); timerHandle = null; }
  };

  const tick = (): void => {
    timerEl.setText(strings.timerRunning((clock.now() - runStartedAt) / 1000));
    timerHandle = clock.setTimeout(tick, TIMER_TICK_MS);
  };

  const notifyChange = (): void => { handedOut = history; guarded(() => { opts.onChange?.(history); }); };

  /** Meldet einen Wechsel des Laufzustands, genau einmal je Wechsel; nach `destroy()` nie. */
  const announceRun = (value: boolean): void => {
    if (destroyed || runAnnounced === value) return;
    runAnnounced = value;
    guarded(() => { opts.onRunChange?.(value); });
  };

  // ── Verlauf (archive) ───────────────────────────────────────────────────────────────────────────
  let convo: Convo = { ref: null, saved: null };
  // Alle Schreibvorgänge des Fensters laufen hintereinander: das Ende einer Runde und dann sofort Neu dürfen keine zweite Datei anlegen.
  let persistChain: Promise<unknown> = Promise.resolve();
  let newPending = false;
  const needsSave = (): boolean => history.entries.length > 0 && history !== convo.saved;
  // Der Stand, den der Wirt zuletzt bekommen hat (`onChange`), sonst sein `initial`: Ihn reicht er beim Neubau zurück.
  let handedOut = opts.initial;
  const kept = opts.initial === undefined ? undefined : carried.get(opts.initial);
  if (opts.initial !== undefined && kept !== undefined) {
    carried.delete(opts.initial);
    convo = kept.convo;
    persistChain = kept.chain;
  }

  /** Schreibt `snapshot` für das Gespräch `c` (Name und `created` aus dem ersten Speichern); `true`, wenn die Datei den Stand hat (auch wenn nichts zu schreiben war). Der Bezug wird
   *  zur Laufzeit in der Kette gelesen, nicht beim Aufruf: zwei Aufrufe dicht hintereinander sehen beide die Datei des ersten. */
  const persistConvo = (c: Convo, snapshot: ChatHistory): Promise<boolean> => {
    const job = persistChain.then(async (): Promise<boolean> => {
      const a = opts.archive;
      if (a === undefined || !a.store.enabled()) return false;
      if (snapshot.entries.length === 0 || c.saved === snapshot) return true;
      const first = snapshot.entries.find((e) => e.kind === "user");
      const created = c.ref?.created ?? new Date(clock.now()).toISOString();
      const saved = await a.store.save({
        ...(c.ref === null ? {} : { name: c.ref.name }),
        title: first?.kind === "user" ? first.text : "",
        created,
        model: a.model?.() ?? null,
        thinking: a.thinking?.() ?? null,
        payloadType: "okit-chat-history/1",
        payload: snapshot as unknown as JsonValue,
      });
      if (saved === null) return false;
      c.ref = { name: saved.name, created };
      c.saved = snapshot;
      // Ein gelesener Stand kann nur wenige Ablagen alt sein.
      c.seen = [...(c.seen ?? []).slice(-7), JSON.stringify(snapshot)];
      return true;
    }).catch((e: unknown): boolean => { reportError(e); return false; });
    persistChain = job;
    return job;
  };

  // ── Ablauf ──────────────────────────────────────────────────────────────────────────────────────
  /** Beendet den Lauf `run` mit dem Ergebnis. Ein veralteter Lauf (nach „Neu“, Abbruch, Abbau) tut nichts. */
  type Outcome = { kind: "ok"; r: Extract<ChatSendResult, { ok: true }> } | { kind: "aborted" } | { kind: "fail"; error: ChatError };
  const endRun = async (run: Run, view: AnswerView, outcome: Outcome): Promise<void> => {
    if (!run.isCurrent()) return;
    const area = view.area;
    const writer = view.writer;
    // Ab hier gehört der Lauf nicht mehr dem Strom: Rückrufe eines nachlaufenden `send` treffen den Lauf nicht mehr.
    run.finish();
    stopTimer();
    const elapsed = (clock.now() - runStartedAt) / 1000;

    if (outcome.kind === "ok") {
      const content = outcome.r.content;
      if (content.trim() === "") {
        history = failAnswer(history, view.id, { kind: "empty" });
        setStatus(strings.statusFailed);
        timerEl.setText("");
      } else {
        history = finishAnswer(history, view.id, outcome.r.truncated === true ? { text: content, truncated: true } : { text: content });
        if (writer !== null) {
          // Weicht der Endtext vom gestreamten ab (wiederhergestellte Werte), wird die Antwort einmal neu gezeigt; sonst nur der Rest.
          if (content !== writer.raw()) { writer.resetContent(); writer.push(`${content}\n\n`); } else writer.push("\n\n");
          await writer.settled();
          // Bleibt ein Rest im Tail (ein offener Zaun ohne Schluss), geht er durch denselben Schreiber: ein Rendern daneben liefe am `domGuard` vorbei.
          writer.flush();
          await writer.settled();
          writer.destroy();
        }
        setStatus(strings.statusDone);
        timerEl.setText(strings.timerDone(elapsed));
      }
    } else if (outcome.kind === "aborted") {
      history = abortAnswer(history, view.id);
      writer?.destroy();
      setStatus(strings.statusAborted);
      timerEl.setText("");
    } else {
      history = failAnswer(history, view.id, outcome.error);
      writer?.destroy();
      setStatus(strings.statusFailed);
      timerEl.setText("");
    }

    const entry = answerEntry(view.id);
    if (entry !== null) {
      // Aktionszeile, Hinweis und Quellen machen den Verlauf nach dem Strom noch höher: wer unten stand, bleibt unten (Pilot, 2026-10-23: 49 px daneben).
      const settle = (): void => {
        if (area !== null) {
          if (entry.reasoning !== "") area.setReasoningSummary(strings.reasoningDone);
          area.setReasoningOpen(false);
        }
        drawActions(view, entry);
        drawNote(view, entry);
        drawAfter(view);
      };
      if (area !== null) area.withFollow(settle); else settle();
    }
    syncAllRetry();
    syncSendButton();
    syncEmpty();
    announceRun(false);
    notifyChange();
    // Am Ende der Runde, nicht in `onChange`: das feuert schon beim Absenden, die Antwort gibt es dann noch nicht (Abbruch und Fehler gehören dazu).
    if (archiveOn() && needsSave()) void persistConvo(convo, history);
    focusInput();
  };

  const runAnswer = async (): Promise<void> => {
    const started = startAnswer(history);
    history = started.history;
    const id = started.id;
    const round = currentRound;
    if (round === null) return;
    const view = makeAnswerView(round, id);
    const area = buildStreamArea(view.contentEl, {
      strings: areaStrings, reasoningOpen: true, scrollEl: logEl, bodyCls: "markdown-rendered", clock,
    });
    const writer = makeWriter(area);
    view.area = area;
    view.writer = writer;

    const run = slot.begin();
    // Unerreichbar: `submit` und `retry` melden sich bei laufendem Lauf vorher ab.
    if (run === null) return;
    activeRun = run;
    runStartedAt = clock.now();
    syncSendButton();
    syncAllRetry();
    setStatus(strings.statusThinking);
    tick();
    announceRun(true);

    const fresh = (): boolean => run.isCurrent();
    let writing = false;
    const handlers: ChatSendHandlers = {
      signal: run.signal,
      answerId: id,
      onToken: (text) => {
        if (!fresh() || text === "") return;
        history = appendAnswer(history, id, { text });
        writer.push(text);
        if (!writing) { writing = true; setStatus(strings.statusWriting); }
      },
      onReasoning: (text) => {
        if (!fresh() || text === "") return;
        history = appendAnswer(history, id, { reasoning: text });
        area.appendReasoning(text);
      },
      onContentReset: () => {
        if (!fresh()) return;
        history = resetAnswerText(history, id);
        writer.resetContent();
      },
      setMeta: (meta) => {
        if (!fresh()) return;
        history = setAnswerMeta(history, id, meta);
        drawAfter(view);
      },
    };

    const ctx: ChatExtensionContext = {
      signal: run.signal,
      emit: (type, data, toModel) => {
        if (!fresh()) return -1;
        const added = addExt(history, type, data, toModel);
        history = added.history;
        const entry = history.entries.find((e) => e.id === added.id);
        if (entry?.kind === "ext" && currentRound !== null) drawExt(currentRound, entry);
        return added.id;
      },
      update: (extId, data, toModel) => {
        if (!fresh()) return;
        history = updateExt(history, extId, data, toModel);
        const entry = history.entries.find((e) => e.id === extId);
        if (entry?.kind === "ext" && currentRound !== null) drawExt(currentRound, entry);
      },
      setStatus: (text) => { if (fresh()) setStatus(text); },
    };

    const send = extensions.reduceRight<ChatSend>((inner, ext) => (ext.wrapSend ? ext.wrapSend(inner, ctx) : inner), opts.send);

    // Ein Abbruch beendet den Lauf sofort (`abort()`, `clear()`, `destroy()`), auch wenn `send` das Signal nicht beachtet und nie zurückkehrt:
    // das Rennen gibt `submit` dann frei, ein späteres Ergebnis trifft die Laufnummer nicht mehr.
    const stopped = new Promise<"stopped">((resolve) => { run.signal.addEventListener("abort", () => { resolve("stopped"); }); });
    const outcome = (async (): Promise<Outcome> => {
      let result: ChatSendResult;
      try {
        result = await send(historyForModel(history), handlers);
      } catch (e) {
        if (isAbortError(e) || run.signal.aborted) return { kind: "aborted" };
        return { kind: "fail", error: { kind: "error", message: errorMessage(e) } };
      }
      if (result.ok) return { kind: "ok", r: result };
      if (result.kind === "aborted") return { kind: "aborted" };
      return { kind: "fail", error: failureOf(result) };
    })();
    const first = await Promise.race([outcome, stopped]);
    if (first === "stopped") { outcome.catch(reportError); return; }
    await endRun(run, view, first);
  };

  /** Das Ergebnis einer fehlgeschlagenen Anfrage als `ChatError`; Server-Begründung nur bei `http`. */
  const failureOf = (r: ChatSendFailure): ChatError => {
    const error: ChatError = { kind: r.kind };
    if (r.status !== undefined) error.status = r.status;
    if (r.kind === "timeout") {
      const seconds = r.timeoutSeconds ?? secondsFromDetail(r.detail);
      if (seconds !== undefined) error.seconds = seconds;
    } else if (r.kind === "http") {
      const reason = serverReason(r);
      if (reason !== "") error.detail = reason;
    } else if (r.kind === "network") {
      const reason = networkReason(r);
      if (reason !== "") error.detail = reason;
    } else if (r.kind === "no-endpoint") {
      error.message = noEndpointMessage(r);
    }
    return error;
  };

  const retry = async (): Promise<void> => {
    if (running() || destroyed || !canRetry(history)) return;
    const round = currentRound;
    if (round === null) return;
    history = retryLast(history);
    // Die Runde behält ihre Frage; Antwort und Einträge des gescheiterten Laufs gehen aus der Ansicht.
    for (const [id, v] of answerViews) {
      if (v.roundId === round.id) { v.writer?.destroy(); answerViews.delete(id); }
    }
    for (const id of [...extEls.keys()]) if (!history.entries.some((e) => e.id === id)) extEls.delete(id);
    round.el.empty();
    round.el.appendChild(round.userTurnEl);
    round.stepsEl = round.el.createDiv({ cls: "okit-chat-steps" });
    notifyChange();
    await runAnswer();
  };

  // ── Öffentliche Schritte ────────────────────────────────────────────────────────────────────────
  const submit = async (text?: string): Promise<void> => {
    if (destroyed || running() || submitting) return;
    const raw = text ?? inputEl.value;
    if (raw.trim() === "") return;
    submitting = true;
    try {
      if (opts.beforeSubmit !== undefined) {
        let go = true;
        try { go = await opts.beforeSubmit(raw); } catch (e) { reportError(e); go = false; }
        if (!go || destroyed) return;
      }
      // Erst Verlauf, Ansicht und `onChange`; erst danach darf das Textfeld leer werden (Entscheidung Johannes 2026-10-11).
      const before = history;
      const added = addUser(history, raw);
      history = added.history;
      let round: RoundView | null = null;
      try {
        emptyHintEl?.addClass("okit-chat-hidden");
        round = makeRound(raw, added.id);
        syncAllRetry();
        scrollToEnd();
        handedOut = history;
        opts.onChange?.(history);
      } catch (e) {
        history = before;
        round?.el.remove();
        if (round !== null) roundViews.delete(added.id);
        currentRound = [...roundViews.values()].at(-1) ?? null;
        emptyHintEl?.toggleClass("okit-chat-hidden", history.entries.length > 0);
        reportError(e);
        return;
      }
      if (text === undefined || text === inputEl.value) { inputEl.value = ""; growInput(); }
      await runAnswer();
    } finally {
      submitting = false;
    }
  };

  const abort = (): void => {
    const run = activeRun;
    if (run === null || !run.isCurrent()) return;
    const view = [...answerViews.values()].at(-1);
    run.abort();
    if (view !== undefined) void endRun(run, view, { kind: "aborted" });
  };

  /** Leert das Gespräch. Der Stand wird vorher gesichert, **bevor** `history` überschrieben wird (danach ist er weg), und der Bezug auf die Datei gehört dem alten Gespräch:
   *  das neue legt eine neue an. `persistFirst: false` nur für Neu nach einer Rückfrage (das Speichern ist dort schon gescheitert oder der Verlauf aus). */
  const reset = (persistFirst: boolean): void => {
    if (destroyed) return;
    if (persistFirst && archiveOn() && needsSave()) void persistConvo(convo, history);
    convo = { ref: null, saved: null };
    if (running()) { slot.abort(); stopTimer(); }
    history = clearChat(history);
    rebuildLog();
    setStatus("");
    timerEl.setText("");
    syncSendButton();
    syncEmpty();
    announceRun(false);
    notifyChange();
    focusInput();
  };
  /** Für Wirte und Treiber unbedingt: keine Rückfrage, keine Notice. */
  const clear = (): void => { reset(true); };

  /** Neu nach E9. Ohne `archive` leert es sofort. Mit Verlauf: ablegen, leeren, sagen, dass es abgelegt ist; nur wenn die Datei den Stand hat. Sonst (Speichern gescheitert, Aufbewahrung 0)
   *  fragt es, bevor etwas verloren geht. Ändert sich das Gespräch währenddessen (eine neue Frage, ein anderer Chat), leert es nichts. */
  const startNew = (): void => {
    const a = opts.archive;
    if (a === undefined) { clear(); return; }
    if (newPending) return;
    newPending = true;
    const c = convo;
    const snap = history;
    const stale = (): boolean => destroyed || convo !== c || history !== snap;
    const confirmed = (message: string, confirmLabel: string, title?: string): Promise<boolean> => confirmAction(a.app, {
      ...(title === undefined ? {} : { title }), message, confirmLabel, cancelLabel: strings.cancel, warning: true,
    });
    void (async (): Promise<void> => {
      try {
        if (!a.store.enabled()) {
          if (!(await confirmed(strings.newDiscardMessage, strings.newDiscardConfirm, strings.newDiscardTitle)) || stale()) return;
          reset(false);
          return;
        }
        const saved = await persistConvo(c, snap);
        if (stale()) return;
        if (!saved) {
          if (!(await confirmed(strings.newUnsavedMessage, strings.newUnsavedConfirm)) || stale()) return;
          reset(false);
          return;
        }
        reset(false);
        new Notice(strings.archiveSaved);
      } catch (e) {
        reportError(e);
      } finally {
        newPending = false;
      }
    })();
  };

  const load = (h: ChatHistory, source?: { name: string; created: string }): boolean => {
    if (destroyed || running()) return false;
    const failed = (e: unknown): false => { reportError(e); new Notice(strings.archiveOpenFailed); return false; };
    // Die Form zuerst (code-kit `parseChatHistory`): ein Payload mit `entries: "x"` wirft nicht, es geht still durch; der `try`/`catch` bleibt als Netz für den Rest.
    const parsed = parseChatHistory(h);
    if (!parsed.ok) return failed(new Error(`chat history: ${parsed.problem}`));
    let restored: ChatHistory;
    try { restored = restoreChatHistory(h); } catch (e) { return failed(e); }
    const prevHistory = history;
    const prevConvo = convo;
    const saveFirst = archiveOn() && needsSave();
    history = restored;
    try {
      rebuildLog();
    } catch (e) {
      // `rebuildLog` hat das Protokoll schon geleert: der alte Verlauf kommt zurück und wird neu gezeichnet.
      history = prevHistory;
      try { rebuildLog(); } catch (e2) { reportError(e2); }
      return failed(e);
    }
    // Das laufende Gespräch zuerst sichern (es ist jetzt ersetzt); gelingt das Öffnen nicht, bleibt alles beim Alten und nichts wird geschrieben.
    if (saveFirst) void persistConvo(prevConvo, prevHistory);
    convo = { ref: source === undefined ? null : { ...source }, saved: source === undefined ? null : restored, ...(source === undefined ? {} : { seen: [JSON.stringify(h)] }) };
    setStatus("");
    timerEl.setText("");
    syncSendButton();
    syncEmpty();
    announceRun(false);
    notifyChange();
    focusInput();
    return true;
  };

  const loadRecord = (record: ChatRecord, entry: { name: string }): boolean => {
    if (destroyed) return false;
    if (running()) { new Notice(strings.archiveBusy); return false; }
    if (record.payloadType !== "okit-chat-history/1") { new Notice(strings.archiveOpenFailed); return false; }
    // Das offene Gespräch steht schon da, wenn die Datei einen eigenen (womöglich eben überholten) Stand trägt oder das Fenster noch Ungespeichertes hat: Laden überschriebe mit der nächsten Runde die
    // Datei ohne das Neuere. Trägt sie etwas anderes (Sync, zweites Fenster), wird geladen.
    if (entry.name === convo.ref?.name && (needsSave() || convo.seen?.includes(JSON.stringify(record.payload)) === true)) return true;
    return load(record.payload as unknown as ChatHistory, { name: entry.name, created: record.created });
  };

  const openArchive = (): void => {
    const a = opts.archive;
    if (a === undefined || destroyed || running() || !a.store.enabled()) return;
    if (a.openHistory !== undefined) { a.openHistory(); return; }
    const archiveStrings = a.strings ?? (opts.strings?.lang === undefined ? undefined : { lang: opts.strings.lang });
    openChatArchive(a.app, a.store, {
      clock,
      ...(archiveStrings === undefined ? {} : { strings: archiveStrings }),
      ...(a.render === undefined ? {} : { render: a.render }),
      onPick: (record, entry) => { loadRecord(record, entry); },
    });
  };

  const destroy = (): void => {
    if (destroyed) return;
    for (const h of [history, handedOut]) if (h !== undefined && h.entries.length > 0) carried.set(h, { convo, chain: persistChain });
    slot.abort();
    stopTimer();
    for (const b of copyButtons) b.dispose();
    copyButtons.length = 0;
    for (const v of answerViews.values()) v.writer?.destroy();
    destroyed = true;
    const offs = [headerOff, composerOff];
    headerOff = null;
    composerOff = null;
    for (const off of offs) callOff(off);
    unwatchTyping();
    unmarkHost();
    rootEl.remove();
  };

  const refresh = (): void => {
    if (destroyed) return;
    placeComposer();
    drawSlots();
    syncAllRetry();
    syncEmpty();
    syncArchiveButton();
  };

  /** Senden von Hand. `submit()` selbst bleibt für Wirte unbedingt: es endet dann in der Fehlerzeile des Wirts. */
  const sendTyped = (): void => { if (!blocked()) void submit(); };

  // ── Tasten und Knöpfe ───────────────────────────────────────────────────────────────────────────
  inputEl.addEventListener("input", growInput);
  inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
    // Kompositionssperre zuerst: Enter bestätigt dort eine Umwandlung und sendet nichts.
    if (e.isComposing || e.key === "Process") return;
    if (e.key === "Escape") {
      if (running()) { e.preventDefault(); abort(); }
      return;
    }
    if (e.key !== "Enter") return;
    if (e.metaKey || e.ctrlKey) { e.preventDefault(); sendTyped(); return; }
    if (e.altKey) return;
    if (enterSends() ? !e.shiftKey : e.shiftKey) { e.preventDefault(); sendTyped(); }
  });
  sendBtn.addEventListener("click", () => { if (running()) abort(); else sendTyped(); });
  // Ein gesperrter Knopf nimmt im echten Renderer keinen Klick an; die Prüfung hier hält dasselbe für ein Ereignis ohne Renderer fest. `clear()` selbst bleibt für Wirte unbedingt.
  newBtn.addEventListener("click", () => { if (!newBlocked()) startNew(); });
  archiveBtn?.addEventListener("click", () => { openArchive(); });

  // ── Aufbau ──────────────────────────────────────────────────────────────────────────────────────
  rootEl.toggleClass("okit-chat--input-top", composerTop);
  syncSendButton();
  drawSlots();
  rebuildLog();
  syncEmpty();

  return {
    rootEl,
    history: () => history,
    running,
    submit,
    abort,
    clear,
    draft: () => inputEl.value,
    setDraft: (text: string) => { inputEl.value = text; growInput(); },
    refresh,
    refreshHeader: () => { if (!destroyed) drawHeader(); },
    refreshComposer: () => { if (!destroyed) drawComposer(); },
    load,
    openArchive,
    loadRecord,
    destroy,
  };
}

/** Gehört in die `styles.css` des Consumers (zusammen mit `STREAM_AREA_CSS` und `COPY_BUTTON_CSS`) — das Kit injiziert kein CSS.
 *  Nur Theme-Variablen, keine harten Farben oder Größen (UI-STANDARD).
 *
 *  Der kompakte Composer (0.74.0) ist ein Höhen-`@media` am Ende: bei geringer Fensterhöhe, etwa mit offener Handy-Tastatur, liegt die Modellzeile in der unteren Zeile neben Neu und Verlauf
 *  (Senden neben der Eingabe) und die Zustandszeile ersetzt auf Mobil, solange die Antwort läuft, die Modellzeile (kein Platz reserviert). Darüber bleibt alles pixelgleich außer den Tippflächen auf Mobil. */
export const CHAT_WINDOW_CSS = `
.okit-chat { display: flex; flex-direction: column; min-height: 0; height: 100%; gap: var(--size-4-2); }
.okit-chat-top { flex: 0 0 auto; display: flex; align-items: flex-start; gap: var(--size-4-2); }
.okit-chat-top > .okit-chat-header { flex: 1 1 auto; min-width: 0; }
.okit-chat-header:empty { display: none; }
.okit-chat-top > .okit-chat-new { flex: 0 0 auto; margin-inline-start: auto; }
.okit-chat-log { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--size-4-3); }
.okit-chat-round { display: flex; flex-direction: column; gap: var(--size-4-2); user-select: text; }
.okit-chat-turn { display: flex; flex-direction: column; gap: var(--size-4-2); min-width: 0; }
.okit-chat-turn.is-user {
  flex-direction: row; align-items: flex-start; justify-content: space-between; gap: var(--size-4-2);
  padding: var(--size-4-2) var(--size-4-3); border-radius: var(--radius-m);
  background: var(--background-secondary);
  /* Zweiter Kanal neben der Fläche: in einer Seitenleiste hat sie dieselbe Farbe wie der Grund (gemessen: Kontrast 1,000:1, hell wie dunkel). Der Rand trägt die Abgrenzung allein, und
     background-modifier-border liegt im Standardtheme bei 1,18:1 (hell) und 1,17:1 (dunkel) zum Grund. Gemessen in Welle 28 (Pilot chat-rand, vier Themes, hell und dunkel, 260/300/520 px):
     text-faint gibt 2,12:1 und 2,57:1, ruhig im Bild; background-modifier-border-hover nur 1,29:1 und 1,40:1 (in Outpost hell sogar weniger als der alte Rand). */
  border: 1px solid var(--text-faint);
}
/* Dieselbe Größe wie der Antwortkörper (okit-stream-body in STREAM_AREA_CSS): vorher erbte die Frage 15 px, die Antwort setzte 13 px. */
.okit-chat-user-col { display: flex; flex-direction: column; gap: var(--size-2-1); min-width: 0; flex: 1 1 auto; }
.okit-chat-name { font-size: var(--font-ui-smaller); font-weight: var(--font-semibold); color: var(--text-muted); }
.okit-chat-text { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; font-size: var(--font-ui-small); line-height: var(--line-height-normal); }
.okit-chat-steps:empty { display: none; }
.okit-chat-actions { display: flex; gap: var(--size-4-1); }
.okit-chat-actions:empty { display: none; }
.okit-chat-note { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); font-size: var(--font-ui-small); }
.okit-chat-note:empty { display: none; }
.okit-chat-error { color: var(--text-error); }
.okit-chat-aborted, .okit-chat-hint { color: var(--text-muted); }
.okit-chat-after:empty { display: none; }
.okit-chat-composer { flex: 0 0 auto; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--size-4-2); }
/* Standardanordnung (0.74.0, ein Grid statt der Spalte): jede Zeile des Composers ist eine Gitterzeile über die ganze Breite, Neu/Verlauf links und Senden rechts teilen sich die letzte. Die Reihenfolge steht in order, nicht im DOM. */
.okit-chat-composer > * { grid-column: 1 / -1; min-width: 0; order: 1; }
.okit-chat-composer > .okit-model-bar { order: -1; }
.okit-chat-composer-extra { order: 0; }
.okit-chat-buttons-start { grid-column: 1; order: 2; }
.okit-chat-send { grid-column: 3; order: 3; }
.okit-chat-composer-extra:empty { display: none; }
.okit-chat-input { width: 100%; height: var(--okit-input-height, auto); resize: none; max-height: 12em; overflow-y: auto; }
.okit-chat-buttons-start { display: flex; align-items: center; gap: var(--size-2-2); }
.okit-chat-new svg { width: var(--icon-s); height: var(--icon-s); }
.okit-chat-new:disabled { opacity: 0.4; cursor: not-allowed; }
.okit-chat-archive svg { width: var(--icon-s); height: var(--icon-s); }
.okit-chat-archive:disabled { opacity: 0.4; cursor: not-allowed; }
.okit-chat-statusbar {
  flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: var(--size-4-2);
  font-size: var(--font-ui-small); color: var(--text-muted);
}
.okit-chat-status:empty, .okit-chat-timer:empty { display: none; }
.okit-chat-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--size-4-2); padding: var(--size-4-4); }
.okit-chat-empty.is-note { flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--size-4-2) var(--size-4-3); border: var(--border-width) solid var(--background-modifier-border); border-radius: var(--radius-m); }
.okit-chat-empty.is-note .okit-chat-empty-text { flex: 1 1 12em; min-width: 0; }
.okit-chat-empty-title { font-weight: var(--font-semibold); }
.okit-chat-empty-text { margin: 0; color: var(--text-muted); }
.okit-chat-hint { font-size: var(--font-ui-small); }
.okit-chat--input-top { flex-direction: column; }
/* Tippfläche auf Mobil: Neu und Verlauf sind 44 px groß (Obsidian setzt ein Symbolknopf dort sonst nur auf Symbolgröße plus Rand, gemessen 30 × 26). Das Symbol bleibt klein und mittig, nur der Knopf wächst. Mit :not(.okit-chat-hidden): die Regel setzt display, und mit ihrer Spezifität schlüge sie das Verbergen (0.76.0: der Verlauf-Knopf stand bei Aufbewahrung 0 am Handy sichtbar da). */
.is-mobile button.clickable-icon.okit-chat-new:not(.okit-chat-hidden), .is-mobile button.clickable-icon.okit-chat-archive:not(.okit-chat-hidden) { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); display: flex; align-items: center; justify-content: center; }
/* Kompakter Composer bei geringer Höhe. Die Höhe fragt ein @media ab (die Wurzel hat keine feste Höhe, ein Container mit Höhenabfrage bräuchte eine), die Breite ein Container auf der Wurzel; alles in einem Block, damit Neukopieren genügt. */
@media (max-height: 640px) {
  .okit-chat { container-type: inline-size; container-name: okit-chat; }
  .is-mobile .okit-chat:not(.okit-chat--input-top) { position: relative; }
  /* Die Modellzeile in die untere Zeile falten, aber nur, wo sie dort Platz hat (ab 20 em Breite, auch auf einem schmalen Handy mit Denkstufe; darunter, etwa in einer schmalen Seitenleiste, bleibt die Standardanordnung).
     Zeile eins: Eingabe und Senden. Zeile zwei: Neu, Verlauf und die Modellzeile. Senden steht neben der Eingabe, damit es nie neben Neu liegt (Fehlklick) und die Modellzeile mit Denkstufe neben Neu und Verlauf (je 44 px auf Mobil) Platz hat. */
  @container okit-chat (min-width: 20em) {
    .okit-chat-composer > .okit-chat-input { grid-column: 1 / 3; order: 1; }
    .okit-chat-composer > .okit-chat-send { grid-column: 3; order: 2; align-self: end; }
    .okit-chat-composer > .okit-chat-buttons-start { grid-column: 1; order: 3; }
    .okit-chat-composer > .okit-model-bar { grid-column: 2 / -1; order: 4; width: auto; }
    .okit-chat-composer > .okit-model-bar .okit-model-bar-row { flex-wrap: nowrap; }
    .okit-chat-composer > .okit-model-bar .okit-model-bar-select { min-width: 6em; }
    /* Der Modellname behält den Platz, die Denkstufe schrumpft auf ihr Zeichen (0.76.0, Entscheidung Johannes 2026-11-02): der Eintrag des Dropdowns beginnt mit dem Zeichen der Stufe, das geschlossene Dropdown wird
       darauf beschnitten; die aufgeklappte Liste und der Name (aria-label) tragen den vollen Stufennamen. Das Symbol davor bleibt, es sagt, wofür das Zeichen steht.
       Breite = Innenabstand + ein Zeichen (gemessen im Pilot: bei 3,2 em, genau dem Standard-Innenabstand, bleibt kein Platz und das Zeichen verschwindet ganz; mit dem Standard-Innenabstand und Platz für das Zeichen verlöre der Name 20 px und würde gekürzt). */
    .okit-chat-composer > .okit-model-bar .okit-thinking-control select { width: calc(var(--size-2-3) + var(--size-4-6) + 1.2em); min-width: 0; padding-inline: var(--size-2-3) var(--size-4-6); text-overflow: clip; }
    /* Auf Mobil reserviert die Zustandszeile hier keinen Platz mehr: sie ersetzt, solange die Antwort läuft, die Modellzeile (die Zeile ist dann gesperrt) an derselben Stelle der unteren Zeile, ohne Höhensprung
       und ohne ein anderes Element zu überdecken. Fertig, gestoppt und Fehler stehen im Gespräch selbst (Zeile, Hinweis), die Zustandszeile fehlt dann. Die Höhe der unteren Zeile ist die Tippfläche (44 px). */
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-statusbar {
      position: absolute; inset-inline-end: 0; bottom: 0; height: calc(var(--size-4-10) + var(--size-4-1)); gap: var(--size-4-2); align-items: center; pointer-events: none;
    }
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-statusbar:not(.is-live) { display: none; }
    .is-mobile .okit-chat:not(.okit-chat--input-top) .okit-chat-composer.is-live > .okit-model-bar { visibility: hidden; }
  }
}
/* Host-Abstand im Hauptbereich auf dem Handy (0.76.0, Befund der Realprobe am iPhone: 215 px leere Fläche zwischen Senden und Tastatur). Die schwebende Navigationsleiste liegt über dem unteren Rand und braucht Platz
   (--navbar-height plus die echte Safe-Area); bei offener Tastatur verkleinert Obsidian den App-Container selbst und die Leiste ist weg, dann braucht der Host nichts. Zwei Fallen: Obsidian setzt bei offener Tastatur
   die Variable --safe-area-inset-bottom auf die Tastaturhöhe (328 px, darum env() statt der Variable: es bleibt der echte Wert), und es gibt keine Tastaturklasse, nur --keyboard-height (0px, offen die Tastaturhöhe):
   die Zehn macht daraus einen Schalter (Leiste plus Safe-Area sind unter 100 px, 10 x Tastaturhöhe weit darüber, max() fängt es bei 0 ab). Mit der Host-Klasse und vier Klassen: die Regel schlägt Obsidians
   .workspace-leaf-content .view-content (max(var(--safe-area-inset-bottom), var(--size-4-8))), die bei offener Tastatur selbst 328 px ergäbe. Nur im Hauptbereich; in einer Seitenleiste deckt die Schublade die Leiste ab.
   Ungemessen: eine angedockte (nicht schwebende) Leiste, dort bleibt Obsidians Regel.
   Mindestabstand seit Welle 39 (kw39b Teil C): Obsidian legt die schwebende Leiste um --navbar-bottom-offset minus 2 px über den Rand, und der ist max(var(--safe-area-inset-bottom), var(--size-4-3))
   (gemessen im Paket 1.15.1 und im geladenen CSS der Zweitinstanz). Ohne Home-Leiste (iPhone SE, Android: Safe-Area 0) schwebt die Leiste also 10 px über dem Rand, die Reserve mit env() allein
   war 52 statt 62 px, die Fußzeile lag 10 px unter der Leiste (Pilot model-bar-hinweis, 390 x 760 und 390 x 560). Darum max(env(), --size-4-3): am iPhone mit Home-Leiste (34 px) bleibt die Reserve 86 px wie in der
   Realprobe, ohne Home-Leiste 64 px. Die Emulation setzt nur die Variable auf 34 px (body.emulate-mobile), env() bleibt dort 0: ein Pilot stellt die Variable auf env() zurück, sonst misst er ein Gerät, das es nicht gibt. */
.is-mobile.is-floating-nav .mod-root .view-content.okit-chat-host { box-sizing: border-box; padding-bottom: max(0px, calc(var(--navbar-height) + max(env(safe-area-inset-bottom), var(--size-4-3)) - 10 * var(--keyboard-height, 0px))); }
/* Beim Tippen am Telefon (W46, Realprobe 2026-12-03: über der Tastatur blieb eine Zeile Antwort): solange die Eingabe den Fokus hat, weichen Tab-Leiste des Hubs, Kopf, Modellzeile und alles im Einschub über dem Textfeld
   (Kontextzeile, Chips). Das Fenster setzt okit-chat-typing an sich und am Hub darüber und nimmt es erst nach dem Tipp wieder weg, der den Fokus genommen hat. Nur .is-phone: Desktop und Tablet bleiben, wie sie sind.
   Im Einschub bleibt stehen, was okit-chat-keep trägt oder gerade is-open ist (ein Wirt, der beim Tippen einen eigenen Knopf zum Aufklappen anbietet, settings-assistant). */
.is-phone .okit-hub-root.okit-chat-typing > .okit-hub-tabs, .is-phone .okit-hub-root.okit-chat-typing > .okit-hub-bar { display: none; }
.is-phone .okit-chat.okit-chat-typing > .okit-chat-top, .is-phone .okit-chat.okit-chat-typing > .okit-chat-composer > .okit-model-bar { display: none; }
.is-phone .okit-chat.okit-chat-typing > .okit-chat-composer > .okit-chat-composer-extra > :not(.is-open):not(.okit-chat-keep) { display: none; }
/* Ans Ende UND mit der Wurzelklasse davor: die Regeln oben setzen display auf flex, und bei gleicher Spezifität gewönne die spätere. Im Fake-DOM der Tests
   unsichtbar, im echten Renderer blieb der Verlauf unter dem Leerzustand stehen (Pilot, 2026-10-23). */
.okit-chat .okit-chat-hidden { display: none; }
`;
