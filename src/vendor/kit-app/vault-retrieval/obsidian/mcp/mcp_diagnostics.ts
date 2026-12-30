// vendored from obsidian-kit@0.173.0, src/apps/vault-retrieval/obsidian/mcp/mcp_diagnostics.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Klartext-Diagnose für den MCP-Server (Verbindungstest + Start-Fehler). Rein, obsidian-frei —
 *  Muster wie endpoint_diagnostics.ts. */

import { t } from "../../../../kit/i18n";
import type { McpHostStartResult } from "../../../../kit-obsidian/mcp-host";

export type SelfCheckResult = "ok" | "unauthorized" | "wrong-response" | "unreachable";

/** Klassifiziert die Antwort des eigenen Loopback-Servers auf einen initialize/tools-list-Call.
 *  Arbeitet auf dem rohen Text-Body → erkennt das JSON-RPC-result in JSON *und* SSE. */
export function classifySelfCheck(input: { networkError: boolean; status: number; bodyText: string }): SelfCheckResult {
  if (input.networkError) return "unreachable";
  if (input.status === 401) return "unauthorized";
  if (input.status === 200 && /"result"\s*:/.test(input.bodyText)) return "ok";
  return "wrong-response";
}

/** Grund eines fehlgeschlagenen Server-Starts. Ein CODE, kein Text: die Meldung wird an
 *  zwei Stellen angezeigt (Notice beim Start, Settings-Statuszeile) und der Grund wird
 *  dazwischen im Plugin-Zustand gehalten — als fertiger String hätte er die Sprache zum
 *  Fehlerzeitpunkt eingefroren. `raw` ist die Node-Meldung und damit unübersetzbar. */
export type StartErrorReason =
  | { kind: "port-in-use"; port: number }
  /** Auf diesem Gerät lag schon ein Token, der Schlüsselbund gibt es gerade nicht her. */
  | { kind: "token-unreadable" }
  | { kind: "other"; raw: string | null };

/** Übersetzt die Absage des Kit-Wirts (`startMcpHost`) in den Grund. Der belegte Port ist der einzige Fall, den wir
 *  benennen können — er ist zugleich der häufigste (zweite Obsidian-Instanz, anderer Vault mit Port 8123). */
export function mapStartError(r: Exclude<McpHostStartResult, { ok: true }>): StartErrorReason {
  if (r.reason === "port-in-use") return { kind: "port-in-use", port: r.port };
  return { kind: "other", raw: r.reason === "error" ? r.message : r.reason };
}

/** Anzeigetext zu einem `StartErrorReason` — die einzige Stelle, an der aus ihm Text wird. */
export function describeStartError(reason: StartErrorReason): string {
  if (reason.kind === "port-in-use") return t("mcp.startError.portInUse", String(reason.port));
  if (reason.kind === "token-unreadable") return t("mcp.startError.tokenUnreadable");
  return reason.raw ?? t("mcp.startError.unknown");
}
