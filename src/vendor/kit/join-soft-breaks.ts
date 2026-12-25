// vendored from code-kit@0.146.0, src/ts/pure/join-soft-breaks.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// New in code-kit (Welle 48, E22): `removeLineBreaks` of vault-rag `core/reformat_mechanical.ts`, the better of two copies: the block-start
// markers came from obsidian-transmute `core/presets/remove-newlines.ts`, which applies them as one regex without state and therefore joins
// lines between two fences. This one reads line by line and knows the fence state. THE RESULT IS WRITTEN INTO A NOTE.
//
// Two differences from the original, only in running time: a paragraph is collected in pieces and joined once (the original trimmed the
// growing line again for every line, quadratic on a long paragraph), and the hard break is read with `endsWith` (the pattern ` {2,}$` is
// quadratic on a long run of blanks). Linear.

// A line that starts like this is not pulled to the one in front, and takes no following line.
const BLOCK_START = /^ {0,3}(?:#{1,6}\s|>|[-*+]\s|\d+[.)]\s|\||```|~~~|\$\$|([-*_])\1{2,}\s*$)/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const INDENTED = /^(?: {4}|\t)/;
// The line under a setext heading; `-` and `--` are no block start otherwise.
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*\r?$/;
// The line under a table head, with or without edge pipes. It also has to hold a `-` and a `|`.
const TABLE_DELIMITER = /^[ \t|:-]*\r?$/;

function isTableDelimiter(line: string): boolean {
  return line.includes("|") && line.includes("-") && TABLE_DELIMITER.test(line);
}

/** Lines of the front matter at offset 0 (`---` to the line `---` or `...`), 0 without one. */
function frontmatterLines(lines: readonly string[]): number {
  if ((lines[0] ?? "").trimEnd() !== "---") return 0;
  for (let i = 1; i < lines.length; i++) {
    const t = (lines[i] ?? "").trimEnd();
    if (t === "---" || t === "...") return i + 1;
  }
  return 0;
}

/** Two blanks or a backslash at the end of a line are a wanted break. */
function endsWithHardBreak(line: string): boolean {
  const l = line.endsWith("\r") ? line.slice(0, -1) : line;
  return l.endsWith("  ") || l.endsWith("\\");
}

/** Joins the soft-wrapped lines of a paragraph into one line (with one space). Left alone: blank lines, headings, lists, quotes, tables,
 *  rules, setext underlines, tables without edge pipes, front matter at the start of the text, indented code, lines inside fences and
 *  `$$` blocks, hard breaks (CRLF line ends included). Conservative: a line with a block start takes no following line,
 *  not even the wrapped rest of a list item. `null` when there was nothing to join. */
export function removeLineBreaks(markdown: string): string | null {
  const out: string[][] = [];
  let fence: string | null = null;
  let changed = false;
  let mergeable = false;
  let table = false;
  const lines = markdown.split("\n");
  const skip = frontmatterLines(lines);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i < skip) { out.push([line]); continue; }
    if (fence !== null) {
      out.push([line]);
      const t = line.trim();
      if (fence === "$$" ? t === "$$" : (t.startsWith(fence) && /^[`~]+$/.test(t))) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) { fence = open[1] ?? null; out.push([line]); mergeable = false; table = false; continue; }
    if (line.trim() === "$$") { fence = "$$"; out.push([line]); mergeable = false; table = false; continue; }
    // A table ends at a blank line or at another block (heading, rule, quote, list).
    if (line.trim() === "" || (table && BLOCK_START.test(line) && !line.trimStart().startsWith("|") && !isTableDelimiter(line))) table = false;
    else if (!table && line.includes("|") && isTableDelimiter(lines[i + 1] ?? "")) table = true;
    if (table || line.trim() === "" || BLOCK_START.test(line) || SETEXT_UNDERLINE.test(line) || INDENTED.test(line)) {
      out.push([line]);
      mergeable = false;
      continue;
    }
    const paragraph = out[out.length - 1];
    if (mergeable && paragraph) {
      paragraph[paragraph.length - 1] = (paragraph[paragraph.length - 1] ?? "").trimEnd();
      paragraph.push(line.trimStart());
      changed = true;
    } else {
      out.push([line]);
    }
    mergeable = !endsWithHardBreak(line);
  }
  return changed ? out.map((pieces) => pieces.join(" ")).join("\n") : null;
}
