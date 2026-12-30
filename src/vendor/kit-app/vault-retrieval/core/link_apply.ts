// vendored from obsidian-kit@0.172.0, src/apps/vault-retrieval/core/link_apply.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Link in eine Nutzernotiz schreiben — atomar, ohne Fenster zwischen Lesen und Schreiben. Obsidian-frei: die Ports
// (`WritePorts` aus dem Kit-Modul block-writer) kommen aus main.ts (`obsidianWritePorts`).
//
// Vorher lasen `acceptLink` und `applyLinkNow` mit `adapter.read`, rechneten und schrieben mit `adapter.write` zurück. Zwischen
// beiden liegt ein `await`: was in dieser Zeit in der Notiz geschah (ungespeicherter Editorstand, Sync, anderes Plugin), ging
// verloren, und der Hash-Guard von `acceptLink` prüfte den Stand der Berechnung, nicht den beim Schreiben. Jetzt läuft Prüfung
// UND Rechnung in `vault.process` (liest und schreibt in einem Zug) oder, bei einer im Quellmodus offenen Notiz, auf dem Stand
// des Editors (Strg+Z wirkt, kein getipptes Zeichen geht verloren).
import type { WritePorts } from "../../../kit/block-writer";
import { editConfirmed } from "../../../kit/edit-confirmed";
import { NoteNotUtf8Error, type EditDecision, type EditFailure } from "../../../kit/note-edit";
/** Ergebnis eines Schreibversuchs in eine Notiz; die Fehlercodes sind Teil der Plugin-API (`VaultRetrievalApplyReason`). */
export type WriteResult =
  | { ok: true; content: string; changed: boolean }
  | { ok: false; reason: "unlinkable" | "block-scalar" | "not-a-list" | "frontmatter-unparseable" };

export type LinkApplyOutcome =
  | { kind: "written"; content: string }
  | { kind: "unchanged"; content: string }
  | { kind: "stale" }
  /** Der Link steht im Editor, kam aber nicht nachweislich auf die Platte. `content` ist der Text im Editor: Ein zweiter Versuch mit Hash-Guard muss gegen ihn prüfen, sonst hieße er „veraltet“. */
  | { kind: "error"; reason: "not-saved"; content: string }
  /** `not-utf8`: Obsidian liest die Datei mit Ersatzzeichen, geschrieben wird nichts. */
  | { kind: "error"; reason: EditFailure | "not-utf8" | Exclude<WriteResult, { ok: true }>["reason"] };

export interface LinkApplyInput {
  path: string;
  /** Rechnet den neuen Text (reine Funktion, `writeLinkInto` in main.ts). */
  compute: (text: string) => WriteResult;
  /** Hash des Notiztexts zur Berechnungszeit (acceptLink); `null` = kein Guard (applyLinkNow). */
  expectHash: number | null;
  hash: (text: string) => number;
  /** Wie lange nach einem Editor-Schreiben auf die Platte gewartet wird (ms); Standard 3000. Obsidian speichert den Editor erst nach rund 2 s. */
  persistWaitMs?: number;
}

type Decision = EditDecision<LinkApplyOutcome>;

function decide(input: LinkApplyInput, text: string): Decision {
  if (input.expectHash !== null && input.hash(text) !== input.expectHash) return { outcome: { kind: "stale" }, next: null };
  const r = input.compute(text);
  if (!r.ok) return { outcome: { kind: "error", reason: r.reason }, next: null };
  if (!r.changed) return { outcome: { kind: "unchanged", content: r.content }, next: null };
  return { outcome: { kind: "written", content: r.content }, next: r.content };
}

export async function applyLinkAtomic(ports: WritePorts, input: LinkApplyInput): Promise<LinkApplyOutcome> {
  const r = await editConfirmed<LinkApplyOutcome>(ports, input.path, (text) => decide(input, text), { persistWaitMs: input.persistWaitMs });
  if (r.kind === "error") return { kind: "error", reason: r.error instanceof NoteNotUtf8Error ? "not-utf8" : r.reason };
  // Auch „unverändert“ braucht die Platte: Nach einem gescheiterten Sichern trägt nur der Editor den Link.
  return (r.outcome.kind === "written" || r.outcome.kind === "unchanged") && !r.persisted ? { kind: "error", reason: "not-saved", content: r.outcome.content } : r.outcome;
}
