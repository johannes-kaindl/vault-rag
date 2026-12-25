// vendored from obsidian-kit@0.168.0, src/pure/koda-handoff-source.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Öffentlicher Vertrag „In Koda weiterreden“ (Plugin-API von `koda-agent`): EINE Quelle für Anbieter (koda-agent) und Abnehmer (Fach-Chats).
 *  Der Abnehmer übergibt nur den Gesprächstext, nie Einstellungen. Koda legt ihn in das Eingabefeld: **nichts wird gesendet**, bevor der Nutzer selbst abschickt,
 *  und Koda nennt vorher, welches Modell und welcher Endpunkt gelten. Der Fach-Chat bleibt beim Fachplugin. */

export const KODA_PLUGIN_ID = "koda-agent";
/** Wird bei jeder brechenden Änderung erhöht. */
export const KODA_HANDOFF_API_VERSION = 1;
/** Obergrenze des übergebenen Textes; von vorn gekürzt (der Schluss eines Gesprächs zählt). */
export const HANDOFF_MAX_CHARS = 20_000;

export interface KodaHandoffInput {
  /** Name des übergebenden Plugins, wie der Nutzer ihn kennt. */
  from: string;
  text: string;
  /** Notizen (vault-relativ), aus denen das Gespräch schöpft: sie zählen in Koda für den Ordner-Ausschluss des LLM Lab. `[]` heißt: keine.
   *  Fehlt das Feld, weiß Koda es nicht und meldet dieses Gespräch nicht ans Lab. */
  paths?: string[];
}

export type KodaHandoffResult = { ok: true } | { ok: false; reason: "empty" | "unavailable" };

export interface KodaHandoffApi {
  readonly apiVersion: number;
  openChat(input: KodaHandoffInput): Promise<KodaHandoffResult>;
}

export function isKodaHandoffApi(x: unknown): x is KodaHandoffApi {
  const api = x as { apiVersion?: unknown; openChat?: unknown } | null | undefined;
  return api?.apiVersion === KODA_HANDOFF_API_VERSION && typeof api.openChat === "function";
}

export interface HandoffMessage {
  role: "user" | "assistant";
  content: string;
}

/** Gesprächstext für die Übergabe: je Nachricht eine Rollenzeile; leere Nachrichten entfallen; über `HANDOFF_MAX_CHARS` wird der Anfang weggelassen. */
export function formatHandoffTranscript(messages: readonly HandoffMessage[], labels: { user: string; assistant: string }): string {
  const text = messages
    .filter((m) => m.content.trim() !== "")
    .map((m) => `**${m.role === "user" ? labels.user : labels.assistant}:** ${m.content.trim()}`)
    .join("\n\n");
  return text.length <= HANDOFF_MAX_CHARS ? text : `[…]\n${text.slice(text.length - HANDOFF_MAX_CHARS)}`;
}
