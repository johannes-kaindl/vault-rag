// vendored from obsidian-kit@0.170.0, src/apps/vault-retrieval/core/plugin_api.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { TOOL_PROVIDER_API_VERSION } from "../../../kit/tool-provider";
import {
  VAULT_RETRIEVAL_API_VERSION, type VaultRetrievalApi, type VaultRetrievalApplyResult, type VaultRetrievalHit, type VaultRetrievalOverrides, type VaultRetrievalResult,
} from "../../../kit/vault-retrieval-source";
import { VectorIndex } from "../../../kit/vector-index";
import { RetrievalFacade } from "./retrieval_facade";
import type { ProposeResult } from "./integrator";
import { createRetrievalToolProvider, type StructurePort } from "./tool_provider";
export type { ProviderToolDef as ApiToolDefinition, ProviderResult as ApiToolResult, ProviderCallOptions as ToolCallOptions, ProviderConfirmPreview as ToolConfirmPreview, ToolLang } from "../../../kit/tool-provider";

/** Anschluss an den Integrator (main.ts). `propose` rechnet nur — es legt NICHTS in die Inbox,
 *  der Aufrufer entscheidet (Spec §8). */
export interface IntegratorPort {
  enabled(): boolean;
  propose(path: string): Promise<ProposeResult>;
  apply(path: string, target: string, noteHash?: number): Promise<VaultRetrievalApplyResult>;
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
  structure?: StructurePort,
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

    tools: (opts) => provider.tools(opts),
    executeTool: (name, args, opts) => provider.executeTool(name, args, opts),
  };
  // Nur der Werkzeugweg fragt die Facade nach der Ursache von `not-indexed` (Dateizugriff hinter dem Path-Guard); `api.related` bleibt ohne.
  const provider = createRetrievalToolProvider(
    { search: (q, o) => api.search(q, o), related: (p, o) => api.related(p, o), notIndexedCause: (p) => facade.notIndexedCause(p), ...(structure ? { structure } : {}) },
    () => getIndex() !== null,
  );
  return api;
}

/** Nur k/minSim durchreichen. Ein Fremdplugin darf uns kein `exclude` unterschieben —
 *  ohne diese Filterung würde ein zusätzliches Feld im Objekt bis zum Retriever durchlaufen. */
function pick(opts?: VaultRetrievalOverrides): { k?: number; minSim?: number } {
  return { k: opts?.k, minSim: opts?.minSim };
}

type FacadeResult =
  | { kind: "hits"; hits: VaultRetrievalHit[] }
  | { kind: "no-index" }
  | { kind: "offline" }
  | { kind: "paused" }
  | { kind: "wrong-model" }
  | { kind: "not-indexed"; path: string };

/** Interne Unions (Compile-Zeit) → laufzeit-lesbarer Diskriminator.
 *  Ein Fremdplugin kann unsere Typen nicht importieren; `ok` muss man anfassen können. */
function toApiResult(r: FacadeResult): VaultRetrievalResult {
  switch (r.kind) {
    case "hits": return { ok: true, hits: r.hits.map(h => ({ path: h.path, score: h.score })) };
    case "not-indexed": return { ok: false, reason: "not-indexed", path: r.path };
    // Ältere Abnehmer kennen nur die vier Gründe: ein neuer läse sich dort als „keine Treffer“. Deshalb `offline`; Klartext geben Suche, MCP und CLI selbst.
    case "wrong-model":
    case "offline": return { ok: false, reason: "offline" };
    case "paused": return { ok: false, reason: "paused" };
    case "no-index": return { ok: false, reason: "no-index" };
  }
}
