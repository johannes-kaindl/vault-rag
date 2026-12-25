// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/core/reformat_prompts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ChatMessage } from "../obsidian/chat_client";
import { effectivePrompt, normalizePromptOverride } from "../../../kit/prompt-override";

export type LlmFormat = "to-list" | "to-prose" | "to-table" | "to-mermaid" | "freetext";

/** Token-Deckel für Transform-Streams (Selektionen sind klein; 4096 ist reichlich). */
export const REFORMAT_MAX_TOKENS = 4096;

/** Die überschreibbaren Texte: die Grundanweisung und je eingebautem Format eine. */
export const REFORMAT_PROMPT_KEYS = ["base", "to-list", "to-prose", "to-table", "to-mermaid"] as const;
export type ReformatPromptKey = (typeof REFORMAT_PROMPT_KEYS)[number];

/** Eigene Texte des Nutzers; `""` heißt „der ausgelieferte Text gilt“ (code-kit `prompt-override`). */
export type ReformatPrompts = Record<ReformatPromptKey, string>;

/** Steht nur bei den vier Formaten, nie in der Grundanweisung: bei „Eigene Anweisung“ und eigenen Funktionen ist „übersetze ins Englische“ ein gültiger Auftrag.
 *  Anlass: „Als Tabelle“ gab zu englischem Text deutsche Spalten und Zellen zurück (diese Prompts sind deutsch und nannten keine Sprache). */
const KEEP_LANGUAGE = "Schreibe das Ergebnis in der Sprache des gegebenen Textes und übersetze nichts (englischer Text bleibt englisch); auch Spaltenköpfe und Beschriftungen, die du ergänzt, stehen in dieser Sprache.";

/** Die ausgelieferten Texte, wie sie in den Einstellungen als Platzhalter stehen. */
export const SHIPPED_REFORMAT_PROMPTS: Readonly<ReformatPrompts> = {
  base: [
    "Du bist ein Markdown-Formatierungs-Assistent.",
    "Erfinde keine Fakten, füge keine neuen Inhalte hinzu und fasse nicht zusammen — strukturiere ausschließlich den gegebenen Text um.",
  ].join(" "),
  "to-list": `Wandle den Text in eine Markdown-Aufzählungsliste um (\`- \` pro Punkt), ein Listenpunkt je Kernaussage. Hat der Text Unterebenen (eingerückte Punkte oder Aufzählungen innerhalb eines Punkts), gib jede Ebene als eingerückte Unterliste wieder (vier Leerzeichen je Ebene) und flache keine Ebene ab. ${KEEP_LANGUAGE}`,
  "to-prose": `Wandle die Stichpunkte bzw. die Liste in zusammenhängenden Fließtext um. ${KEEP_LANGUAGE}`,
  "to-table": `Wandle den Inhalt in eine Markdown-Tabelle um; leite sinnvolle Spalten aus der Struktur des Textes ab. ${KEEP_LANGUAGE}`,
  "to-mermaid": `Wandle den Inhalt in ein Mermaid-Diagramm um und gib es in einem \`\`\`mermaid-Codeblock zurück. Wähle den passenden Diagrammtyp (z.B. flowchart TD, sequenceDiagram). ${KEEP_LANGUAGE}`,
};

/** Hängt immer an der Grundanweisung und ist nicht überschreibbar: ohne diese Sätze verlöre das Ergebnis Links und Code (die Vorschau sperrte „Anwenden“) oder trüge einen Vorspann in die Notiz. */
const CONTRACT = [
  "Platzhalter der Form ZQX1QXZ stehen für geschützte Stellen (Verknüpfungen wie [[Notiz]], Einbettungen, Code): übernimm jeden Platzhalter unverändert und vollständig in den Text, ändere, übersetze oder entferne keinen und erfinde keine neuen. Schreibe Verknüpfungen nie um.",
  "Gib AUSSCHLIESSLICH das umformatierte Markdown zurück — keine Erklärung, kein einleitender Satz.",
].join(" ");

/** Die gespeicherten Texte nach dem Laden: was kein Text ist, wird `""`, ebenso ein Text, der dem ausgelieferten gleicht. */
export function readReformatPrompts(raw: unknown): ReformatPrompts {
  const stored = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const own = (key: ReformatPromptKey): string => {
    const value = stored[key];
    return typeof value === "string" ? normalizePromptOverride(value, SHIPPED_REFORMAT_PROMPTS[key]) : "";
  };
  return { base: own("base"), "to-list": own("to-list"), "to-prose": own("to-prose"), "to-table": own("to-table"), "to-mermaid": own("to-mermaid") };
}

/** Baut die [system, user]-Messages für einen LLM-Transform.
 *
 *  Beide Zweige beziehen den System-Text aus `transformPromptTemplate`, statt ihn
 *  parallel aus denselben Bausteinen erneut zusammenzusetzen — sonst koennte die Komposition
 *  hier von der Fassung in `transformPromptTemplate` abdriften, ohne dass es auffiele: der
 *  gemeldete `promptTemplate`-Hash bliebe stabil, waere aber ein Hash ueber einen Text, der so
 *  nie gesendet wurde. */
export function buildTransformMessages(format: LlmFormat, text: string, instruction?: string, prompts?: ReformatPrompts): ChatMessage[] {
  return [
    { role: "system", content: transformPromptTemplate(format, prompts, instruction ?? "") },
    { role: "user", content: text },
  ];
}

/** Der ueber Aufrufe hinweg STABILE Anteil des System-Prompts eines Transforms — fuer
 *  llm-labs `promptTemplate`. Bei `freetext` fehlt die Nutzer-Anweisung: sie wechselt je
 *  Aufruf und wuerde den Fassungs-Hash wertlos machen. `instruction` haengt sie an: fuer den
 *  gesendeten Prompt und fuer eigene Funktionen, deren Anweisung fest ist. */
export function transformPromptTemplate(format: LlmFormat, prompts?: ReformatPrompts, instruction?: string): string {
  const effective = (key: ReformatPromptKey): string => effectivePrompt(prompts?.[key], SHIPPED_REFORMAT_PROMPTS[key]);
  const own = effective("base");
  const base = `${own}${gap(own)}${CONTRACT}`;
  // Der Anfang bleibt, wie er ist (kein `trim`): LLM Lab bekommt ihn als festen Teil gemeldet.
  if (format === "freetext") return instruction === undefined ? base : `${base}${gap(base)}Befolge die Anweisung des Nutzers: ${instruction.trim()}`.trimEnd();
  const task = effective(format);
  return `${base}${gap(base + task)}${task}`;
}

/** Neben einem Text mit Zeilenumbrüchen (etwa einer eigenen Regelliste) steht ein Absatz, sonst hinge der nächste Satz an seinem letzten Listenpunkt. */
function gap(text: string): string {
  return text.includes("\n") ? "\n\n" : " ";
}
