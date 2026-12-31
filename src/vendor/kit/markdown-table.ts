// vendored from code-kit@0.153.0, src/ts/pure/markdown-table.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Text that stands in a Markdown table cell: what is written around it and what is done to it.
 *
 *  Two different jobs that five local versions did under one name, measured 2026-10-18:
 *
 *  - {@link escapeTableCell} / {@link renderMarkdownTable} — **lossless**. A cell is the caller's own content (a table being
 *    reformatted, an export): the only thing that must change is a `|`, which would split the cell in two and give the row more
 *    columns than the head. Links, code, entities stay. Taken from health-vitals `src/core/serialize.ts` (`escapeCell`,
 *    `toMarkdownTable`) and vault-rag `src/reformat_mechanical.ts` (`escapeCell`, `renderTable`), which hold the same lines (health-vitals says it took them from vault-rag).
 *  - {@link neutralizeCellText} — **lossy, for foreign text** (a payee, a purpose line from a bank): control characters and line
 *    breaks become one space, `[`, `]` and `` ` `` are removed, `<` and `>` become entities, and the pipe is escaped. Taken from
 *    finance-ledger `core/notes/wikilinks.ts` (`anzeigeSicher`, with the pipe only `forTable`), `dimensionNotes.ts` and
 *    `mandatNotes.ts` (`tabellenText`, both identical to it).
 *
 *  Why the second removes brackets instead of escaping them: text from outside must not be able to *become* anything — a
 *  `[[wikilink]]` or an embed `![[file]]` that points at a note of the user's, a `[text](url)` link, a code span. Escaping would
 *  keep the characters and, in Obsidian's source view and in anything that does not read the backslash, show them; removing them
 *  leaves nothing to interpret. The price is a name with a bracket in it losing it; on ordinary names the result is unchanged
 *  (the finance-ledger comment says the same of its Python original, which wrote names raw). `&` is left alone, so a text
 *  that already says `&lt;` still says `&lt;`.
 *
 *  What neither does, as none of the five did: a `\` in front of a `|` (`a\|b` becomes `a\\|b`, which a GFM reader may take as an
 *  escaped backslash and a column split); a line break in {@link escapeTableCell}'s input (the caller keeps cells to one line);
 *  zero-width and bidirectional-override characters (`U+200B`, `U+202E` are format characters, not control characters, and pass
 *  {@link neutralizeCellText}); `#tag` in a cell, which Obsidian reads as a tag. A caller that has to defend against those does
 *  it before or after; this module keeps the behaviour all five agreed on.
 *
 *  Since Welle 48 also the way back: {@link parseMarkdownTable} and the two reshapings on it.
 *
 *  Pure, no I/O; linear in the length of the text (the parser up to {@link MAX_TABLE_CELLS}). */

import { quietMarks } from "./quiet-text";

/** Escapes the one character that breaks a table row: `|` becomes `\|`. Everything else stays as it is. */
export function escapeTableCell(cell: string): string {
  return cell.replace(/\|/g, "\\|");
}

export interface NeutralizeOptions {
  /** Default `true`: escape `|` as `\|` (the text goes into a table cell). `false`: leave it (the text goes into prose or a list). */
  escapePipe?: boolean;
}

/** Foreign text made safe to put into a table cell (or, with `escapePipe: false`, into a line of prose): runs of control
 *  characters (`\p{Cc}`, which includes `\n`, `\r`, `\t`, NUL and DEL) and the Unicode line and paragraph separators become ONE
 *  space, `[`, `]` and `` ` `` are removed, `<` becomes `&lt;`, `>` becomes `&gt;`, `|` becomes `\|`, and the result goes
 *  through `quietMarks` (`quiet-text`), which may add an invisible U+2060. Not idempotent on the pipe: a
 *  second pass escapes the backslash's pipe again, so call it once, on the raw text. */
export function neutralizeCellText(text: string, options: NeutralizeOptions = {}): string {
  const safe = text
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .replace(/[[\]`]/g, "")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return quietMarks(options.escapePipe === false ? safe : safe.replace(/\|/g, "\\|"));
}

/** A Markdown table: the head line, a `| --- |` line with one `---` per head cell, and one line per row. Every cell goes through
 *  {@link escapeTableCell}. Rows are not padded or cut to the width of the head, and no column alignment is written; no
 *  columns give `|  |` lines. The text of a cell is the caller's: foreign text goes through {@link neutralizeCellText} first. */
export function renderMarkdownTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]): string => `| ${cells.map(escapeTableCell).join(" | ")} |`;
  const separator = `| ${headers.map(() => "---").join(" | ")} |`;
  return [line(headers), separator, ...rows.map(line)].join("\n");
}

/** Above this many cells (rows × widest row, padding included) {@link parseMarkdownTable} answers `null`: padding a ragged table is the
 *  one step whose size is not bounded by the length of the input (one very wide row and very many short ones). */
export const MAX_TABLE_CELLS = 200_000;

/** Splits at every `|` with no `\` directly in front (no lookbehind: older iOS web views do not parse it). */
function splitAtPipes(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && s[s.length - 2] !== "\\") s = s.slice(0, -1);
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "|" && (i === 0 || s[i - 1] !== "\\")) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out.map((c) => c.trim().replace(/\\\|/g, "|"));
}

const DELIMITER_CELL = /^:?-{1,}:?$/;

/** The counterpart of {@link renderMarkdownTable}: the head row and the data rows (without the delimiter line), cells trimmed, `\|` read back
 *  as `|`, short rows padded to the widest. `null` when the text is not a table with a delimiter line, or is larger than
 *  {@link MAX_TABLE_CELLS}. Every non-blank line must hold a `|`. Alignment is not kept. Origin (Welle 48, E22 and C13): vault-rag
 *  `reformat_mechanical` `parseTable`. */
export function parseMarkdownTable(markdown: string): string[][] | null {
  const lines = markdown.trim().split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length < 2 || !lines.every((l) => l.includes("|"))) return null;
  const rows = lines.map(splitAtPipes);
  const delimiter = rows[1] ?? [];
  if (delimiter.length === 0 || !delimiter.every((c) => DELIMITER_CELL.test(c.replace(/\s/g, "")))) return null;
  const matrix = [rows[0] ?? [], ...rows.slice(2)];
  const width = matrix.reduce((w, r) => Math.max(w, r.length), 0);
  if (width * matrix.length > MAX_TABLE_CELLS) return null;
  return matrix.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
}

/** A Markdown table with rows and columns swapped; `null` as {@link parseMarkdownTable}. */
export function transposeMarkdownTable(markdown: string): string | null {
  const m = parseMarkdownTable(markdown);
  if (!m) return null;
  const transposed = (m[0] ?? []).map((_, c) => m.map((row) => row[c] ?? ""));
  return renderMarkdownTable(transposed[0] ?? [], transposed.slice(1));
}

/** One list item per data row with `**head:** value` pairs joined by ` · `; `null` as {@link parseMarkdownTable} and for a table without
 *  data rows. A `|` in a value stays as it is: behind a `-` it is prose, not a column. */
export function markdownTableToList(markdown: string): string | null {
  const m = parseMarkdownTable(markdown);
  if (!m) return null;
  const [head = [], ...body] = m;
  if (body.length === 0) return null;
  return body.map((row) => "- " + head.map((h, i) => `**${h}:** ${row[i] ?? ""}`).join(" · ")).join("\n");
}
