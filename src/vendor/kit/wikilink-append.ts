// vendored from obsidian-kit@0.170.0, src/pure/wikilink-append.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einen Wikilink idempotent an eine Notiz hängen: an eine Frontmatter-Liste oder an die Liste unter einer Überschrift. Kein obsidian-Import; das Schreiben (atomar) gehört dem Aufrufer.
// Herkunft: App `vault-retrieval` `core/link_writer.ts` (gehoben Welle 48, E21). Aufgebaut auf `appendFrontmatterListItem` (`frontmatter-patch`) und `appendUnderHeading` (`section-append`).
// Fehler der Vorlage beim Abschnitt, die damit entfallen: eine `##`-Zeile in einem Code-Zaun galt als Überschrift, und jede Zeile mit `#` am Anfang (auch ein `#tag`) beendete den Abschnitt.
import { wikilinkOf } from "./frontmatter";
import { appendFrontmatterListItem, type FrontmatterListAppendResult } from "./frontmatter-patch";
import { appendUnderHeading } from "./section-append";
import { escapeRegExp } from "./regexp-escape";

export type WikilinkAppendResult = FrontmatterListAppendResult | { ok: false; reason: "unlinkable" };

/** Steht in `text` schon ein Link auf `path`: voller Pfad ohne `.md` oder nackter Dateiname, jeweils auch mit `#Überschrift` und `|Alias`, mit oder ohne `.md`, ohne Rücksicht auf Groß-/Kleinschreibung (so löst Obsidian auf). Ein gleichnamiger Pfad in einem anderen Ordner
 *  zählt beim nackten Namen mit (dann wird nichts angehängt). */
export function containsWikilink(text: string, path: string): boolean {
  const target = path.replace(/\.md$/i, "");
  const alts = [...new Set([target, target.split("/").pop() ?? target])].map(escapeRegExp).join("|");
  return new RegExp(`\\[\\[(?:${alts})(?:\\.md)?(?:#[^\\]|]*)?(?:\\|[^\\]]*)?\\]\\]`, "i").test(text);
}

/** Hängt `[[path|Name]]` an die Liste `field`; steht er darin schon, bleibt der Text unberührt. */
export function appendWikilinkToList(text: string, field: string, path: string): WikilinkAppendResult {
  const link = wikilinkOf(path, { alias: true });
  if (link === null) return { ok: false, reason: "unlinkable" };
  return appendFrontmatterListItem(text, field, link, (item) => containsWikilink(item, path));
}

/** Hängt `- [[path|Name]]` unter `## heading` (fehlt sie, entsteht sie am Ende); steht irgendwo in der Notiz schon ein Link auf `path`, bleibt der Text unberührt. */
export function appendWikilinkToSection(text: string, heading: string, path: string): WikilinkAppendResult {
  const link = wikilinkOf(path, { alias: true });
  if (link === null) return { ok: false, reason: "unlinkable" };
  if (containsWikilink(text, path)) return { ok: true, content: text, changed: false };
  return { ok: true, changed: true, content: appendUnderHeading(text, `## ${heading}`, `- ${link}`, { list: true }).text };
}
