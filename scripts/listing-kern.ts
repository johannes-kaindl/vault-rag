/**
 * Reine Teile des Aufnahme-Treibers `listing.ts` (ohne Obsidian, ohne Netz), damit `tests/listing-kern.test.ts` sie und die Beispielnotizen prüfen kann.
 */

/** Die Frage für Bild 2 und den Clip: Weder „forget“ noch „books“ steht in einem Titel oder in einer Beispielnotiz (Test), Obsidians Wortsuche findet damit nichts. */
export const SUCHFRAGE = "why do I forget books";
/** Ersatzfragen, die der Messlauf mitmisst; dieselbe Regel wie für `SUCHFRAGE`. */
export const ERSATZFRAGEN = ["why do books slip my mind", "forgetting every book"];
/** Eine dieser Notizen muss oben stehen, sonst zeigt das Bild keine Suche nach Bedeutung. */
export const OBEN = ["Spaced repetition", "Reading workflow", "Recall practice"];

export const EMBEDDING_MODELL = "qwen3-embedding:8b";

/** Ein Zustand, den der Treiber nicht versteht: ein Fehler im Treiber, kein schlechtes Ergebnis. Der Lauf bricht ab und schreibt `html` weg. */
export class ErkennungsFehler extends Error {
  constructor(was: string, readonly html: string) {
    super(`Erkennung schlug fehl: ${was}`);
    this.name = "ErkennungsFehler";
  }
}

export interface Notiz { name: string; text: string }

const woerter = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Obsidians Wortsuche ohne Operatoren: eine Notiz passt, wenn jedes Wort der Frage in Name oder Text vorkommt (auch als Teil eines Worts). */
export function wortsucheFindet(notizen: readonly Notiz[], frage: string): string[] {
  return notizen.filter((n) => woerter(frage).every((w) => `${n.name}\n${n.text}`.toLowerCase().includes(w))).map((n) => n.name);
}

/** Wörter der Frage, die als ganzes Wort in einem Titel stehen. */
export function titelWoerter(titel: readonly string[], frage: string): string[] {
  const alle = new Set(titel.flatMap(woerter));
  return woerter(frage).filter((w) => alle.has(w));
}

/** `null`, wenn die Rangfolge taugt; sonst der Grund. */
export function rangUrteil(namen: readonly string[]): string | null {
  if (namen.length < 3) return `nur ${namen.length} Treffer`;
  return OBEN.includes(namen[0] as string) ? null : `oben steht „${namen[0]}“ statt einer von ${OBEN.join(", ")}`;
}

/** Antwort von Ollamas `/api/tags`: ist das Modell da? */
export function ollamaHat(tags: unknown, modell: string): boolean {
  const modelle = (tags as { models?: { name?: string }[] } | null)?.models;
  return Array.isArray(modelle) && modelle.some((m) => m.name === modell);
}

/** Aus `lms ps --json`: geladene Sprachmodelle außer `eigenes`. */
export function fremdeModelle(ps: string, eigenes: string): string[] {
  return (JSON.parse(ps) as { identifier: string; type?: string }[]).filter((m) => m.type !== "embedding" && m.identifier !== eigenes).map((m) => m.identifier);
}

/**
 * Wartet, bis `stand` sich `ruheMs` lang nicht ändert; das Plugin schreibt nach dem Abschalten noch in seinen Indexordner. `false`, wenn nach
 * `fristMs` noch geschrieben wird.
 */
export async function bisRuhig(stand: () => string, { ruheMs = 2000, fristMs = 30_000, schrittMs = 250 } = {}): Promise<boolean> {
  const ende = Date.now() + fristMs;
  let zuletzt = stand();
  let seit = Date.now();
  while (Date.now() < ende) {
    await new Promise((r) => setTimeout(r, schrittMs));
    const jetzt = stand();
    if (jetzt !== zuletzt) { zuletzt = jetzt; seit = Date.now(); }
    else if (Date.now() - seit >= ruheMs) return true;
  }
  return false;
}
