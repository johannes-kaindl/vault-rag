// vendored from obsidian-kit@0.131.0, src/apps/vault-retrieval/core/protect_markup.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// uebernommen aus wikijs-maintainer/src/core/links.ts, 2026-09-30 (Wikilink-/Embed-Regex, Embed zuerst)
//
// Schutz geschuetzter Markdown-Stellen beim LLM-Umformulieren (Welle 14).
//
// Ein Modell, das Text umformt, verletzt Wikilinks gern: es uebersetzt das Ziel, klammert um,
// loest `[[A|B]]` in Fliesstext auf. Zwei Schichten, nur die zweite ist die Sicherung:
//  1. `maskProtected` ersetzt Links, Embeds, Inline-Code und Codebloecke durch Platzhalter, die
//     das Modell unveraendert zurueckgeben soll — das verbessert die Quote.
//  2. `compareLinks` / `integrityProblem` zaehlen nach dem Lauf die Links des Ergebnisses gegen
//     die des Originals. Weicht etwas ab, sperrt der Aufrufer „Anwenden“. Ein Modell kann auch
//     einen Platzhalter weglassen oder erfinden, darum traegt nur die Zaehlung.
//
// Wo etwas geschuetzt ist, sagt code-kit `listProtectedSpans` (Welle 37; vorher eine eigene
// Zeilenschleife): ein Zaun im Zitat oder Callout ist Code, Inline-Code liest `codeSpans` (kein
// quadratischer Rueckbezug), `[[[[[` ist linear. Wikilinks werden ganz geschuetzt
// (`wikilinkAlias: "protected"`), der Alias zaehlt wie bisher nicht zum Ziel. Zusaetzlich zum
// bisherigen Umfang sind Kommentare (`<!-- -->`, `%% %%`) als Ganzes geschuetzt: sie koennen Links
// tragen, und der Platzhalter haelt sie byte-gleich; Links darin zaehlt `extractLinks` nicht mehr.
// URLs, Tags, Link-Ziele und Formeln bleiben Text fuer das Modell. Frontmatter kennt dieser Pfad
// nicht: die Auswahl ist ein Ausschnitt, ein `---` an ihrem Anfang ist meist eine Trennlinie, und
// der Text bis zur naechsten waere sonst ein einziger Platzhalter (Kopfzeile des Kits: die Stufe
// liest nur am Textanfang; ein vorangestellter Zeilenumbruch schaltet sie ab).
//
// Rein: keine obsidian-Importe, nur Text rein, Text/Zahlen raus. Texte entstehen erst an der
// Anzeigestelle (Codes statt Sprache, i18n Teil 3).

import { listProtectedSpans, type ProtectedKind, type ReplaceableOptions } from "../../../kit/replaceable-spans";

export interface RestoreResult {
  text: string;
  /** Platzhalter, die im Modell-Ergebnis fehlten (Link oder Code ist verschwunden). */
  lost: number;
}

export interface Masked {
  masked: string;
  restore: (modelOutput: string) => RestoreResult;
}

export interface LinkComparison {
  ok: boolean;
  /** Ziele, die im Original standen und im Ergebnis fehlen. */
  missing: string[];
  /** Ziele, die im Ergebnis stehen und im Original nicht. */
  added: string[];
}

export interface IntegrityProblem {
  missing: number;
  added: number;
  lost: number;
}

const TOKEN_PREFIX = "ZQX";
const TOKEN_SUFFIX = "QXZ";
const TOKEN_RE = /ZQX(\d+)QXZ/g;

/** Was nicht geschuetzt wird: Formeln, URLs, Tags und Link-Ziele bleiben Text fuer das Modell. */
const NOT_PROTECTED: readonly ProtectedKind[] = ["math", "link-target", "mailto-target", "url", "tag"];
const SPAN_OPTS: ReplaceableOptions = { wikilinkAlias: "protected", allow: NOT_PROTECTED };

/** Geschuetzte Stellen mit den Offsets von `text`. Ein vorangestellter Zeilenumbruch haelt die Frontmatter-Stufe des Kits aus (sie liest nur ab Offset 0); die Offsets werden zurueckgerechnet. */
function protectedSpans(text: string): { start: number; end: number; kind: ProtectedKind }[] {
  return listProtectedSpans("\n" + text, SPAN_OPTS).map((s) => ({ start: s.start - 1, end: s.end - 1, kind: s.kind }));
}

/** Normalisierte Link-Ziele in Textreihenfolge: `Ziel` bzw. `Ziel#Ueberschrift`, Embeds mit `!`.
 *  Der Alias nach `|` gehoert nicht zum Ziel — ein anderer Anzeigetext zerstoert keinen Link.
 *  Links in Code, Frontmatter und Kommentaren zaehlen nicht (Links darin sind Inhalt oder geschuetzt). */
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

/** Ersetzt geschuetzte Stellen durch nummerierte Platzhalter (`ZQX1QXZ`: nur Grossbuchstaben
 *  und Ziffern, damit Markdown nichts daran deutet). Steckt die Platzhalter-Form schon im Text,
 *  wird NICHT maskiert — ein Verwechseln waere schlimmer als ein Lauf ohne Maske; die Zaehlung
 *  deckt den Fall trotzdem ab. */
export function maskProtected(text: string): Masked {
  if (text.includes(TOKEN_PREFIX) && new RegExp(TOKEN_RE.source).test(text)) {
    return { masked: text, restore: (out) => ({ text: out, lost: 0 }) };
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
      const restored = out.replace(TOKEN_RE, (m, d: string) => {
        const n = Number(d);
        const original = originals[n];
        if (original === undefined) return m;
        seen.add(n);
        return original;
      });
      return { text: restored, lost: originals.length - seen.size };
    },
  };
}

/** Vergleicht die Link-Ziele zweier Texte als Mehrfachmenge (Reihenfolge und Alias egal). */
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

/** null, wenn nichts Geschuetztes verloren ging; sonst Zahlen fuer die Anzeige. */
export function integrityProblem(original: string, result: string, lost: number): IntegrityProblem | null {
  const c = compareLinks(original, result);
  if (c.ok && lost === 0) return null;
  return { missing: c.missing.length, added: c.added.length, lost };
}
