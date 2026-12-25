// vendored from obsidian-kit@0.168.0, src/obsidian/ask-mermaid.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Fragt ein Modell bis zu dreimal nach einem Mermaid-Diagramm, das sich zeichnen lässt, mit Mermaids Meldung als Rückfrage. Den Prüfer liefert `createMermaidCheck` (`null`: hier nicht
 *  prüfbar, dann ruft der Träger das Modell einmal ohne diesen Baustein). Kein `obsidian`-Import, keine Meldung: was der Nutzer sieht, entscheidet der Träger an `invalid`.
 *
 *  Vertrag:
 *  - Vor jeder Rückfrage leert `onContentReset` die Anzeige. Eine gescheiterte Rückfrage (Überlauf, Zeitlimit) und eine leere Rückantwort verwerfen die vorhandene Antwort nicht: sie wird über
 *    `onToken` wieder gezeigt und bleibt das Ergebnis.
 *  - Der erste Aufruf, ein Abbruch (auch einer, der während der Prüfung kommt) und ein Fehler des Prüfers selbst kommen als Wurf durch. Ebenso der Fehler einer Rückfrage, solange keine Antwort
 *    mit Text vorliegt.
 *  - Am Token-Limit abgeschnitten und ungültig: keine Rückfrage, sie träfe dasselbe Limit.
 *  - `invalid` nennt den Grund der Antwort, die geliefert wird. Eine solche Antwort setzt der Träger nie selbsttätig ein. Eine leere Antwort trägt es nicht, dafür hat jeder Träger schon seine Meldung.
 *
 *  Herkunft (Welle 50): `askMermaid` in image-to-markdown `obsidian/app.ts`; zweiter Träger ist vault-retrieval (Umformatieren → Mermaid). Unterschiede zur Herkunft, für deren Umstieg: `prepare` und
 *  `raw` sind neu; nach einer leeren Rückantwort nennt `invalid` den Grund der gelieferten Antwort statt den der leeren; wirft der Prüfer in einer Rückfrage, wirft auch der Baustein (dort galt die
 *  Antwort als ungültig); ein Diagramm, das selbst drei Backticks enthält, bekommt einen längeren Zaun; ein Fehler nach lauter leeren Antworten und ein Abbruch während der Prüfung werfen; und ein offener
 *  Zaun wird nur geschlossen, wo das ihn wirklich schließt (in einem Listenpunkt endet er mit dem Punkt). */
import { askUntilValid, type TextMessage, type Verdict } from "../kit/answer-retry";
import { listFences, wrapInFence } from "../kit/fences";
import { abortError, isAbortError } from "../kit/race-abort";
import { isTruncated } from "../kit/sampling-profiles";

const INSTRUCTION = "Answer with exactly one valid ```mermaid block and nothing else.";
const MAX_RETRIES = 2;
/** So viel der ungültigen Antwort geht in die Rückfrage. */
const MAX_ECHO = 4000;

export interface AskForMermaidOptions<R extends { content: string; finishReason?: string | undefined }> {
  /** Aus `createMermaidCheck()`; der Wert ist die Quelle ohne Zaun. */
  check: (answer: string) => Promise<Verdict<string>>;
  messages: readonly TextMessage[];
  /** Ein Aufruf des Modells; wirft bei Fehler und Abbruch. */
  send: (messages: TextMessage[]) => Promise<R>;
  /** Bereitet eine Antwort auf, bevor sie geprüft und geliefert wird (Platzhalter zurücksetzen). Das Modell bekommt in der Rückfrage seine eigene Antwort; der Grund kann aber aus der
   *  aufbereiteten zitieren. */
  prepare?: ((answer: string) => string) | undefined;
  onToken?: ((text: string) => void) | undefined;
  onContentReset?: (() => void) | undefined;
  signal?: AbortSignal | undefined;
}

/** Die gelieferte Antwort: gültig genau ein `mermaid`-Block, sonst ihr Text mit `invalid`. `raw` ist der Text des Modells dazu, vor `prepare`. */
export type AskForMermaidResult<R> = R & { raw: string; invalid?: string };

/** Ein offener Zaun am Ende verschluckte in der Notiz alles Folgende. Endete er schon vorher (mit seinem Listenpunkt), öffnete eine Schlusszeile einen neuen: dann bleibt der Text, wie er ist. */
function closeLastFence(text: string): string {
  const fences = listFences(text);
  const tail = fences.at(-1);
  if (tail === undefined || tail.closed) return text;
  const marker = /^\s*(?:`{3,}|~{3,})/.exec(text.split("\n")[tail.openLine] ?? "")?.[0];
  if (marker === undefined) return text;
  const closed = `${text.trimEnd()}\n${marker}`;
  const after = listFences(closed);
  return after.length === fences.length && after.at(-1)?.closed === true ? closed : text;
}

export async function askForMermaid<R extends { content: string; finishReason?: string | undefined }>(o: AskForMermaidOptions<R>): Promise<AskForMermaidResult<R>> {
  const prepare = o.prepare ?? ((answer: string): string => answer);
  const s: { kept: R | null; fresh: boolean; reason: string; checkFailed: boolean } = { kept: null, fresh: false, reason: "", checkFailed: false };
  const ask = async (turns: TextMessage[]): Promise<{ content: string; truncated: boolean }> => {
    if (s.kept !== null) o.onContentReset?.();
    const reply = await o.send(turns);
    s.fresh = s.kept === null || prepare(reply.content).trim() !== "";
    if (s.fresh) s.kept = reply;
    else if (s.kept !== null) o.onToken?.(s.kept.content);
    return { content: reply.content, truncated: isTruncated(reply.finishReason) };
  };
  const validate = async (answer: string): Promise<Verdict<string>> => {
    try {
      const verdict = await o.check(prepare(answer));
      if (o.signal?.aborted === true) throw abortError();
      if (!verdict.ok && s.fresh) s.reason = verdict.problem;
      return verdict;
    } catch (e) {
      s.checkFailed = true;
      throw e;
    }
  };
  let source: string | null = null;
  try {
    const result = await askUntilValid(ask, validate, { messages: o.messages, instruction: INSTRUCTION, maxRetries: MAX_RETRIES, stopOnTruncated: true, maxEcho: MAX_ECHO });
    if (result.ok) source = result.value;
  } catch (e) {
    if (s.kept === null || prepare(s.kept.content).trim() === "" || s.checkFailed || o.signal?.aborted === true || isAbortError(e)) throw e;
    o.onContentReset?.();
    o.onToken?.(s.kept.content);
  }
  if (s.kept === null) throw new Error("askForMermaid: no answer");
  const raw = s.kept.content;
  if (source !== null) return { ...s.kept, content: wrapInFence("mermaid", source), raw };
  const text = prepare(raw);
  return text.trim() === "" ? { ...s.kept, content: text, raw } : { ...s.kept, content: closeLastFence(text), raw, invalid: s.reason };
}
