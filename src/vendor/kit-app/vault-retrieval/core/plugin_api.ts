// vendored from obsidian-kit@0.145.0, src/apps/vault-retrieval/core/plugin_api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { TOOL_PROVIDER_API_VERSION } from "../../../kit/tool-provider";
import { VectorIndex } from "../../../kit/vector-index";
import { RetrievalFacade } from "./retrieval_facade";
import type { ProposeResult } from "./integrator";
import { toolDefinitions, runTool, type ApiToolDefinition, type ApiToolResult, type ToolCallOptions, type ToolsOptions } from "./tool_provider";
export type { ApiToolDefinition, ApiToolResult, ToolCallOptions, ToolsOptions, ToolConfirmPreview, ToolLang } from "./tool_provider";

/** Version des öffentlichen Vertrags. Wird bei jeder brechenden Änderung erhöht;
 *  Konsumenten prüfen sie, bevor sie sich auf die Form der Rückgaben verlassen. */
export const VAULT_RETRIEVAL_API_VERSION = 1;

export interface ApiHit {
  /** Vault-relativer Pfad der Notiz. */
  path: string;
  /** Roher Cosinus-Ähnlichkeitswert. Bewusst ungerundet — Darstellung entscheidet der Konsument. */
  score: number;
}

/** Erwartbare Zustände sind WERTE, keine Ausnahmen: ein Fremdplugin soll `ok` prüfen,
 *  nicht raten, welche Fehlerklasse ein `throw` transportiert. `reason` ist ein
 *  maschinenlesbarer Code ohne übersetzten Text — die Formulierung gehört dem Aufrufer. */
export type ApiResult =
  | { ok: true; hits: ApiHit[] }
  | { ok: false; reason: "no-index" }
  | { ok: false; reason: "offline" }
  /** Der Nutzer hat das Embedding pausiert (Entscheidung, kein Ausfall): `search` wartet nicht und fragt kein Modell. `related` bleibt verfügbar. */
  | { ok: false; reason: "paused" }
  | { ok: false; reason: "not-indexed"; path: string };

export interface ApiStatus {
  apiVersion: number;
  /** Ein Index ist geladen und benutzbar. Sagt NICHTS über die Erreichbarkeit des
   *  Embedding-Endpunkts — das ließe sich nur mit einem Netzaufruf beantworten, und `status()`
   *  macht keinen. Sagt ebenso wenig etwas über seine **Aktualität**: während eines laufenden
   *  Voll-Reindex bleibt der bisherige Index geladen und dieses Feld `true`, die Antworten
   *  stammen dann noch aus dem alten Stand. `false` heißt ausschließlich „gar kein Index da". */
  indexed: boolean;
  /** Zahl der indexierten Notizen (0 ohne Index). */
  noteCount: number;
  /** Ein Voll-Reindex laeuft gerade: `indexed` und `noteCount` beziehen sich dann noch auf den
   *  BISHERIGEN Stand, und die Antworten von `search`/`related` aendern sich, sobald der Lauf
   *  umschaltet. Qualifiziert `indexed`, widerspricht ihm nicht — waehrend des Umbaus gibt es
   *  weiterhin einen nutzbaren Index, er wird nur ersetzt.
   *
   *  Bewusst ein Boolean und KEINE Fortschrittszahl: `2900 von 6696` laedt dazu ein, eine
   *  Schwelle zu bauen („ab 80 % vertraue ich den Treffern wieder"), und ein Urteil ueber
   *  Trefferqualitaet gehoert der Quelle, nicht dem Konsumenten. Fortschritt zeigt unsere
   *  eigene Oberflaeche, er steht nicht im Vertrag.
   *
   *  Aeltere Plugin-Versionen liefern hier `undefined` — das Feld kam ohne `apiVersion`-Bump
   *  dazu, weil ein zusaetzliches Feld die Form des Vertrags nicht aendert (abgestimmt mit dem
   *  einzigen Konsumenten, koda-agent, 2026-08-30). */
  reindexing: boolean;
  /** Embedding ist pausiert (pro Rechner, alle Vaults). Synchron und netzfrei wie der Rest von `status()`. `search` antwortet dann mit `reason: "paused"`. */
  paused: boolean;
}

/** Pro Anfrage überschreibbar. `exclude` fehlt hier absichtlich: die Ausschluss-Liste
 *  ist eine Nutzergrenze aus den Einstellungen, kein Tuning-Parameter des Aufrufers. */
export interface ApiOverrides {
  k?: number;
  minSim?: number;
}

export type ApiLinkResult =
  /** `noteHash`: der Stand der Notiz, aus dem die Vorschläge gerechnet sind; an `applyLink` zurückgeben, dann schreibt es nur in diesen Stand. */
  | { ok: true; links: ApiHit[]; noteHash: number }
  | { ok: false; reason: "no-index" | "not-indexed" | "nothing-new" | "disabled" };
export type ApiApplyReason =
  | "disabled" | "excluded" | "not-found" | "unlinkable" | "block-scalar" | "not-a-list"
  | "frontmatter-unparseable" | "write-failed"
  /** Die Notiz hat sich seit `proposeLinks` geändert (nur mit `noteHash`): nichts geschrieben, neu vorschlagen. */
  | "stale";
export type ApiApplyResult = { ok: true; changed: boolean } | { ok: false; reason: ApiApplyReason };

/** Anschluss an den Integrator (main.ts). `propose` rechnet nur — es legt NICHTS in die Inbox,
 *  der Aufrufer entscheidet (Spec §8). */
export interface IntegratorPort {
  enabled(): boolean;
  propose(path: string): Promise<ProposeResult>;
  apply(path: string, target: string, noteHash?: number): Promise<ApiApplyResult>;
}

/** Vertrag, den vault-rag anderen Obsidian-Plugins als `plugin.api` anbietet.
 *  Zugriff: `app.plugins.plugins["vault-retrieval"]?.api` (defensiv lesen — das Plugin
 *  kann fehlen oder deaktiviert sein). */
export interface VaultRetrievalApi {
  readonly apiVersion: number;
  /** Version des Werkzeug-Anbieter-Vertrags (obsidian-kit `ToolProviderApi.version`, derzeit 1); der Leser des Wirts prüft sie. */
  readonly version: typeof TOOL_PROVIDER_API_VERSION;
  /** Synchron und netzfrei — gedacht für die Frage „kann ich Retrieval überhaupt anbieten?". */
  status(): ApiStatus;
  /** Freitext → semantisch ähnliche Notizen. Braucht einen erreichbaren Embedding-Endpunkt. */
  search(query: string, opts?: ApiOverrides): Promise<ApiResult>;
  /** Notizpfad → verwandte Notizen. Rein offline aus dem Index, kein Netz, auch mobil. */
  related(path: string, opts?: ApiOverrides): Promise<ApiResult>;
  /** Verlinkungs-Kandidaten fuer eine Notiz — rein aus dem Index, legt nichts in die Inbox. */
  proposeLinks(path: string): Promise<ApiLinkResult>;
  /** Schreibt EINEN Wikilink im eingestellten Modus, sofort und ohne Inbox. **Zusage des Aufrufers:** nur rufen, nachdem der Nutzer genau diesen Link bestätigt hat; wer die Methode einem Modell als
   *  Werkzeug anbietet, tut das nur als bestätigungspflichtig (`needs-confirm`). Mit `noteHash` (aus `proposeLinks`) wird nur in diesen Stand geschrieben, sonst `stale`; ohne ihn gibt es keinen Hash-Guard. */
  applyLink(path: string, target: string, opts?: { noteHash?: number }): Promise<ApiApplyResult>;
  /** Werkzeug-Anbieter (additiv, `apiVersion` bleibt 1): die LESENDEN Fähigkeiten als
   *  LLM-Werkzeug-Definitionen (`semantic_search`, `related_notes`), in der Oberflächensprache.
   *  Leer, solange kein Index geladen ist — ein Werkzeug, das nicht laufen kann, kostet nur Kontext.
   *  Synchron und netzfrei wie `status()`. */
  tools(opts?: ToolsOptions): ApiToolDefinition[];
  /** Führt eines dieser Werkzeuge aus. Wirft nie: Fehler und erwartbare Zustände sind Werte
   *  (`{ok:false, reason, message}`), auch ein unbekanntes Werkzeug oder unbrauchbare Argumente. `content`/`message` sind Text fürs Modell in `opts.lang` (Rückfall: Oberflächensprache). */
  executeTool(name: string, args: Record<string, unknown>, opts?: ToolCallOptions): Promise<ApiToolResult>;
}

/** Dünner Adapter über die geteilte RetrievalFacade — dasselbe Muster wie `mcp/tools.ts`.
 *  Bewusst NICHT die Facade selbst: die trägt zusätzlich readNote/embedQuery/searchVector
 *  (Dateizugriff und Vektor-Interna, beides ausdrücklich kein Teil des externen Vertrags)
 *  und ist unser internes Refactoring-Objekt. */
export function createVaultRetrievalApi(
  facade: RetrievalFacade,
  getIndex: () => VectorIndex | null,
  isReindexing: () => boolean,
  integrator: IntegratorPort,
  isPaused: () => boolean = () => false,
): VaultRetrievalApi {
  const api: VaultRetrievalApi = {
    apiVersion: VAULT_RETRIEVAL_API_VERSION,
    version: TOOL_PROVIDER_API_VERSION,

    status() {
      const index = getIndex();
      return {
        apiVersion: VAULT_RETRIEVAL_API_VERSION,
        indexed: index !== null,
        noteCount: index ? index.paths.length : 0,
        // Bei JEDEM Aufruf frisch gelesen, nie beim Bauen der API eingefroren: der Zustand beim
        // Plugin-Start ist nie „Reindex laeuft", ein eingefrorener Wert bliebe also ewig false.
        reindexing: isReindexing(),
        paused: isPaused(),
      };
    },

    async search(query, opts) {
      return toApiResult(await facade.search(query, pick(opts)));
    },

    async related(path, opts) {
      return toApiResult(facade.related(path, pick(opts)));
    },

    async proposeLinks(path) {
      if (!integrator.enabled()) return { ok: false, reason: "disabled" };
      const r = await integrator.propose(path);
      if (r.kind === "proposal") return { ok: true, links: r.proposal.links.map(l => ({ path: l.path, score: l.score })), noteHash: r.proposal.noteHash };
      return { ok: false, reason: r.kind };
    },

    async applyLink(path, target, opts) {
      if (!integrator.enabled()) return { ok: false, reason: "disabled" };
      return integrator.apply(path, target, opts?.noteHash);
    },

    tools(opts) {
      return getIndex() === null ? [] : toolDefinitions(opts);
    },

    executeTool(name, args, opts) {
      // Nur der Werkzeugweg fragt die Facade nach der Ursache von `not-indexed` (Dateizugriff hinter dem Path-Guard); `api.related` bleibt ohne.
      return runTool(name, args, { search: (q, o) => api.search(q, o), related: (p, o) => api.related(p, o), notIndexedCause: (p) => facade.notIndexedCause(p) }, opts);
    },
  };
  return api;
}

/** Nur k/minSim durchreichen. Ein Fremdplugin darf uns kein `exclude` unterschieben —
 *  ohne diese Filterung würde ein zusätzliches Feld im Objekt bis zum Retriever durchlaufen. */
function pick(opts?: ApiOverrides): { k?: number; minSim?: number } {
  return { k: opts?.k, minSim: opts?.minSim };
}

type FacadeResult =
  | { kind: "hits"; hits: ApiHit[] }
  | { kind: "no-index" }
  | { kind: "offline" }
  | { kind: "paused" }
  | { kind: "not-indexed"; path: string };

/** Interne Unions (Compile-Zeit) → laufzeit-lesbarer Diskriminator.
 *  Ein Fremdplugin kann unsere Typen nicht importieren; `ok` muss man anfassen können. */
function toApiResult(r: FacadeResult): ApiResult {
  switch (r.kind) {
    case "hits": return { ok: true, hits: r.hits.map(h => ({ path: h.path, score: h.score })) };
    case "not-indexed": return { ok: false, reason: "not-indexed", path: r.path };
    case "offline": return { ok: false, reason: "offline" };
    case "paused": return { ok: false, reason: "paused" };
    case "no-index": return { ok: false, reason: "no-index" };
  }
}
