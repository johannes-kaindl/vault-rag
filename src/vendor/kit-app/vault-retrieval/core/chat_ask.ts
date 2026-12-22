// vendored from obsidian-kit@0.161.1, src/apps/vault-retrieval/core/chat_ask.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { chatRoundMessages, chatRoundQuestion, type ChatRoundMessage } from "../../../kit/chat-round";
import type { ContextResult } from "./context_source";
import { isRecord } from "../../../kit/is-record";

/** Was für eine Frage tatsächlich als Kontext mitging: die Notizen, die nach dem Kürzen aufs Budget in den Prompt kamen. Ein `type`-Alias, kein
 *  `interface`: nur so ist die Form ohne Umwandlung als `JsonValue` (Meta einer Kit-Antwort) ablegbar. */
export type ChatSent = { sources: string[] };

/** Eine Nachricht des Verlaufs, wie das Kit sie ans Modell gibt (`historyForModel`). Strukturell ein `ChatModelMessage`. */
export interface HistoryMessage { role: string; content: string }
export interface AskDeps {
  /** Liest die Notizen der Pfade und kürzt sie aufs Budget. Wirft, wenn der Kontext nicht zu laden ist. */
  assemble: (paths: string[]) => Promise<ContextResult>;
  /** `hasContext`: gehen nach dem Kürzen aufs Budget wirklich Notizen mit? Danach richtet sich der Default-Prompt. */
  systemPreamble: (hasContext: boolean) => string;
}

export interface PreparedAsk {
  /** `[system(Prompt + Kontext), …frühere Runden, Frage]`. */
  messages: ChatRoundMessage[];
  /** Der Prompt-Anteil ohne Kontext: derselbe Text wie in `system`, fürs llm-lab-Tracing (`trace.promptTemplate`). */
  preamble: string;
  sent: ChatSent;
}

/** Baut die Anfrage einer Runde (`chatRoundMessages`, Kontext im System-Prompt). Wirft, wenn der Kontext nicht zu laden ist (der Aufrufer macht daraus die Fehlerzeile der Runde). */
export async function prepareChatAsk(history: readonly HistoryMessage[], paths: string[], deps: AskDeps): Promise<PreparedAsk> {
  chatRoundQuestion(history); // vor dem Laden des Kontexts: ein Verlauf ohne Frage liest keine Notiz
  const ctx = await deps.assemble(paths);
  // Einmal gebunden statt zweimal aufgerufen: `preamble` (Tracing) ist strukturell dasselbe wie das, was in `system` gesendet wird.
  const preamble = deps.systemPreamble(ctx.sources.length > 0);
  return { messages: chatRoundMessages(history, { system: preamble, context: ctx.text }), preamble, sent: { sources: ctx.sources } };
}

/** Liest die Quellen einer Antwort aus ihrem Meta zurück; jede andere Form ist `null` (das Meta ist `JsonValue`, nicht typisiert). */
export function sentFromMeta(meta: unknown): ChatSent | null {
  if (!isRecord(meta)) return null;
  const sources = meta.sources;
  if (!Array.isArray(sources) || !sources.every((s): s is string => typeof s === "string")) return null;
  return { sources };
}
