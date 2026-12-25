// vendored from obsidian-kit@0.170.0, src/pure/link-graph.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// link-graph — Kennzahlen über `metadataCache.resolvedLinks`: Grad je Notiz, Waisen, Rangfolge innerhalb einer Menge (Welle 50, für die Struktur-Werkzeuge in vault-rag).
// Was zählt, bestimmt der Aufrufer über `counts` (Notizen, keine Anhänge, keine ausgeschlossenen Ordner); gezählt wird die Zahl der verlinkenden Notizen, nicht die der Links.
import type { ResolvedLinks } from "./link-sources";

export interface LinkDegree {
  /** Notizen, die auf diese zeigen. */
  in: number;
  /** Notizen, auf die diese zeigt. */
  out: number;
}

const notSelf = (a: string, b: string): boolean => a !== b;

/** Grad jeder zählenden Notiz aus `notes`; Verweise auf sich selbst und von oder zu nicht zählenden Pfaden bleiben außen vor. */
export function linkDegrees(resolved: ResolvedLinks | undefined, notes: Iterable<string>, counts: (path: string) => boolean = () => true): Map<string, LinkDegree> {
  const degrees = new Map<string, LinkDegree>();
  for (const path of notes) if (counts(path)) degrees.set(path, { in: 0, out: 0 });
  for (const [source, targets] of Object.entries(resolved ?? {})) {
    const from = degrees.get(source);
    if (!targets || !from) continue;
    for (const target of Object.keys(targets)) {
      const to = degrees.get(target);
      if (!to || !notSelf(source, target)) continue;
      from.out += 1;
      to.in += 1;
    }
  }
  return degrees;
}

/** Notizen ohne ein- und ausgehenden Verweis, in der Reihenfolge der Eingabe. `within` begrenzt die Antwort (Ordner), nicht die Zählung. */
export function orphanNotes(degrees: ReadonlyMap<string, LinkDegree>, within: (path: string) => boolean = () => true): string[] {
  return [...degrees].filter(([path, d]) => d.in === 0 && d.out === 0 && within(path)).map(([path]) => path);
}

export interface RankedNote {
  path: string;
  /** Verweise innerhalb der Menge (ein- und ausgehend). */
  within: number;
  /** Verweise über den ganzen Vault (ein- und ausgehend), damit Sammelseiten erkennbar bleiben. */
  total: number;
}

/** Ordnet `set` nach den Verweisen untereinander; bei Gleichstand nach Gesamtzahl, dann Pfad. Unbekannte Pfade (nicht in `degrees`) fallen weg. */
export function rankWithin(resolved: ResolvedLinks | undefined, set: Iterable<string>, degrees: ReadonlyMap<string, LinkDegree>): RankedNote[] {
  const members = [...new Set(set)].filter((p) => degrees.has(p));
  const inner = linkDegrees(resolved, members);
  return members
    .map((path) => {
      const i = inner.get(path)!;
      const d = degrees.get(path)!;
      return { path, within: i.in + i.out, total: d.in + d.out };
    })
    .sort((a, b) => b.within - a.within || b.total - a.total || a.path.localeCompare(b.path));
}

export interface LinkRef { path: string; count: number }
export interface NoteLinks { out: LinkRef[]; in: LinkRef[] }

/** Verweise aus und auf eine Notiz, mit der Anzahl der Links je Gegenstück; die häufigsten zuerst, dann nach Pfad. Selbstverweise und nicht zählende Pfade fehlen. */
export function noteLinks(resolved: ResolvedLinks | undefined, path: string, counts: (path: string) => boolean = () => true): NoteLinks {
  const sorted = (refs: LinkRef[]): LinkRef[] => refs.sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));
  const out = Object.entries(resolved?.[path] ?? {}).filter(([to]) => notSelf(path, to) && counts(to)).map(([to, count]) => ({ path: to, count }));
  const into: LinkRef[] = [];
  for (const [from, targets] of Object.entries(resolved ?? {})) {
    const count = targets?.[path];
    if (count !== undefined && notSelf(from, path) && counts(from)) into.push({ path: from, count });
  }
  return { out: sorted(out), in: sorted(into) };
}
