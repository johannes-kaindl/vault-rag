// vendored from obsidian-kit@0.145.0, src/apps/vault-retrieval/core/context_source.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { machineReadText } from "../../../kit/machine-read";
export interface ContextResult { text: string; sources: string[] }

/** Baut den Kontext-Block aus einer fixen Pfadliste: liest jede Notiz, kürzt anteilig aufs
 *  Budget, überspringt nicht lesbare. Die Auswahl der Pfade passiert im ContextPanel. */
export async function buildContext(
  paths: string[],
  deps: { read: (p: string) => Promise<string>; budget: number },
): Promise<ContextResult> {
  const perNote = paths.length > 0 ? Math.floor(deps.budget / paths.length) : deps.budget;
  const blocks: string[] = [];
  const sources: string[] = [];
  for (const p of paths) {
    let text: string;
    // Das Chat-Modell ist ein maschineller Leser (wie MCP `read_note`): offene Änderungsmarken liest es in abgelehnter Form, ein nicht angenommener Vorschlag steuert nichts.
    try { text = machineReadText(await deps.read(p)); } catch { continue; }
    blocks.push(`## ${p}\n${text.slice(0, perNote)}`);
    sources.push(p);
  }
  return { text: blocks.join("\n\n"), sources };   // i18n-exempt: Daten-Feld (Notiz-Auszüge fürs LLM), keine UI-Senke — Sink-Wächter matcht nur den bloßen Property-Namen "text:"
}
