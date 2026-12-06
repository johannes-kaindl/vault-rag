// vendored from obsidian-kit@0.131.0, src/apps/vault-retrieval/core/reindex_run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Werte rund um den Start eines Voll-Reindex (`main.ts`: `reindexPlan`, `startReindex`). Obsidian-frei, damit Aufrufer außerhalb der Kante sie lesen können. */

import type { CliRunOutcome } from "../../../kit/cli-contract";

/** Was ein Lauf tut: diese Notizen, mit diesem Embedding-Modell. */
export interface ReindexPlan {
  paths: string[];
  model: string;
}

/** `running`: ein Voll-Reindex ist unterwegs oder startet gerade. `healing`: der Nachzug fehlender Notizen läuft. `unreachable`: kein Embedding-Endpunkt antwortet. `cancelled`: abgebrochen, bevor er begann. */
export type ReindexNotStarted = "running" | "healing" | "unreachable" | "cancelled";

/** `finished` löst sich am Ende des Laufs auf und wirft nie. */
export type ReindexStart =
  | { started: true; plan: ReindexPlan; finished: Promise<void> }
  | { started: false; reason: ReindexNotStarted };

/** Wie der letzte Voll-Reindex seit dem Laden endete, in der Werteliste des CLI-Vertrags (`runs.last`); `never`, solange keiner lief. `incomplete`: durchgelaufen, aber einzelne Notizen ließen sich nicht einbetten; `failed`: abgebrochen durch einen Fehler, oder keine Notiz ließ sich einbetten. */
export type ReindexEnd = CliRunOutcome;

/** Der Zustand für Aufrufer, die den Lauf nicht selbst halten. `running`: ein Voll-Reindex startet oder läuft; `healing`: der Nachzug fehlender Notizen läuft. */
export interface ReindexState {
  running: boolean;
  healing: boolean;
  done: number;
  total: number;
  last: ReindexEnd;
}

/** Die Meldung der Oberfläche je Grund. */
export const REINDEX_NOT_STARTED = {
  running: "main.reindexAlreadyRunning",
  healing: "main.reindexBlockedByHeal",
  unreachable: "main.embeddingUnreachableIndexAborted",
  cancelled: "main.reindexCancelledBeforeStart",
} as const satisfies Record<ReindexNotStarted, string>;
