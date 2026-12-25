// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/core/reformat_progress.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { isTruncated } from "../../../kit/sampling-profiles";
import { formatElapsed } from "../../../kit/elapsed";
import { t } from "../../../kit/i18n";

/** Ab wann der Kaltstart-Hinweis eingeblendet wird. Vorher wuerde er eine schnelle
 *  Antwort unnoetig mit einer Sorge belasten, die es gar nicht gibt. */
export const COLD_START_HINT_AFTER_MS = 5000;

/**
 * Wartetext fuer die Vorschau, solange noch kein Token eingetroffen ist.
 *
 * Bewusst ohne Diagnose: der OpenAI-kompatible Endpunkt sagt uns nicht, ob das Modell
 * gerade geladen wird oder nur nachdenkt — wir sehen ausschliesslich "noch keine Bytes".
 * Ein "Modell wird geladen" waere geraten und bei einem laengst geladenen, nur langsamen
 * Modell schlicht falsch. Angezeigt wird daher nur, DASS gewartet wird und WIE LANGE
 * schon; die mitlaufende Sekundenzahl ist das eigentliche Signal, dass die Oberflaeche
 * lebt und kein Haenger vorliegt.
 */
export function waitingMessage(elapsedMs: number): string {
  const head = t("reformatPreview.waiting", formatElapsed(elapsedMs));
  return elapsedMs >= COLD_START_HINT_AFTER_MS ? `${head}\n${t("reformatPreview.coldStart")}` : head;
}

/**
 * Uebersetzt das `finish_reason` des Servers in einen Anzeige-Schluessel — oder null,
 * wenn es nichts zu melden gibt.
 *
 * Nur `"length"` ist ein Befund: die Antwort lief ins Token-Budget und bricht mitten im
 * Text ab. Sie bleibt trotzdem anwendbar (abgeschnitten ist nicht automatisch kaputt) —
 * der Hinweis erklaert nur, warum das Ergebnis kuerzer ist als erwartet, statt den Nutzer
 * die Ursache beim Modell suchen zu lassen.
 *
 * Rueckgabe ist bewusst ein Schluessel und kein Text: entstuende der Text hier, laege
 * zwischen Erzeugung und Anzeige keine Literalstelle mehr, die der i18n-Sink-Guard sehen
 * koennte (AGENTS.md, „i18n Teil 3").
 */
export function truncationKey(finishReason?: string): string | null {
  return isTruncated(finishReason) ? "reformatPreview.truncated" : null;
}

/**
 * Darf ein LLM-Ergebnis ohne Vorschau eingesetzt werden (Einstellung „Vorschau“ aus)?
 *
 * Nur ein vollständiges: nicht abgeschnitten (`finish_reason` ungleich `length`), von der Link-Zählung nicht
 * beanstandet (`blocked`), kein Diagramm, das sich nicht zeichnen lässt (`invalid`), und nicht leer. In jedem anderen Fall öffnet sich die Vorschau trotz ausgeschalteter
 * Einstellung, denn ein Textstumpf oder ein Ergebnis ohne die Links der Auswahl würde die Auswahl sonst still ersetzen.
 */
export function canApplyWithoutReview(out: { text: string; finishReason?: string; blocked?: string; invalid?: string }): boolean {
  return out.blocked === undefined && out.invalid === undefined && truncationKey(out.finishReason) === null && out.text.trim().length > 0;
}
