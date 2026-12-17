// vendored from obsidian-kit@0.159.2, src/pure/chat-round.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Anfrage einer Chat-Runde aus dem Verlauf: `[system, …frühere Runden, Frage]`.
 *
 *  Welche früheren Runden dazugehören, entscheidet der Aufrufer (code-kit `historyForModel` liefert nur abgeschlossene Runden plus die laufende Frage am Ende); hier
 *  fallen nur die Rollen weg, die ein Chat ohne Werkzeuge nicht kennt (`tool` und andere). Frühere Runden tragen nur Frage und Antwort, nie erneut den Kontext: der
 *  aktuelle geht einmal mit, je nach `contextAt` im System-Prompt oder vor der Frage.
 *
 *  Herkunft (Welle 48, E30): settings-assistant `core/chat-ask.ts` (Kontext vor der Frage) und vault-retrieval `core/chat_ask.ts` (Kontext im System-Prompt); beide
 *  Stellen bleiben als Option erhalten. Leere Teile werden beim Zusammensetzen ausgelassen (kein führender Leerabsatz ohne Kontext). */
export interface ChatRoundHistoryMessage { role: string; content: string }
export interface ChatRoundMessage { role: "system" | "user" | "assistant"; content: string }

export interface ChatRoundOptions {
  system: string;
  context?: string;
  /** Wohin der Kontext geht. Vorgabe `"system"`. */
  contextAt?: "system" | "question";
}

/** Die laufende Frage: der letzte Eintrag des Verlaufs. Wirft, wenn der Verlauf leer ist oder nicht mit einer Frage endet. Vor dem Laden des Kontexts rufen. */
export function chatRoundQuestion(history: readonly ChatRoundHistoryMessage[]): string {
  const last = history[history.length - 1];
  if (last === undefined || last.role !== "user") throw new Error("chat round: the history does not end with a question");
  return last.content;
}

export function chatRoundMessages(history: readonly ChatRoundHistoryMessage[], opts: ChatRoundOptions): ChatRoundMessage[] {
  const question = chatRoundQuestion(history);
  const context = opts.context ?? "";
  const atQuestion = opts.contextAt === "question";
  const join = (a: string, b: string): string => [a, b].filter(Boolean).join("\n\n");
  const earlier: ChatRoundMessage[] = [];
  for (const m of history.slice(0, -1)) if (m.role === "user" || m.role === "assistant") earlier.push({ role: m.role, content: m.content });
  return [
    { role: "system", content: atQuestion ? opts.system : join(opts.system, context) },
    ...earlier,
    { role: "user", content: atQuestion ? join(context, question) : question },
  ];
}
