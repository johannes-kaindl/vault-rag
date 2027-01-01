// vendored from obsidian-kit@0.178.0, src/pure/template-annotate.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Vorlagen-Annotator: je Überschrift eine `%%`-Anleitung, je Frontmatter-Schlüssel ein `# Kommentar` (der Vertrag, den Smart Apply aus einer Vorlage liest).
 *  Es wird nur eingefügt, nie ersetzt: {@link removeInsertions} ergibt byte-genau das Original (CRLF, BOM, Datei ohne Zeilenende). Vorhandene Anleitungen und Kommentare bleiben, dort kommt nichts hinzu.
 *  Die Kommentare sieht `parseFrontmatter` nur mit `{ comments: true }` getrennt vom Wert (so liest Smart Apply eine Vorlage). */
import { firstJsonObject } from "./llm-json";
import { listFences } from "./fences";
import { locateFrontmatter, parseFrontmatter } from "./frontmatter";
import { quietMarkdown } from "./quiet-code";

export interface HeadingSlot { id: string; level: number; text: string; line: number }
export interface KeySlot { name: string; line: number }
export interface AnnotationSlots { headings: HeadingSlot[]; keys: KeySlot[] }
/** Sätze je Überschrift (nach `HeadingSlot.id`) und je Schlüssel (nach Name). */
export interface AnnotationSentences { headings: Record<string, string>; keys: Record<string, string> }
/** `text` wurde im Original an der Stelle `at` (UTF-16) eingefügt. */
export interface Insertion { at: number; text: string }
export interface AnnotationResult { text: string; insertions: Insertion[] }

const BOM = "\uFEFF";
const MAX_SENTENCE = 300;
const HEADING = /^(#{1,6})\s+(\S.*)$/;
const KEY_LINE = /^([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ .-]*?):([ \t]*)(.*)$/u;
const META_KEY = "smartapply_modus";

/** Ein Satz aus einer Modellantwort in der Form, die weder die Zeile noch den `%%`-Block verlassen kann. */
export function cleanSentence(raw: string): string {
  const flat = raw
    .replace(/\p{Surrogate}/gu, "") // ein halbes Zeichenpaar käme von der Platte als U+FFFD zurück
    .replace(/[\s\p{Cc}]+/gu, " ") // Leerraum und Steuerzeichen
    .replace(/%{2,}/g, "%")
    .replace(/<%/g, "< %").replace(/%>/g, "% >") // die Zeichen `<%` und `%>` bleiben nicht zusammen stehen
    .trim();
  return quietMarkdown(Array.from(flat).slice(0, MAX_SENTENCE).join("").trim());
}

/** Zeilen ohne `\n`; ein `\r` davor bleibt an der Zeile. `start` ist die Stelle im Text. */
function linesOf(text: string): { raw: string; start: number }[] {
  let start = 0;
  return text.split("\n").map((raw) => {
    const line = { raw, start };
    start += raw.length + 1;
    return line;
  });
}

const bare = (raw: string): string => raw.replace(/\r$/, "");

/** Inline-Code durch gleich lange Füllung ersetzt: ein `%%` darin ist kein Kommentarzeichen. Die Stellen im Text bleiben. */
export function maskInlineCode(line: string): string {
  return line.replace(/(`+)(?:(?!\1)[^])*?\1/g, (code) => "x".repeat(code.length));
}

/** Ob die Stelle im Innern eines Templater-Blocks `<% … %>` liegt (ein offener Block reicht bis zum Ende). */
function insideTemplater(text: string): (at: number) => boolean {
  const blocks: [number, number][] = [];
  for (let from = text.indexOf("<%"); from !== -1;) {
    const close = text.indexOf("%>", from + 2);
    const end = close === -1 ? text.length + 1 : close + 2;
    blocks.push([from, end]);
    from = text.indexOf("<%", end);
  }
  return (at) => {
    let low = 0;
    let high = blocks.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((blocks[mid]?.[1] ?? 0) <= at) low = mid + 1;
      else high = mid;
    }
    const block = blocks[low];
    return block !== undefined && block[0] < at;
  };
}

/** Wo der Kopf endet, den erst Templater an den Anfang rückt (`<% … %>` davor): darin stehen keine Überschriften. */
function deferredHeadEnd(text: string): number {
  let at = 0;
  for (;;) {
    at += /^\s*/.exec(text.slice(at))?.[0].length ?? 0;
    const close = text.startsWith("<%", at) ? text.indexOf("%>", at + 2) : -1;
    if (close === -1) break;
    at = close + 2;
  }
  const span = at === 0 ? null : locateFrontmatter(text.slice(at));
  return span ? at + span.bodyFrom : 0;
}

/** Wo eine in `value` begonnene Zeichenkette oder Flow-Sammlung endet; `true`, wenn sie in diesem Stück schließt. */
function scanOpen(state: { quote: string; depth: number }, value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (state.quote === '"') {
      if (c === "\\") i++;
      else if (c === '"') state.quote = "";
    } else if (state.quote === "'") {
      if (c === "'" && value[i + 1] === "'") i++;
      else if (c === "'") state.quote = "";
    } else if ((c === '"' || c === "'") && /(^|[[{,:])\s*$/.test(value.slice(0, i))) state.quote = c;
    else if (c === "[" || c === "{") state.depth++;
    else if (c === "]" || c === "}") state.depth--;
  }
  return state.quote === "" && state.depth <= 0;
}

/** Die Schlüsselzeilen (Index in `lines`), hinter die ein Kommentar darf. */
function keySlots(lines: readonly string[]): KeySlot[] {
  const found: KeySlot[] = [];
  const seen = new Map<string, number>();
  let open: { quote: string; depth: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (open) {
      if (scanOpen(open, line)) open = null;
      continue;
    }
    const m = KEY_LINE.exec(line);
    if (!m) continue;
    const name = (m[1] ?? "").trim();
    seen.set(name, (seen.get(name) ?? 0) + 1);
    const value = (m[3] ?? "").trim();
    const flowOrQuoted = /^["'[{]/.test(value);
    if (flowOrQuoted) {
      const state = { quote: "", depth: 0 };
      if (!scanOpen(state, value)) { open = state; continue; }
    }
    if (name === META_KEY || (m[2] === "" && value !== "")) continue;
    if (/(^|\s)[|>][-+0-9]*(\s+#.*)?$/.test(value)) continue;
    if (!flowOrQuoted && /(^|\s)#/.test(value)) continue;
    let j = i + 1;
    while (j < lines.length && /^\s*(#|$)/.test(lines[j] ?? "")) j++;
    const next = lines[j];
    // Eine eingerückte Folgezeile gehört zum Wert; nur unter leerem Wert, Tag oder Anker darf dort eine Liste stehen.
    const listFollows = /^(?:[&!]\S*(?:\s+|$))*$/.test(value) && /^[ \t]*-([ \t]|$)/.test(next ?? "");
    if (next !== undefined && /^[ \t]/.test(next) && !listFollows) continue;
    found.push({ name, line: i });
  }
  return found.filter((k) => seen.get(k.name) === 1);
}

/** Überschriften außerhalb von Codeblöcken und `%%`-Blöcken, deren Abschnitt noch keine Anleitung trägt. */
function headingSlots(lines: readonly string[], from: number): HeadingSlot[] {
  const body = lines.slice(from);
  const code = new Set<number>();
  for (const f of listFences(body.join("\n"))) for (let i = f.openLine; i <= f.closeLine; i++) code.add(i);
  const all: { level: number; text: string; line: number; hidden: boolean }[] = [];
  let inComment = false;
  body.forEach((line, i) => {
    if (code.has(i)) return;
    const m = HEADING.exec(line);
    if (m) all.push({ level: (m[1] ?? "").length, text: (m[2] ?? "").trimEnd(), line: i, hidden: inComment });
    if ((maskInlineCode(line).split("%%").length - 1) % 2 === 1) inComment = !inComment;
  });
  return all
    .filter((h, n) => !h.hidden && !body.slice(h.line, all[n + 1]?.line ?? body.length).some((l) => maskInlineCode(l).includes("%%")))
    .map((h, n) => ({ id: `h${n + 1}`, level: h.level, text: h.text, line: from + h.line }));
}

/** Die Stellen, die noch keine Anleitung tragen. `line` zählt ab 0 über die ganze Datei. */
export function annotationSlots(text: string): AnnotationSlots {
  const plain = text.startsWith(BOM) ? text.slice(1) : text;
  const lines = linesOf(plain).map((l) => bare(l.raw));
  const span = locateFrontmatter(plain);
  const bodyFrom = span ? plain.slice(0, span.bodyFrom).split("\n").length - 1 : 0;
  let keys: KeySlot[] = [];
  if (span && !span.empty) {
    const known = parseFrontmatter(plain, { comments: true }).comments ?? {};
    keys = keySlots(span.raw.split(/\r?\n/))
      .filter((k) => known[k.name] === undefined)
      .map((k) => ({ name: k.name, line: k.line + 1 }));
  }
  const inside = insideTemplater(plain);
  const starts = linesOf(plain);
  const endOf = (line: number): number => (starts[line]?.start ?? 0) + (starts[line]?.raw.length ?? 0);
  const deferred = span ? 0 : deferredHeadEnd(plain);
  // Weder mitten in einen Block noch hinter eine Zeile, deren `-%>` den folgenden Umbruch verschluckt.
  const headings = headingSlots(lines, bodyFrom).filter((h) => (starts[h.line]?.start ?? 0) >= deferred && !inside(starts[h.line]?.start ?? 0) && !inside(endOf(h.line) + 1) && !/[-_]%>\s*$/.test(lines[h.line] ?? ""));
  return { headings: headings.map((h, n) => ({ ...h, id: `h${n + 1}` })), keys: keys.filter((k) => !inside(endOf(k.line))) };
}

function apply(text: string, insertions: readonly Insertion[]): string {
  let out = "";
  let from = 0;
  for (const i of insertions) {
    out += text.slice(from, i.at) + i.text;
    from = i.at;
  }
  return out + text.slice(from);
}

/** Das Ergebnis ohne die Einfügungen. */
export function removeInsertions(annotated: string, insertions: readonly Insertion[]): string {
  let out = "";
  let from = 0;
  let shift = 0;
  for (const i of insertions) {
    out += annotated.slice(from, i.at + shift);
    from = i.at + shift + i.text.length;
    shift += i.text.length;
  }
  return out + annotated.slice(from);
}

const frontmatterOf = (text: string): string => {
  const p = parseFrontmatter(text.startsWith(BOM) ? text.slice(1) : text, { comments: true });
  return JSON.stringify([p.order, p.order.map((k) => p.data[k])]);
};

/** Prüfer: ohne die Einfügungen bleibt genau `original`, und das Frontmatter hat dieselben Schlüssel und Werte. */
export function annotationKeepsOriginal(original: string, result: AnnotationResult): boolean {
  return removeInsertions(result.text, result.insertions) === original && frontmatterOf(original) === frontmatterOf(result.text);
}

/** Setzt die Sätze ein. Ein leerer Satz oder eine Stelle ohne Satz bleibt unberührt; ein Kommentar, der den gelesenen Wert änderte, entfällt. */
export function annotateTemplate(text: string, sentences: AnnotationSentences): AnnotationResult {
  const slots = annotationSlots(text);
  const offset = text.startsWith(BOM) ? 1 : 0;
  const lines = linesOf(text.slice(offset));
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const sentence = (map: Record<string, string>, key: string): string =>
    Object.prototype.hasOwnProperty.call(map, key) ? cleanSentence(map[key] ?? "") : "";
  const before = frontmatterOf(text);
  let insertions: Insertion[] = [];
  for (const k of slots.keys) {
    const s = sentence(sentences.keys, k.name);
    const line = lines[k.line];
    if (s !== "" && line) insertions.push({ at: offset + line.start + bare(line.raw).length, text: ` # ${s}` });
  }
  // Erst alle zusammen prüfen; einzeln nur, wenn eines den gelesenen Wert ändert (sonst quadratisch in der Zahl der Schlüssel).
  if (frontmatterOf(apply(text, insertions)) !== before) insertions = insertions.filter((i) => frontmatterOf(apply(text, [i])) === before);
  for (const h of slots.headings) {
    const s = sentence(sentences.headings, h.id);
    const line = lines[h.line];
    if (s === "" || !line) continue;
    const next = lines[h.line + 1];
    const end = line.raw.endsWith("\r") ? "\r\n" : "\n";
    // Leerzeile danach: sonst machte die folgende Zeile aus der Anleitung eine Überschrift, eine Liste oder Text.
    insertions.push(next
      ? { at: offset + next.start, text: `%% ${s} %%${end}${bare(next.raw).trim() === "" ? "" : end}` }
      : { at: text.length, text: `${eol}%% ${s} %%` });
  }
  return { text: apply(text, insertions), insertions };
}

/** Die Anfrage: `instruction` ist der übersetzte Systemtext, die Nutzernachricht nennt jede Stelle und trägt die Vorlage. */
export function annotationMessages(instruction: string, template: string, slots: AnnotationSlots): { role: "system" | "user"; content: string }[] {
  const headings = slots.headings.map((h) => `  ${JSON.stringify(h.id)}: ${JSON.stringify(`${"#".repeat(h.level)} ${h.text}`)}`).join(",\n");
  return [
    { role: "system", content: instruction },
    { role: "user", content: `headings:\n{\n${headings}\n}\nfrontmatter:\n${JSON.stringify(slots.keys.map((k) => k.name))}\ntemplate:\n${template}` },
  ];
}

const strings = (raw: unknown): Record<string, string> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string"))
    : {};

/** `{"headings":{"h1":"…"},"frontmatter":{"key":"…"}}` aus der Antwort, sonst `null` (auch wenn kein Satz darin steht). */
export function parseAnnotationReply(content: string): AnnotationSentences | null {
  const obj = firstJsonObject(content);
  if (!obj) return null;
  const out = { headings: strings(obj["headings"]), keys: strings(obj["frontmatter"]) };
  return Object.keys(out.headings).length + Object.keys(out.keys).length > 0 ? out : null;
}
