// vendored from obsidian-kit@0.173.0, src/apps/vault-retrieval/obsidian/cli_actions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Aktionen des Plugins am Obsidian-CLI (Vertrag: code-kit `cli-contract`, angemeldet über obsidian-kit `registerCliActions`).
 *
 *  Die Handler übersetzen nur: Parameter hinein, `CliOutcome` heraus. Gelesen wird über die Plugin-API v1 (`related`, `search`, `status`),
 *  geschaltet über denselben `EmbeddingPause`-Kern wie Befehl, Statusleiste und Einstellungen, neu indiziert über dieselbe Lauf-Sperre. Obsidian-frei: der Zugriff auf das
 *  laufende Plugin kommt als {@link CliHost} herein (verdrahtet in `main.ts`).
 *
 *  Die Texte sind Englisch und laufen nicht durch `t()`: sie lesen Skripte und Agenten. Keine Antwort trägt eine Endpunkt-Adresse,
 *  ein Token oder Notizinhalt. */

import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliCount, cliLimit, cliNumberParam, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { errorMessage } from "../../../kit/error-message";
import { EmbeddingPauseStorageError, type EmbeddingPause } from "../core/embedding_pause";
import type { VaultRetrievalResult, VaultRetrievalApi } from "../../../kit/vault-retrieval-source";
import type { ReindexPlan, ReindexStart, ReindexState } from "../core/reindex_run";

const LIMIT_DEFAULT = 10;
const LIMIT_MAX = 100;

/** Was die Aktionen vom laufenden Plugin brauchen. Alles als Getter oder Aufruf: Index, Warteschlange und Modell wechseln zur Laufzeit. */
export interface CliHost {
  api: Pick<VaultRetrievalApi, "status" | "search" | "related">;
  pause: Pick<EmbeddingPause, "plan" | "setPaused" | "isHeld">;
  /** Pfad der aktiven Notiz (nur Markdown), sonst null. */
  activeNotePath(): string | null;
  /** Die eingestellte Mindestähnlichkeit: gilt, wenn der Aufruf keine nennt. */
  minSimilarity(): number;
  /** Notizen in der Warteschlange liegengebliebener Einbettungen. */
  queuedNotes(): number;
  indexDelta(): { embedded: number; total: number; healthy: boolean; emptyCount: number; stampGap: { kind: "none" } | { kind: "some"; unstamped: number } | { kind: "no-stamps" } };
  mcpRunning(): boolean;
  embeddingModel(): string;
  indexFolder(): string;
  /** Der Voll-Reindex: dieselben Methoden wie Befehl und Knopf (`reindexPlan`, `startReindex`, Abbruch). */
  reindex: {
    plan(): ReindexPlan;
    start(): Promise<ReindexStart>;
    /** `false`: es lief keiner. Den Nachzug fehlender Notizen bricht das nicht ab. */
    cancel(): boolean;
    state(): ReindexState;
  };
}

type Refusal = Extract<VaultRetrievalResult, { ok: false }>;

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

const LIMIT = cliLimit("notes", { fallback: LIMIT_DEFAULT, max: LIMIT_MAX });

function limitOf(call: CliCall): number {
  return LIMIT.read(call.values);
}

function minSimilarityOf(host: CliHost, call: CliCall): number {
  return cliNumberParam(call.values, "min-similarity", { fallback: host.minSimilarity(), min: -1, max: 1 });
}

function hitsOutcome(result: VaultRetrievalResult, about: string, data: Record<string, unknown>): CliOutcome {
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
  LIMIT.param,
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
      const minSim = minSimilarityOf(host, call);
      const named = call.target?.kind === "file" ? call.target.file.path : null;
      const note = named ?? host.activeNotePath();
      if (note === null) throw usage("no note is open: name one with path= or file=");
      const result = await host.api.related(note, { k: limit, minSim });
      return hitsOutcome(result, `related to ${note}${named === null ? " (the active note)" : ""}`, {
        note, active_note: named === null, limit, min_similarity: minSim,
      });
    },
  };
}

function search(host: CliHost): CliAction {
  return {
    name: "search",
    description: "Semantic search over the index. Sends the query to the embedding endpoint and gives up if it has not answered after 30 seconds.",
    writes: false,
    params: [{ name: "query", value: "<text>", required: true, description: "What to search for." }, ...LIST_PARAMS],
    run: async (call) => {
      const query = (call.values["query"] ?? "").trim();
      if (query === "") throw usage("query is empty");
      const limit = limitOf(call);
      const minSim = minSimilarityOf(host, call);
      let result: VaultRetrievalResult;
      try {
        result = await host.api.search(query, { k: limit, minSim });
      } catch (e) {
        // Der Fehlertext kann die Adresse des Endpunkts tragen: er bleibt in der Konsole.
        console.error("[vault-retrieval] CLI search failed:", errorMessage(e));
        throw new CliActionError("failed", "the search failed; the developer console has the details");
      }
      return hitsOutcome(result, `in the index for the query "${query}"`, { query, limit, min_similarity: minSim });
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
  /** Welche Pfade ausgeschlossen bleiben, bestätigt nur die Person, in der App. */
  const checkConfirmed = (): void => {
    if (!paused && host.pause.isHeld()) throw new CliActionError("refused", "the excluded paths were lost, and nobody has confirmed the current ones yet", "Check the excluded paths in the settings of the plugin, then resume embedding in Obsidian.");
  };
  return {
    name: paused ? "pause" : "resume",
    description: paused
      ? "Hold every embedding request. The pause applies to this machine and all vaults on it, and survives a restart."
      : "Lift the embedding pause (this machine, all vaults). Notes that queued up are then embedded: this calls the embedding endpoint and updates the index.",
    writes: true,
    dryRun: true,
    stateOnly: true,
    // Das Fortsetzen schreibt im Aufruf nur die Marke, gibt aber Arbeit frei, die im Index-Ordner schreibt: die Kit-Hilfe nennt den Ort in der Antwort.
    ...(paused ? {} : { writesTo: { description: "The index folder of the plugin settings: queued notes are embedded and a full reindex that was waiting goes on.", state: "index_folder" } }),
    preview: () => { checkConfirmed(); return answer(host.pause.plan(paused).changes, true); },
    run: () => {
      checkConfirmed();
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

const modelName = (model: string) => cliStateText(model) || "the configured embedding model";

function alreadyRunning(): CliActionError {
  return new CliActionError("refused", "a full reindex is already running",
    "vault-retrieval:status shows how far it is; vault-retrieval:reindex-cancel stops it.");
}

function healing(): CliActionError {
  return new CliActionError("refused", "missing notes are being added to the index right now", "Try again when that is done.");
}

function pausedRefusal(): CliActionError {
  return new CliActionError("refused", "embedding is paused on this machine, so a run would only wait", "Run vault-retrieval:resume first.");
}

/** Was einen Voll-Reindex jetzt verhindert, ohne Netz festzustellen; Probelauf und echter Lauf fragen dasselbe. */
function checkReindexPossible(host: CliHost): void {
  const state = host.reindex.state();
  if (state.running) throw alreadyRunning();
  if (state.healing) throw healing();
  if (host.api.status().paused) throw pausedRefusal();
}

function reindexOutcome(plan: ReindexPlan, verb: "Would start" | "Started"): CliOutcome {
  const n = plan.paths.length;
  return {
    summary: n === 0
      ? "There is no note to index."
      : `${verb} a full reindex: ${cliCount(n, "note")} embedded again with ${modelName(plan.model)}, the index files are overwritten.`,
    effect: n === 0 ? "unchanged" : "started",
    data: { notes: n, model: cliStateText(plan.model) },
  };
}

function notStarted(reason: Extract<ReindexStart, { started: false }>["reason"]): CliActionError {
  switch (reason) {
    case "running":
      return alreadyRunning();
    case "healing":
      return healing();
    case "unreachable":
      return new CliActionError("failed", "the embedding endpoint did not answer, or none is set up",
        "Check the embedding endpoint in the settings of the plugin.", { effect: "unchanged" });
    case "cancelled":
      return new CliActionError("refused", "the run was cancelled before it began");
  }
}

function reindex(host: CliHost): CliAction {
  return {
    name: "reindex",
    description: "Rebuild the whole index: every note is embedded again and the index files are overwritten. Answers as soon as the run has started; "
      + "the status command shows reindexing, reindex_done, reindex_total and last_reindex. Search answers from the old index until the run ends; "
      + "while the embedding model is unchanged, intermediate states are written to disk during the run. Refused while embedding is paused, "
      + "while a full reindex runs and while missing notes are being added. If the endpoint stops answering during the run, the notes that failed keep their previous entry "
      + "and are queued for a later try; where that entry cannot be kept (changed embedding model, index not readable) nothing is written and the previous index stays. "
      + "Status then shows last_reindex incomplete, or failed if no note could be embedded. A run started here never asks and never writes over notes it could not replace; "
      + "to write such a rebuild anyway, run \"Reindex vault\" in Obsidian, which then asks.",
    writes: true,
    dryRun: true,
    confirm: "overwrite",
    writesTo: { description: "The index folder of the plugin settings; a run that writes the index also keeps a backup in the plugin folder.", state: "index_folder" },
    runs: { state: "reindexing", cancel: "reindex-cancel", last: "last_reindex" },
    preview: () => {
      checkReindexPossible(host);
      return reindexOutcome(host.reindex.plan(), "Would start");
    },
    run: async () => {
      checkReindexPossible(host);
      const planned = host.reindex.plan();
      if (planned.paths.length === 0) return reindexOutcome(planned, "Started");
      let start: ReindexStart;
      try {
        start = await host.reindex.start();
      } catch (e) {
        console.error("[vault-retrieval] CLI reindex failed:", errorMessage(e));
        throw new CliActionError("failed", "the reindex could not be started; the developer console has the details");
      }
      if (!start.started) throw notStarted(start.reason);
      return reindexOutcome(start.plan, "Started");
    },
  };
}

function reindexCancel(host: CliHost): CliAction {
  const answer = (running: boolean, dry: boolean): CliOutcome => {
    const { done, total } = host.reindex.state();
    return {
      summary: !running
        ? "No full reindex is running."
        : `${dry ? "Would ask" : "Asked"} the running full reindex to stop (${done} of ${total} notes done); it ends at the next group boundary.`,
      effect: running ? "changed" : "unchanged",
      data: running ? { done, total } : {},
    };
  };
  return {
    name: "reindex-cancel",
    description: "Stop a running full reindex. It takes effect at the next group boundary: a request already sent is waited for (it has no deadline of its own); "
      + "while embedding is paused it ends the waiting run at once. Afterwards the index holds the new rows computed so far and the old rows for the rest; "
      + "if the index on disk was built with another embedding model or cannot be read, nothing is written, the old index stays and the new rows are lost. "
      + "Adding missing notes is not stopped by this.",
    writes: true,
    dryRun: true,
    stateOnly: true,
    preview: () => answer(host.reindex.state().running, true),
    run: () => {
      const before = answer(host.reindex.state().running, false);
      return host.reindex.cancel() ? before : answer(false, false);
    },
  };
}

/** Der Zustand für `vault-retrieval:status`: nur kurze Werte, keine Netzprüfung, kein Modellaufruf. */
function stateOf(host: CliHost): Record<string, unknown> {
  const status = host.api.status();
  const delta = host.indexDelta();
  const run = host.reindex.state();
  return {
    indexed: status.indexed,
    note_count: status.noteCount,
    // Nur der Voll-Reindex: anders als `status().reindexing` der Plugin-API, das auch beim Nachzug wahr ist. Ein Aufrufer erkennt daran das Ende seines Laufs.
    reindexing: run.running,
    reindex_done: run.done,
    reindex_total: run.total,
    last_reindex: run.last,
    paused: status.paused,
    queued_notes: host.queuedNotes(),
    notes_covered: delta.embedded,
    notes_in_vault: delta.total,
    notes_empty: delta.emptyCount,
    index_healthy: delta.healthy,
    unstamped_rows: delta.stampGap.kind === "some" ? delta.stampGap.unstamped : 0,
    index_without_stamps: delta.stampGap.kind === "no-stamps",
    mcp_running: host.mcpRunning(),
    embedding_model: cliStateText(host.embeddingModel()),
    index_folder: cliStateText(host.indexFolder()),
  };
}

/** Beschreibungen und Zustand für `registerCliActions(plugin, actions, { state })`. */
export function cliBinding(host: CliHost): { actions: CliAction[]; state: () => Record<string, unknown> } {
  return {
    actions: [related(host), search(host), pauseSwitch(host, true), pauseSwitch(host, false), reindex(host), reindexCancel(host)],
    state: () => stateOf(host),
  };
}
