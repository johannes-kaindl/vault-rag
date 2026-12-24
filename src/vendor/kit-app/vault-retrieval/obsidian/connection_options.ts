// vendored from obsidian-kit@0.167.0, src/apps/vault-retrieval/obsidian/connection_options.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { EndpointSourceResult } from "../../../kit/endpoint-source";
import { functionChoice, withFunctionChoice } from "../../../kit/llm-settings";
import { FUNCTION_SMART_APPLY } from "../core/settings_core";
import type { LlmConnectionOptions } from "../../../kit-obsidian/llm-connection";
import type { VaultRagSettings } from "../core/settings_core";
import { MODE_CHAT, MODE_SMART_APPLY, MODE_REFORMAT, PLUGIN_MODES } from "../core/request_profile";
import { REFORMAT_MAX_TOKENS } from "../core/reformat_prompts";

/** Was die Chat-Verbindung vom Plugin braucht. Ein Host-Objekt statt Einzelwerte, weil die Settings
 *  beim Laden ersetzt werden können: gelesen wird erst, wenn die Verbindung fragt. */
export interface ChatConnectionHost {
  app: LlmConnectionOptions["app"];
  pluginId: string;
  settings(): VaultRagSettings;
  save(): Promise<void>;
  lang(): "en" | "de";
  /** Nach jeder abgeschlossenen Auflösung der Verbindung, auch nach der aus Liste und Wahl im Tab. */
  onResolved?(result: EndpointSourceResult): void;
}

/** Die Optionen der Chat-Verbindung (Kit `createLlmConnection`, Welle 15) — an EINER Stelle, damit
 *  `main.ts` und die goldenen Requests (`tests/request-golden.test.ts`) dieselbe Konfiguration prüfen
 *  und nicht eine Kopie davon. Nur die Chat-Verbindung: der Embedding-Pfad bleibt bei seiner eigenen
 *  Auflösung (Index-Guard `fits`/`mismatch`, `capability: "embedding"` ist im Kit reserviert). */
export function chatConnectionOptions(h: ChatConnectionHost): LlmConnectionOptions {
  return {
    app: h.app,
    pluginId: h.pluginId,
    caller: "vault-retrieval",
    capability: "chat",
    // Zusage: Text geht nur an den gewählten Endpunkt. Fällt er aus (abgeschaltet, gelöscht, ohne Schlüssel), springt keiner ein (`strictChoice`).
    strictChoice: true,
    // Claude (native Messages-API) nur auf ausdrückliche Wahl: „Automatisch“ fragt den Manager nur nach `http`.
    transports: { anthropic: "explicit" },
    otherEndpoints: () => h.settings().embeddingEndpoints,
    mode: MODE_CHAT,
    // Der Abschnitt „Anfrage“ zeigt alle drei Modi dieses Plugins (Chat, Smart Apply, Umformen).
    modes: PLUGIN_MODES,
    // Kein `levelPicker`: die Modellzeile zeigt die Stufen seit Kit 0.73.0 immer als Dropdown, der Schalter „Stufenwahl im Chat“ im Abschnitt „Anfrage“ wäre wirkungslos.
    lang: () => h.lang(),
    ...(h.onResolved ? { onResolved: (r: EndpointSourceResult) => h.onResolved?.(r) } : {}),
    // Das Budget des Plugins je Modus: nur Smart Apply (Einstellung) und Umformen (Konstante) haben
    // eines; der Chat lässt das Kit entscheiden.
    maxTokens: (mode) => mode === MODE_SMART_APPLY ? h.settings().smartApplyMaxTokens
      : mode === MODE_REFORMAT ? REFORMAT_MAX_TOKENS : undefined,
    getSettings: () => {
      const s = h.settings();
      return { endpoints: s.chatEndpoints, choice: s.chatChoice, request: s.request };
    },
    // Erst in die Settings schreiben, dann speichern: die Endpunkt-Liste liest ihre Zeilen danach zurück.
    persist: (patch) => {
      const s = h.settings();
      if (patch.endpoints) s.chatEndpoints = patch.endpoints;
      if (patch.choice) s.chatChoice = patch.choice;
      if (patch.request) s.request = patch.request;
      return h.save();
    },
  };
}

/** Die Verbindung für Smart Apply mit eigenem Endpunkt: dieselben Listen, Schlüssel und Anfrage-Profile wie der Chat, aber eine eigene Wahl
 *  (Eintrag `smart-apply` in `functions`). Sie wird nur benutzt, solange ein Endpunkt gewählt und ein Manager da ist; sonst folgt Smart Apply der Chat-Verbindung. */
export function smartApplyConnectionOptions(h: ChatConnectionHost): LlmConnectionOptions {
  const chat = chatConnectionOptions(h);
  return {
    ...chat,
    mode: MODE_SMART_APPLY,
    getSettings: () => ({ ...chat.getSettings(), choice: functionChoice(h.settings().functions, FUNCTION_SMART_APPLY) }),
    persist: (patch) => {
      const s = h.settings();
      if (patch.endpoints) s.chatEndpoints = patch.endpoints;
      if (patch.choice) s.functions = withFunctionChoice(s.functions, FUNCTION_SMART_APPLY, patch.choice);
      if (patch.request) s.request = patch.request;
      return h.save();
    },
  };
}
