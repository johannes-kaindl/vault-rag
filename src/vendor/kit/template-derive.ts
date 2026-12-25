// vendored from obsidian-kit@0.168.0, src/pure/template-derive.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Muster-Erkenner ohne Modell: aus Notizen eines Typs eine Rohvorlage. Gezählt werden Überschriften (Ebene und Text, außerhalb von Codeblöcken und `%%`-Blöcken)
 *  und Frontmatter-Schlüssel; übernommen wird, was in mindestens der Hälfte der Notizen steht, in der häufigsten Reihenfolge. Werte bleiben leer (nur `type`), Notiztext wandert nicht mit. */
import { listFences } from "./fences";
import { parseFrontmatter, quoteScalar, splitFrontmatter } from "./frontmatter";
import { maskInlineCode } from "./template-annotate";

const HEADING = /^(#{1,6})\s+(\S.*)$/;
const CLOSER: Record<string, string> = { "%%": "%%", "<!--": "-->", "$$": "$$" };

/** Der sichtbare Teil einer Zeile: Kommentare (`%%`, `<!-- -->`) fallen weg, ebenso ein Formelblock ab seinem unpaarigen `$$`. `closer` ist das Zeichen, auf das ein offener Block wartet. */
function visiblePart(line: string, closer: string): { text: string; closer: string } {
  const masked = maskInlineCode(line);
  const opener = /%%|<!--|\$\$/g;
  let text = "";
  let from = 0;
  let open = closer;
  let openedAt = -1;
  for (;;) {
    if (open === "") {
      opener.lastIndex = from;
      const m = opener.exec(masked);
      if (!m) return { text: text + line.slice(from), closer: "" };
      text += line.slice(from, m.index);
      open = CLOSER[m[0]] ?? "";
      openedAt = m.index;
      from = m.index + m[0].length;
    } else {
      const at = line.indexOf(open, from);
      if (at === -1) return { text, closer: open };
      from = at + open.length;
      if (open === "$$" && openedAt >= 0) text += line.slice(openedAt, from);
      open = "";
    }
  }
}

function headingsOf(text: string): string[] {
  const body = splitFrontmatter(text.replace(/^\uFEFF/, "")).body.replace(/\r\n/g, "\n");
  const code = new Set<number>();
  for (const f of listFences(body)) for (let i = f.openLine; i <= f.closeLine; i++) code.add(i);
  const seen = new Map<string, number>();
  const out: string[] = [];
  let closer = "";
  body.split("\n").forEach((line, i) => {
    if (code.has(i)) return;
    const hidden = closer !== "";
    const visible = visiblePart(line, closer);
    closer = visible.closer;
    const m = hidden ? null : HEADING.exec(visible.text.trimEnd());
    if (!m) return;
    const head = `${m[1]} ${m[2]}`;
    const n = (seen.get(head) ?? 0) + 1;
    seen.set(head, n);
    out.push(JSON.stringify([head, n]));   // die zweite gleiche Überschrift einer Notiz ist eine eigene
  });
  return out;
}

/** Was in mindestens der Hälfte der Listen steht. Reihenfolge: a vor b, wenn das in mehr Listen so ist als umgekehrt (Siege minus Niederlagen), bei Gleichstand die mittlere Position. */
function common(lists: readonly string[][]): string[] {
  const positions = new Map<string, number[]>();
  for (const list of lists) list.forEach((item, i) => {
    const seen = positions.get(item) ?? [];
    seen.push(list.length > 1 ? i / (list.length - 1) : 0);
    positions.set(item, seen);
  });
  const ranks = lists.map((list) => new Map(list.map((item, i) => [item, i])));
  const kept = [...positions.keys()].filter((k) => (positions.get(k)?.length ?? 0) * 2 >= lists.length);
  const mean = (k: string): number => { const p = positions.get(k) ?? []; return p.reduce((a, b) => a + b, 0) / p.length; };
  const score = new Map(kept.map((a) => [a, kept.reduce((sum, b) => {
    let diff = 0;
    for (const rank of ranks) {
      const x = rank.get(a);
      const y = rank.get(b);
      if (x !== undefined && y !== undefined && x !== y) diff += x < y ? 1 : -1;
    }
    return sum + Math.sign(diff);
  }, 0)]));
  return kept.sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || mean(a) - mean(b));
}

/** Die Vorlage für `type` aus den Texten der Notizen dieses Typs. */
export function deriveTemplate(notes: readonly string[], type: string): string {
  const keys = common(notes.map((n) => [...new Set(parseFrontmatter(n.replace(/^\uFEFF/, "")).order)]))
    .filter((k) => k !== "type" && k !== "smartapply_modus");
  const headings = common(notes.map(headingsOf)).map((k) => (JSON.parse(k) as [string, number])[0]);
  const fm = `---\ntype: ${quoteScalar(type)}\n${keys.map((k) => `${k}:\n`).join("")}---\n`;
  return fm + headings.map((h) => `${h}\n`).join("\n");
}
