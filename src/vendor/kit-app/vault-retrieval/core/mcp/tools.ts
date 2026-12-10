// vendored from obsidian-kit@0.145.0, src/apps/vault-retrieval/core/mcp/tools.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Hit } from "../../../../kit/vector-index";
import { machineReadText } from "../../../../kit/machine-read";
import { RetrievalFacade } from "../retrieval_facade";

export interface HitList { hits: { path: string; score: number }[] }

/** Transport-freie Tool-Handler des MCP-Servers — register_tools.ts ist die SDK-Schale.
 *  Dünner Adapter über die geteilte RetrievalFacade: Result-Unions → JSON bzw. throw. */
export class McpTools {
  constructor(private facade: RetrievalFacade) {}

  private static toHitList(hits: Hit[]): HitList {
    return { hits: hits.map(h => ({ path: h.path, score: Math.round(h.score * 1000) / 1000 })) };
  }

  async search(a: { query: string; k?: number; min_similarity?: number }): Promise<HitList> {
    const r = await this.facade.search(a.query, { k: a.k, minSim: a.min_similarity });
    if (r.kind === "no-index") throw new Error("No index loaded — reindex in the plugin or restore from a backup.");
    if (r.kind === "offline") throw new Error("Embedding endpoint not reachable.");
    if (r.kind === "paused") throw new Error("Embedding is paused by the user — semantic search is unavailable until it is resumed in the plugin. `related` and `read_note` still work.");
    return McpTools.toHitList(r.hits);
  }

  async related(a: { path: string; k?: number; min_similarity?: number }): Promise<HitList> {
    const r = this.facade.related(a.path, { k: a.k, minSim: a.min_similarity });
    if (r.kind === "no-index") throw new Error("No index loaded — reindex in the plugin or restore from a backup.");
    if (r.kind === "not-indexed") throw new Error(`Note not in index: "${a.path}" — not indexed (exclude rule?) or not embedded yet.`);
    return McpTools.toHitList(r.hits);
  }

  async readNote(a: { path: string }): Promise<{ path: string; content: string }> {
    const r = await this.facade.readNote(a.path);
    if (r.kind === "invalid") throw new Error(r.reason);
    if (r.kind === "not-found") throw new Error(`Note not found: "${a.path}"`);
    // Ein Client ist ein maschineller Leser: offene Änderungsmarken liest er in abgelehnter Form (ein nicht angenommener Vorschlag steuert nichts). Es gibt kein Schreib-Werkzeug, das den rohen Stand bräuchte.
    return { path: a.path, content: machineReadText(r.text) };
  }
}
