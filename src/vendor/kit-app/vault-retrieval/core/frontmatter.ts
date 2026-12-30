// vendored from obsidian-kit@0.173.0, src/apps/vault-retrieval/core/frontmatter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// frontmatter.ts — smart-apply-Domäne über dem Kit-Serializer.
// Parser/Serializer/Selbstcheck liegen im Kit (src/vendor/kit/frontmatter.ts) und werden
// hier re-exportiert, damit die bestehenden Importstellen unverändert bleiben.
import {
  parseFrontmatter,
  serializeFrontmatter,
  valueEquals,
  assertParseable,
} from "../../../kit/frontmatter";
import type { FmValue, ParsedFrontmatter } from "../../../kit/frontmatter";
import { rawFrontmatterEntries } from "../../../kit/frontmatter-patch";

export { parseFrontmatter, serializeFrontmatter, valueEquals, assertParseable };
export type { FmValue, ParsedFrontmatter };

export type Confidence = "hoch" | "mittel" | "niedrig";
export type FmSource = "content" | "empty" | "inferred";
export interface FmAssignedValue { source: FmSource; value: string; confidence?: Confidence }
export type FmChange = "unveraendert" | "geaendert" | "neu" | "entfernt";
export interface FmRow { key: string; original?: FmValue; proposed?: FmValue; change: FmChange; source?: FmSource; confidence?: Confidence }

function isEmptyValue(v: FmValue | undefined): boolean {
  if (v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  return String(v).trim() === "";
}

export function mergeFrontmatter(
  tplKeys: string[],
  tplDefaults: Record<string, FmValue>,
  original: ParsedFrontmatter,
  llm: Record<string, FmAssignedValue>,
  opts?: { acceptInferred?: Set<string>; auditTrail?: boolean },
): { data: Record<string, FmValue>; order: string[] } {
  const data: Record<string, FmValue> = {};
  const order: string[] = [];
  const emit = (key: string, value: FmValue): void => {
    if (!(key in data)) order.push(key);
    data[key] = value;
  };
  const inferredEmitted: string[] = [];
  for (const key of tplKeys) {
    const existing = original.data[key];
    if (!isEmptyValue(existing)) { emit(key, existing!); continue; }
    const a = llm[key];
    if (a && a.source === "content" && a.value.trim() !== "") { emit(key, a.value); continue; }
    if (a && a.source === "inferred" && a.value.trim() !== "" && opts?.acceptInferred?.has(key)) {
      emit(key, a.value);
      inferredEmitted.push(key);
      continue;
    }
    const def = tplDefaults[key];
    if (!isEmptyValue(def)) { emit(key, def!); continue; }
    emit(key, "");
  }
  // preserve-unknown: bestehende Keys, die nicht im Template stehen, am Ende behalten
  for (const key of original.order) {
    if (key in data) continue;
    emit(key, original.data[key]!);
  }
  if (opts?.auditTrail && inferredEmitted.length > 0) {
    emit("smartapply_erschlossen", inferredEmitted);
  }
  return { data, order };
}

export function diffFrontmatter(
  original: ParsedFrontmatter,
  proposed: { data: Record<string, FmValue>; order: string[] },
): FmRow[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const k of proposed.order) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  for (const k of original.order) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  const rows: FmRow[] = [];
  for (const key of keys) {
    const hasO = key in original.data;
    const hasP = key in proposed.data;
    const o = original.data[key];
    const p = proposed.data[key];
    let change: FmChange;
    if (hasO && !hasP) change = "entfernt";
    else if (!hasO && hasP) change = "neu";
    else change = valueEquals(o, p) ? "unveraendert" : "geaendert";
    rows.push({
      key,
      ...(hasO ? { original: o } : {}),
      ...(hasP ? { proposed: p } : {}),
      change,
    });
  }
  return rows;
}

/** Die Zeilen der Vorschau, berichtigt nach dem Kopf, der wirklich entsteht: „unverändert“ steht genau dort, wo die Zeilen eines Felds in der Notiz `note` und im Ergebnis `written` dieselben sind. Ein Feld, das
 *  `parseFrontmatter` nicht kennt, bekommt eine Zeile, wenn es sich ändert oder fehlt. Wo der gelesene Wert gleich aussieht und nur die Schreibweise anders ist, zeigt die Zeile beide Schreibweisen. */
export function rowsAsWritten(rows: readonly FmRow[], note: string, written: string): FmRow[] {
  const was = rawFrontmatterEntries(note), now = rawFrontmatterEntries(written);
  const out = rows.map((row): FmRow => {
    const before = was.get(row.key), after = now.get(row.key);
    // `original` fehlt, obwohl das Feld in der Notiz steht: `parseFrontmatter` kennt den Namen nicht. Dann zeigt die Zeile, was dort steht.
    if (before === after) return before === undefined ? row : { ...row, change: "unveraendert", original: row.original ?? before, proposed: row.original ?? before };
    if (before !== undefined && row.original === undefined) return { ...row, change: "geaendert", original: before };
    if (row.change !== "unveraendert") return row;
    const change = after === undefined ? "entfernt" : "geaendert";
    return row.source === "inferred" ? { ...row, change } : { ...row, change, original: before, proposed: after };
  });
  const listed = new Set(rows.map((row) => row.key));
  for (const [key, before] of was) {
    const after = now.get(key);
    if (!listed.has(key) && after !== before) out.push({ key, original: before, ...(after === undefined ? {} : { proposed: after }), change: after === undefined ? "entfernt" : "geaendert" });
  }
  return out;
}
