/** Die Werte rund um den Start eines Voll-Reindex (`main.ts`: `reindexPlan`, `startReindex`). Obsidian-frei, damit Aufrufer außerhalb der Kante sie lesen können. */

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

/** Die Meldung der Oberfläche je Grund. */
export const REINDEX_NOT_STARTED = {
  running: "main.reindexAlreadyRunning",
  healing: "main.reindexBlockedByHeal",
  unreachable: "main.embeddingUnreachableIndexAborted",
  cancelled: "main.reindexCancelledBeforeStart",
} as const satisfies Record<ReindexNotStarted, string>;
