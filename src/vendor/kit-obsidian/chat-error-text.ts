// vendored from obsidian-kit@0.168.0, src/obsidian/chat-error-text.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Gescheiterte Chat-Anfrage → ein Satz für den Nutzer (W47 E9), eine reine Funktion über `ChatResult`. Kein Import aus `obsidian`; liegt hier, weil die Sätze in
 *  `chat-window-strings` wohnen (`CHAT_WINDOW_STRINGS_EN/DE`, `resolveChatWindowStrings`).
 *
 *  Bestes Exemplar vault-retrieval `core/chat_error.ts` (nutzt die Kit-Texte schon); `chat-window` nutzt dieselben Hilfen. Weitere Träger: koda-agent `core/llm/chat-error.ts`
 *  (nur deutsch, eigene Überlauf-Regex neben `kind: "overflow"`), lingotuner `core/llm/errors.ts`, image-to-markdown `obsidian/llm-call.ts`, vault-crews `core/local-llm-client.ts`.
 *  Angeglichen ohne Grund zur Abweichung: die Frist steht als `timeoutSeconds` im Ergebnis (statt Rückrechnen je App); die Server-Begründung wird wie das Netz-Detail geschwärzt.
 *  `no-endpoint` gehört nicht zu `ChatResult`: den Satz nennt der Aufrufer (`managerErrorText` in `llm-connection-strings`). */
import { errorMessageFromText } from "../kit/error_body";
import { redactText, SECRET_REDACT_RULES } from "../kit/redact";
import { capText } from "../kit/text-clip";
import { resolveChatWindowStrings, type ChatWindowStrings } from "./chat-window-strings";
import type { ChatErrorKind } from "./chat-client";

/** Die gelesenen Felder; der Fehlerzweig von `ChatResult` passt ohne Umbau. */
export interface ChatFailureFacts {
  kind: ChatErrorKind | "deadline";
  detail?: string;
  status?: number;
  body?: string;
  timeoutSeconds?: number;
}

const MAX_REASON = 200;

/** Erst schwärzen, dann kürzen: die Grenze schnitte sonst ein Token mittendurch, und den Rest erkennt kein Muster mehr. */
function clean(text: string): string {
  return capText(redactText(text, [...SECRET_REDACT_RULES]).text.replace(/\s+/g, " ").trim(), MAX_REASON);
}

/** Die Begründung des Servers einer HTTP-Antwort: Feld-Kaskade über `body`, sonst `detail`; `""` ohne Verwertbares. */
export function serverReason(r: { body?: string; detail?: string }): string {
  const body = r.body?.trim() ?? "";
  const fromBody = body !== "" ? (errorMessageFromText(body) ?? body) : "";
  return clean(fromBody !== "" ? fromBody : (r.detail ?? ""));
}

/** Das Detail eines Netzfehlers, `""` ohne Verwertbares. */
export function networkReason(r: { detail?: string }): string {
  return clean(r.detail ?? "");
}

/** Die Frist aus einem `detail` der Form „no data for 600s“ (Ergebnisse ohne `timeoutSeconds`). */
export function secondsFromDetail(detail: string | undefined): number | undefined {
  const m = /(\d+(?:\.\d+)?)\s*s\b/.exec(detail ?? "");
  return m?.[1] !== undefined ? Number(m[1]) : undefined;
}

export function chatErrorText(failure: ChatFailureFacts, strings: ChatWindowStrings = resolveChatWindowStrings()): string {
  switch (failure.kind) {
    case "aborted": return strings.abortedLine;
    case "timeout":
    case "deadline": {
      const s = failure.timeoutSeconds ?? secondsFromDetail(failure.detail);
      return strings.errTimeout(s === undefined ? undefined : Math.max(1, Math.round(s)));
    }
    case "network": {
      const reason = networkReason(failure);
      return reason === "" ? strings.errNetwork : strings.errNetworkDetail(strings.errNetwork, reason);
    }
    case "http": {
      const text = strings.errHttp(failure.status);
      const reason = serverReason(failure);
      return reason === "" ? text : strings.errServer(text, reason);
    }
    case "overflow": return strings.errOverflow;
    case "truncated": return strings.errTruncated;
    default: return strings.errGeneric;
  }
}
