// vendored from code-kit@0.146.0, src/ts/pure/protect-markup.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// New in code-kit (Welle 48, E2): lifted from vault-rag `core/protect_markup.ts` (Welle 14 and 37; its wikilink/embed expressions came from
// wikijs-maintainer `src/core/links.ts`). The other half of `pure/replaceable-spans`, which says WHERE something is protected: this module
// keeps those places through a rewrite by a model and checks afterwards that no link got lost. THE RESTORED TEXT IS WRITTEN INTO A NOTE.
//
// Two layers, only the second is the guarantee:
//  1. `maskProtected` replaces links, embeds, inline code, fences and comments by tokens the model shall give back unchanged (that raises the
//     hit rate).
//  2. `compareLinks` / `integrityProblem` count the links of the result against those of the original. The caller refuses to apply when they
//     differ. A model can also drop or invent a token, so only the count carries.
//
// What is protected: everything `listProtectedSpans` protects except formulas, link targets, URLs and tags (those stay text for the model);
// a wikilink is protected as a whole, its alias does not count as part of the target. Front matter is not known on this path: the input is a
// selection, and a `---` at its start is usually a rule (a line break is put in front so the front-matter stage does not see it).
//
// Pure: text in, text and numbers out; messages are made where they are shown. Linear in the length of the text.

import { listProtectedSpans, type ProtectedKind, type ReplaceableOptions } from "./replaceable-spans";

export interface MaskRestoreResult {
  text: string;
  /** Tokens that were missing in the answer of the model (a link or code vanished). */
  lost: number;
  /** Tokens the answer held more than once, counted per extra occurrence (the original would stand in the text twice). */
  duplicated: number;
}

export interface Masked {
  masked: string;
  restore: (modelOutput: string) => MaskRestoreResult;
}

export interface LinkComparison {
  ok: boolean;
  /** Targets in the original that the result lacks. */
  missing: string[];
  /** Targets in the result that the original lacks. */
  added: string[];
}

export interface IntegrityProblem {
  missing: number;
  added: number;
  lost: number;
  duplicated: number;
}

const TOKEN_PREFIX = "ZQX";
const TOKEN_SUFFIX = "QXZ";
const TOKEN_RE = /ZQX(\d+)QXZ/g;

/** What is not protected: formulas, URLs, tags and link targets stay text for the model. */
const NOT_PROTECTED: readonly ProtectedKind[] = ["math", "link-target", "mailto-target", "url", "tag"];
const SPAN_OPTS: ReplaceableOptions = { wikilinkAlias: "protected", allow: NOT_PROTECTED };

/** The protected places with the offsets of `text`; the line break in front switches the front-matter stage off (it reads from offset 0 only). */
function protectedSpans(text: string): { start: number; end: number; kind: ProtectedKind }[] {
  return listProtectedSpans("\n" + text, SPAN_OPTS).map((s) => ({ start: s.start - 1, end: s.end - 1, kind: s.kind }));
}

/** The link targets in text order: `target` or `target#heading`, an embed with `!` in front. The alias after `|` is not part of the target (another
 *  display text destroys no link). Links in code and comments do not count. */
export function extractLinks(text: string): string[] {
  const keys: string[] = [];
  for (const s of protectedSpans(text)) {
    if (s.kind === "embed") keys.push("!" + (text.slice(s.start + 3, s.end - 2).split("|")[0] ?? "").trim());
    else if (s.kind === "wikilink") keys.push((text.slice(s.start + 2, s.end - 2).split("|")[0] ?? "").trim());
  }
  return keys;
}

export function countWikilinks(text: string): number {
  return extractLinks(text).length;
}

/** Replaces the protected places by numbered tokens (`ZQX0QXZ`: capitals and digits only, so Markdown reads nothing into them). When the text
 *  already holds that token form nothing is masked: a mix-up would be worse than a run without a mask, and the link count still covers it.
 *  `restore` puts the originals back and says how many tokens were missing (`lost`) and how many\n *  came back more than once (`duplicated`). */
export function maskProtected(text: string): Masked {
  if (text.includes(TOKEN_PREFIX) && new RegExp(TOKEN_RE.source).test(text)) {
    return { masked: text, restore: (out) => ({ text: out, lost: 0, duplicated: 0 }) };
  }
  const originals: string[] = [];
  const parts: string[] = [];
  let at = 0;
  for (const s of protectedSpans(text)) {
    parts.push(text.slice(at, s.start));
    originals.push(text.slice(s.start, s.end));
    parts.push(`${TOKEN_PREFIX}${originals.length - 1}${TOKEN_SUFFIX}`);
    at = s.end;
  }
  parts.push(text.slice(at));
  const masked = parts.join("");

  return {
    masked,
    restore: (out) => {
      const seen = new Set<number>();
      let duplicated = 0;
      const restored = out.replace(TOKEN_RE, (m, d: string) => {
        const n = Number(d);
        const original = originals[n];
        if (original === undefined) return m;
        if (seen.has(n)) duplicated++;
        seen.add(n);
        return original;
      });
      return { text: restored, lost: originals.length - seen.size, duplicated };
    },
  };
}

/** Compares the link targets of two texts as multisets (order and alias do not matter). */
export function compareLinks(original: string, result: string): LinkComparison {
  const pool = new Map<string, number>();
  for (const k of extractLinks(original)) pool.set(k, (pool.get(k) ?? 0) + 1);
  const added: string[] = [];
  for (const k of extractLinks(result)) {
    const n = pool.get(k) ?? 0;
    if (n > 0) pool.set(k, n - 1);
    else added.push(k);
  }
  const missing: string[] = [];
  for (const [k, n] of pool) for (let i = 0; i < n; i++) missing.push(k);
  return { ok: missing.length === 0 && added.length === 0, missing, added };
}

/** `null` when nothing protected was lost, added or doubled; otherwise the numbers for the message. `lost` and `duplicated` are those of
 *  {@link Masked.restore}: a doubled piece of inline code or a comment is no link, so only the token count shows it. */
export function integrityProblem(original: string, result: string, lost: number, duplicated: number): IntegrityProblem | null {
  const c = compareLinks(original, result);
  if (c.ok && lost === 0 && duplicated === 0) return null;
  return { missing: c.missing.length, added: c.added.length, lost, duplicated };
}
