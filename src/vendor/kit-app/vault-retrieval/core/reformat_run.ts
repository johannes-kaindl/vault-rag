// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/core/reformat_run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { askForMermaid, type AskForMermaidOptions } from "../../../kit-obsidian/ask-mermaid";
import type { TextMessage } from "../../../kit/answer-retry";
import { t } from "../../../kit/i18n";
import { integrityProblem, type Masked } from "../../../kit/protect-markup";

/** Eine Antwort des Modells, noch mit den Platzhaltern der geschützten Stellen. */
export interface ReformatReply { content: string; finishReason?: string }

export interface ReformatOutcome {
  text: string;
  finishReason?: string;
  /** Fertiger Text: „Anwenden“ ist gesperrt, weil Links oder Code verloren gingen. */
  blocked?: string;
  /** Fertiger Text: Mermaid kann das Diagramm nicht zeichnen. Anwenden darf nur der Nutzer selbst. */
  invalid?: string;
}

export interface ReformatRun {
  /** Die Auswahl, wie sie in der Notiz steht. */
  original: string;
  restore: Masked["restore"];
  messages: readonly TextMessage[];
  /** Ein Aufruf des Modells; wirft bei Fehler und Abbruch. */
  send: (messages: TextMessage[]) => Promise<ReformatReply>;
  /** Nur bei „Mermaid-Diagramm“, und nur wenn sich hier prüfen lässt (`createMermaidCheck`). */
  check: AskForMermaidOptions<ReformatReply>["check"] | null;
  onToken: (text: string) => void;
  onContentReset: () => void;
  signal: AbortSignal;
}

/** Ein Umformatier-Lauf bis zum fertigen Text. Mit `check` fragt er bis zu dreimal (`askForMermaid`). Geprüft wird das Diagramm mit zurückgesetzten Stellen, denn so landet es in der Notiz: `A[ZQX0QXZ]` ist lesbar,
 *  `A[[[Notiz]]]` nicht. Die Zählung der Links und Platzhalter läuft über die Antwort, die geliefert wird, nicht über eine verworfene Runde. */
export async function runReformat(o: ReformatRun): Promise<ReformatOutcome> {
  const reply: ReformatReply & { raw?: string; invalid?: string } = o.check === null
    ? await o.send([...o.messages])
    : await askForMermaid({
        check: o.check, messages: o.messages, send: o.send, prepare: (answer) => o.restore(answer).text,
        onToken: o.onToken, onContentReset: o.onContentReset, signal: o.signal,
      });
  const back = o.restore(reply.raw ?? reply.content);
  const text = o.check === null ? back.text : reply.content;
  const problem = integrityProblem(o.original, text, back.lost, back.duplicated);
  return {
    text,
    ...(reply.finishReason === undefined ? {} : { finishReason: reply.finishReason }),
    ...(problem === null ? {} : { blocked: t("reformatPreview.linksChanged", problem.missing, problem.added, problem.lost, problem.duplicated) }),
    ...(reply.invalid === undefined ? {} : { invalid: t("reformatPreview.mermaidInvalid", reply.invalid) }),
  };
}
