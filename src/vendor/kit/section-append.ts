// vendored from obsidian-kit@0.160.0, src/pure/section-append.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Text ans Ende des Abschnitts unter einer benannten Überschrift einfügen (Welle 47, Import des pseudonymizer, Zielregel „anhängen“). Kein obsidian-Import.
// Vorlagen: vault-crews `core/action-executor.ts` `appendContent` und vault-rag `link_writer.ts` `appendSectionLink`; beide bleiben vorerst, weil vault-crews offene Änderungsmarken bewacht und vault-rag eine Zeile pflegt.
// Regeln: Überschriften zählen nur außerhalb von Code-Zäunen und des Frontmatter-Blocks. Der Abschnitt reicht bis zur nächsten Überschrift derselben oder höheren Ebene (Unterabschnitte gehören dazu);
// eingefügt wird hinter seiner letzten nicht leeren Zeile, mit je einer Leerzeile davor und danach. Fehlt die Überschrift, entsteht sie am Ende der Notiz. Das Zeilenende der Notiz bleibt.
import { listAllFences } from "./fences";
import { locateFrontmatter } from "./frontmatter";

export interface SectionAppend {
  text: string;
  /** Die Überschrift gab es nicht und wurde angelegt. */
  created: boolean;
}

/** Trennlinie (`* * *`, `- - -`, `___`): sieht wie ein Listenpunkt aus, ist keiner. */
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/** `heading` ist der Text der Überschrift, mit oder ohne führende `#` (mit `#` zählt die Ebene mit, und eine neue Überschrift entsteht auf ihr; ohne: Ebene 2). Der erste Treffer gilt.
 *  `list` (Welle 48): `block` ist eine Listenzeile und gehört in die Liste des Abschnitts selbst, nicht in einen Unterabschnitt: sie kommt ohne Leerzeile hinter den letzten Listenpunkt (samt eingerückter
 *  Folgezeilen) vor der nächsten Überschrift jeder Ebene; ohne Liste dort ans Ende dieses eigenen Teils, wie sonst.
 *  @example appendUnderHeading("## A\nx\n## B\n", "A", "y").text; // "## A\nx\n\ny\n\n## B\n" */
export function appendUnderHeading(text: string, heading: string, block: string, opts: { list?: boolean } = {}): SectionAppend {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const asked = /^(#{1,6})[ \t]+(.*)$/.exec(heading.trim());
  const name = (asked?.[2] ?? heading).trim();
  const level = asked?.[1]?.length ?? 0;
  const added = block.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s+$/, "").split(/\r?\n/);

  const plain = lines.join("\n");
  const span = plain.startsWith("---") ? locateFrontmatter(plain) : null;
  const first = span === null ? 0 : plain.slice(0, span.bodyFrom).split("\n").length - 1;
  const fenced = new Set<number>();
  for (const f of listAllFences(plain, { maxIndent: Infinity })) for (let i = f.openLine; i <= f.closeLine; i++) fenced.add(i);
  const headingAt = (i: number): RegExpExecArray | null => (i < first || fenced.has(i) ? null : HEADING.exec(lines[i] ?? ""));

  let start = -1;
  let found = 0;
  for (let i = first; i < lines.length; i++) {
    const h = headingAt(i);
    if (h !== null && (h[2] ?? "").trim() === name && (level === 0 || h[1]?.length === level)) { start = i; found = h[1]?.length ?? 0; break; }
  }
  if (start === -1) {
    const base = text.replace(/(?:\r?\n)+$/, "");
    const title = `${"#".repeat(level === 0 ? 2 : level)} ${name}`;
    return { text: [...(base === "" ? [] : [base, ""]), title, "", ...added, ""].join(eol), created: true };
  }
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const h = headingAt(i);
    if (h !== null && (opts.list === true || (h[1]?.length ?? 0) <= found)) { end = i; break; }
  }
  if (opts.list === true) {
    let last = -1;
    for (let i = start + 1; i < end; i++) if (!fenced.has(i) && !THEMATIC_BREAK.test(lines[i] ?? "") && /^[ \t]*[-*+][ \t]+/.test(lines[i] ?? "")) last = i;
    if (last !== -1) {
      let after = last + 1;
      while (after < end && /^[ \t]+\S/.test(lines[after] ?? "") && !THEMATIC_BREAK.test(lines[after] ?? "")) after++;
      return { text: [...lines.slice(0, after), ...added, ...lines.slice(after)].join(eol), created: false };
    }
  }
  let at = end;
  while (at > start + 1 && (lines[at - 1] ?? "").trim() === "") at--;
  const rest = lines.slice(end);
  return { text: [...lines.slice(0, at), "", ...added, "", ...rest].join(eol), created: false };
}
