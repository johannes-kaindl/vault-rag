/** Die Aktionen des Plugins am Obsidian-CLI (Vertrag: code-kit `cli-contract`, angemeldet über obsidian-kit `registerCliActions`).
 *
 *  Die Handler übersetzen nur: Parameter hinein, `CliOutcome` heraus. Gelesen wird über die Plugin-API v1 (`related`, `search`, `status`),
 *  geschaltet über denselben `EmbeddingPause`-Kern wie Befehl, Statusleiste und Einstellungen. Obsidian-frei: der Zugriff auf das
 *  laufende Plugin kommt als {@link CliHost} herein (verdrahtet in `main.ts`).
 *
 *  Die Texte sind Englisch und laufen nicht durch `t()`: sie lesen Skripte und Agenten. Keine Antwort trägt eine Endpunkt-Adresse,
 *  ein Token oder Notizinhalt. */

import type { CliAction, CliCall } from "./vendor/kit-obsidian/cli-actions";
import { CliActionError, type CliOutcome } from "./vendor/kit/cli-contract";
import { errorMessage } from "./vendor/kit/error-message";
import { parseNumeric } from "./vendor/kit/num";
import { EmbeddingPauseStorageError, type EmbeddingPause } from "./embedding_pause";
import type { ApiResult, VaultRetrievalApi } from "./plugin_api";

const LIMIT_DEFAULT = 10;
const LIMIT_MAX = 100;
const STATE_TEXT_MAX = 200;

/** Was die Aktionen vom laufenden Plugin brauchen. Alles als Getter oder Aufruf: Index, Warteschlange und Modell wechseln zur Laufzeit. */
export interface CliHost {
  api: Pick<VaultRetrievalApi, "status" | "search" | "related">;
  pause: Pick<EmbeddingPause, "plan" | "setPaused">;
  /** Pfad der aktiven Notiz (nur Markdown), sonst null. */
  activeNotePath(): string | null;
  /** Die eingestellte Mindestähnlichkeit: gilt, wenn der Aufruf keine nennt. */
  minSimilarity(): number;
  /** Notizen in der Warteschlange liegengebliebener Einbettungen. */
  queuedNotes(): number;
  indexDelta(): { embedded: number; total: number; healthy: boolean; emptyCount: number; stampGap: { kind: "none" } | { kind: "some"; unstamped: number } | { kind: "no-stamps" } };
  mcpRunning(): boolean;
  embeddingModel(): string;
}

type Refusal = Extract<ApiResult, { ok: false }>;

/** Jeder `reason` der Plugin-API hat genau einen Code des Vertrags. Ein neuer `reason` lässt diese Funktion nicht mehr kompilieren. */
function refusal(r: Refusal): CliActionError {
  switch (r.reason) {
    case "no-index":
      return new CliActionError("refused", "there is no index yet",
        "Run \"Reindex vault\" from Obsidian's command palette; it needs a reachable embedding endpoint.");
    case "paused":
      return new CliActionError("refused", "embedding is paused on this machine, so no query is sent",
        "Run vault-retrieval:resume first.");
    case "offline":
      return new CliActionError("failed", "the embedding endpoint did not answer, or none is set up",
        "Check the embedding endpoint in the settings of the plugin.");
    case "not-indexed":
      return new CliActionError("refused", `${r.path} is not in the index`,
        "A note without text or under an excluded folder is never indexed; otherwise run \"Complete index (missing notes)\" in Obsidian.");
  }
}

function usage(message: string): CliActionError {
  return new CliActionError("usage", message);
}

function limitOf(call: CliCall): number {
  const raw = call.values["limit"];
  if (raw === undefined) return LIMIT_DEFAULT;
  const n = parseNumeric(raw);
  if (n === null || !Number.isInteger(n) || n < 1 || n > LIMIT_MAX) throw usage(`limit takes a whole number from 1 to ${LIMIT_MAX}`);
  return n;
}

function minSimilarityOf(call: CliCall): number | undefined {
  const raw = call.values["min-similarity"];
  if (raw === undefined) return undefined;
  const n = parseNumeric(raw);
  if (n === null || n < -1 || n > 1) throw usage("min-similarity takes a number from -1 to 1");
  return n;
}

function hitsOutcome(result: ApiResult, about: string, data: Record<string, unknown>): CliOutcome {
  if (!result.ok) throw refusal(result);
  const n = result.hits.length;
  return {
    summary: `${n} note${n === 1 ? "" : "s"} ${about}.`,
    details: result.hits.map((h) => `${h.score.toFixed(3)}  ${h.path}`),
    effect: "none",
    data: { ...data, hits: result.hits.map((h) => ({ path: h.path, similarity: h.score })) },
  };
}

const LIST_PARAMS = [
  { name: "limit", value: "<n>", description: `At most this many notes (1 to ${LIMIT_MAX}, default ${LIMIT_DEFAULT}).` },
  { name: "min-similarity", value: "<number>", description: "Lowest cosine similarity to include (-1 to 1; default: the plugin setting)." },
];

function related(host: CliHost): CliAction {
  return {
    name: "related",
    description: "List the notes related to a note, from the local index (no network). Without path= or file= it takes the active note.",
    writes: false,
    scope: ["path", "file"],
    params: LIST_PARAMS,
    run: async (call) => {
      const limit = limitOf(call);
      const minSim = minSimilarityOf(call);
      const named = call.target?.kind === "file" ? call.target.file.path : null;
      const note = named ?? host.activeNotePath();
      if (note === null) throw usage("no note is open: name one with path= or file=");
      const result = await host.api.related(note, { k: limit, ...(minSim === undefined ? {} : { minSim }) });
      return hitsOutcome(result, `related to ${note}${named === null ? " (the active note)" : ""}`, {
        note, active_note: named === null, limit, min_similarity: minSim ?? host.minSimilarity(),
      });
    },
  };
}

function search(host: CliHost): CliAction {
  return {
    name: "search",
    description: "Semantic search over the index. Sends the query to the embedding endpoint and waits for its answer; that request has no deadline of its own.",
    writes: false,
    params: [{ name: "query", value: "<text>", required: true, description: "What to search for." }, ...LIST_PARAMS],
    run: async (call) => {
      const query = (call.values["query"] ?? "").trim();
      if (query === "") throw usage("query is empty");
      const limit = limitOf(call);
      const minSim = minSimilarityOf(call);
      let result: ApiResult;
      try {
        result = await host.api.search(query, { k: limit, ...(minSim === undefined ? {} : { minSim }) });
      } catch (e) {
        // Der Fehlertext kann die Adresse des Endpunkts tragen: er bleibt in der Konsole.
        console.error("[vault-retrieval] CLI search failed:", errorMessage(e));
        throw new CliActionError("failed", "the search failed; the developer console has the details");
      }
      return hitsOutcome(result, `in the index for the query "${query}"`, { query, limit, min_similarity: minSim ?? host.minSimilarity() });
    },
  };
}

function pauseSwitch(host: CliHost, paused: boolean): CliAction {
  const answer = (changes: boolean, dry: boolean): CliOutcome => {
    const queued = paused ? null : host.queuedNotes();
    const state = paused ? "paused" : "not paused";
    const followUp = !paused && changes && queued !== null && queued > 0
      ? ` ${queued} queued note${queued === 1 ? "" : "s"} ${dry ? "would then be" : "will now be"} embedded.` : "";
    const summary = !changes
      ? `Embedding is already ${state} on this machine.`
      : `${dry ? (paused ? "Would pause" : "Would resume") : (paused ? "Paused" : "Resumed")} embedding on this machine (all vaults).${followUp}`;
    return {
      summary,
      effect: changes ? "changed" : "unchanged",
      data: { paused, was_paused: changes ? !paused : paused, ...(queued === null ? {} : { queued_notes: queued }) },
    };
  };
  return {
    name: paused ? "pause" : "resume",
    description: paused
      ? "Hold every embedding request. The pause applies to this machine and all vaults on it, and survives a restart."
      : "Lift the embedding pause (this machine, all vaults). Notes that queued up are then embedded: this calls the embedding endpoint and updates the index.",
    writes: true,
    dryRun: true,
    stateOnly: true,
    preview: () => answer(host.pause.plan(paused).changes, true),
    run: () => {
      const plan = host.pause.plan(paused);
      // Vor dem Schalten gebaut: das Fortsetzen leert die Warteschlange sofort.
      const done = answer(plan.changes, false);
      if (!plan.changes) return done;
      try {
        host.pause.setPaused(plan.paused);
      } catch (e) {
        if (!(e instanceof EmbeddingPauseStorageError)) throw e;
        throw new CliActionError("failed", "the pause could not be stored on this machine", "The browser storage of Obsidian is locked or full.", { effect: "unchanged" });
      }
      return done;
    },
  };
}

function oneLineShort(text: string): string {
  return Array.from(text.replace(/\s+/g, " ").trim()).slice(0, STATE_TEXT_MAX).join("");
}

/** Der Zustand für `vault-retrieval:status`: nur kurze Werte, keine Netzprüfung, kein Modellaufruf. */
function stateOf(host: CliHost): Record<string, unknown> {
  const status = host.api.status();
  const delta = host.indexDelta();
  return {
    indexed: status.indexed,
    note_count: status.noteCount,
    reindexing: status.reindexing,
    paused: status.paused,
    queued_notes: host.queuedNotes(),
    notes_covered: delta.embedded,
    notes_in_vault: delta.total,
    notes_empty: delta.emptyCount,
    index_healthy: delta.healthy,
    unstamped_rows: delta.stampGap.kind === "some" ? delta.stampGap.unstamped : 0,
    index_without_stamps: delta.stampGap.kind === "no-stamps",
    mcp_running: host.mcpRunning(),
    embedding_model: oneLineShort(host.embeddingModel()),
  };
}

/** Beschreibungen und Zustand für `registerCliActions(plugin, actions, { state })`. */
export function cliBinding(host: CliHost): { actions: CliAction[]; state: () => Record<string, unknown> } {
  return {
    actions: [related(host), search(host), pauseSwitch(host, true), pauseSwitch(host, false)],
    state: () => stateOf(host),
  };
}
