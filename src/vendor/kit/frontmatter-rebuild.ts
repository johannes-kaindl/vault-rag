// vendored from obsidian-kit@0.173.0, src/pure/frontmatter-rebuild.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// frontmatter-rebuild.ts — der Kopf einer vorhandenen Notiz in neuer Reihenfolge und mit neuen Feldern, ohne die übrigen Felder neu zu schreiben. Kein obsidian-Import.
//
// `serializeFrontmatter` schreibt jeden Wert so, wie es ihn selbst schreiben würde. Für ein Feld, das niemand ändern wollte, ist das zu viel: Anführungszeichen, Kommentare, Verschachteltes und die Schreibweise, mit der
// `quietHead` fremden Text ruhigstellt, gingen dabei verloren. Hier behält ein Feld, dessen Wert gleich bleibt, seine Zeilen. `patchFrontmatter` tut dasselbe an Ort und Stelle; dieses Modul ist für den Fall, dass auch die
// Reihenfolge neu ist. Anlass: Smart Apply in Vault RAG (Welle 50).
import { parseFrontmatter, serializeFrontmatter, locateFrontmatter, type FmValue } from "./frontmatter";
import { rawFrontmatterEntries } from "./frontmatter-patch";
import { quietHead, type ParseYaml } from "./quiet-marks";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const marksIn = (text: string): number => text.split("<%").length;
const at = (fields: Readonly<Record<string, unknown>> | null, key: string): unknown => (fields !== null && Object.hasOwn(fields, key) ? fields[key] : undefined);
const says = (value: unknown): boolean => value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);
const isContent = (line: string): boolean => !/^\s*(#|$)/.test(line);

/** Der neue Kopf sagte über ein Feld etwas anderes als die Notiz, ohne dass es jemand ändern wollte. `fields` nennt diese Felder (oder die erste Zeile eines Kopfs, der gar keine Felder hat). */
export class FrontmatterRebuildError extends Error {
  constructor(readonly fields: readonly string[]) {
    super(`rebuildFrontmatter: Diese Felder blieben nicht, wie sie sind: ${fields.join(", ")}`);
    this.name = "FrontmatterRebuildError";
  }
}

function fieldsOf(head: string, parse: ParseYaml): Record<string, unknown> | null {
  try {
    const fields = parse(`${locateFrontmatter(head)?.raw ?? ""}\n`) ?? {};
    return typeof fields === "object" && !Array.isArray(fields) ? (fields as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Der Kopf mit den Feldern `next` (in deren Reihenfolge, samt beiden Zäunen und Zeilenende) für die Notiz `note`. Ein Feld, dessen Wert in `note` schon so steht, behält seine Zeilen Zeichen für Zeichen, samt dem Kommentar darüber;
 * Felder von `note`, die in `next` fehlen und die `parseFrontmatter` nicht kennt, bleiben hinter ihrem Vorgänger. `foreign` nennt die Felder, deren neuer Wert nicht von der Person kommt (Modell, Server): sie gehen durch `quietHead`, ihr Text
 * bleibt Text.
 *
 * `next` baut der Aufrufer aus `parseFrontmatter`. Was das nicht liest (Verschachteltes, einen Namen in Anführungszeichen), hält er für leer. Sagt so ein Feld etwas, behält es seine Zeilen, auch wenn `next` einen Wert dafür hat.
 *
 * `parse`: in Obsidian `parseYaml`. Damit wird jedes Feld der Notiz geprüft: Sagt eines danach etwas anderes, das niemand ändern wollte, wirft `FrontmatterRebuildError`, und es ist nichts zu schreiben. Hängt ein Feld an der Reihenfolge (ein
 * Verweis an seinem Anker), bleibt die der Notiz, Neues steht dahinter. Liest YAML den Kopf der Notiz nicht, schreibt `serializeFrontmatter` nur die einzeiligen Felder neu, die auch für sich allein nicht lesbar sind (`titel: a: b` wird so wieder
 * lesbar); alles andere behält seine Zeilen.
 */
export function rebuildFrontmatter(note: string, next: { data: Record<string, FmValue>; order: string[] }, foreign: readonly string[], parse: ParseYaml): string {
  const was = parseFrontmatter(note).data;
  const bare = parseFrontmatter(note, { comments: true }).data;   // derselbe Wert ohne den Kommentar dahinter: so liest ihn, wer YAML liest
  const raw = rawFrontmatterEntries(note);
  const before = fieldsOf(note, parse);
  const startsField = (line: string, key: string): boolean => rawFrontmatterEntries(`---\n${line}\n---\n`).has(key);
  const linesOf = (key: string): string[] => raw.get(key)?.split("\n") ?? [];
  const known = (key: string): boolean => Object.hasOwn(was, key);
  /** Für `parseFrontmatter` leer oder unbekannt, und doch steht etwas da. Was sich auch für sich nicht lesen lässt (ein Feld, das zweimal dasteht), zählt dazu. */
  const held = (key: string): boolean => {
    if (!raw.has(key) || says(at(was, key))) return false;
    const fields = before ?? fieldsOf(`---\n${raw.get(key)}\n---\n`, parse);
    return fields === null || says(at(fields, key));
  };
  const stays = (key: string): boolean => held(key) || (known(key) ? same(was[key], next.data[key]) || same(bare[key], next.data[key]) : raw.has(key) && !says(next.data[key]));
  // `parseFrontmatter` sieht ein Feld, dessen Zeile zum Wert eines anderen gehört (offenes Anführungszeichen, Klammer über mehrere Zeilen). Es steht dort schon und kommt nicht noch einmal dazu.
  const inside = (key: string): boolean => known(key) && !raw.has(key) && same(was[key], next.data[key]);
  const unknown = [...raw.keys()].filter((key) => !known(key) && !Object.hasOwn(next.data, key));
  const own = new Set([...next.order.filter(stays), ...unknown].filter((key) => raw.has(key)));
  // Im Wert steht `<%`, in der Notiz stand es anders geschrieben: jemand hat es ruhiggestellt.
  const quieted = (key: string): boolean => own.has(key) && marksIn(JSON.stringify(was[key])) > marksIn(raw.get(key) ?? "");

  /** Die Zeilen eines Felds; was darüber steht, und Leerzeilen und Kommentare darunter gehören nicht zum Wert. */
  const parts = (key: string): { above: string[]; field: string[]; below: string[] } => {
    const lines = linesOf(key), from = Math.max(0, lines.findIndex((line) => startsField(line, key)));
    let to = lines.length;
    while (to > 0 && !isContent(lines[to - 1] ?? "")) to--;
    return { above: lines.slice(0, from), field: lines.slice(from, to), below: lines.slice(to) };
  };
  const written = (key: string): string => {
    const { above, below } = parts(key), head = serializeFrontmatter(next.data, [key]);
    // Jedes Feld für sich: Über den ganzen Kopf legte `quietHead` auch Eigenes still, sobald YAML ihn nicht liest.
    const safe = foreign.includes(key) || quieted(key) ? quietHead(head, [key], parse) : head;
    return [...above, safe.slice("---\n".length, -"\n---\n".length), ...below, ""].join("\n");
  };
  const line = (key: string): string => (own.has(key) ? `${raw.get(key)}\n` : written(key));
  const after = new Map<string, string[]>();   // Unbekannte Felder bleiben hinter ihrem Vorgänger, am Anfang ohne einen
  let last = "";
  for (const key of raw.keys()) if (unknown.includes(key)) after.set(last, [...(after.get(last) ?? []), key]); else last = key;
  const wanted = new Set([...(after.get("") ?? []), ...next.order.flatMap((key) => [...(inside(key) ? [] : [key]), ...(after.get(key) ?? [])]), ...unknown]);

  // Ein Kopf ohne Felder: Kommentare bleiben oben stehen. Steht anderes darin, gehört es keinem Feld, und mit einem neuen Feld wäre es weg.
  const loose = raw.size === 0 ? (locateFrontmatter(note)?.raw.split(/\r?\n/) ?? []) : [];
  const stray = loose.find(isContent);
  const top = loose.some((l) => l.trim() !== "") ? loose.map((l) => `${l}\n`).join("") : "";
  if (before !== null) {
    const meant = (key: string): boolean => Object.hasOwn(next.data, key) && !own.has(key) && (known(key) || !says(before[key]));
    const lost = (now: Record<string, unknown> | null): string[] => Object.keys(before).filter((key) => !meant(key) && !same(before[key], at(now, key)));
    const asInNote = new Set([...[...raw.keys()].filter((key) => wanted.has(key)), ...wanted]);
    const heads = [wanted, asInNote].map((order) => `---\n${stray === undefined ? top : ""}${[...order].map(line).join("")}---\n`);
    const good = heads.find((head) => { const now = fieldsOf(head, parse); return now !== null && lost(now).length === 0; });
    if (good === undefined) {
      const now = fieldsOf(heads[0] ?? "", parse), put = Object.keys(before).filter((key) => Object.hasOwn(next.data, key) && !own.has(key));
      throw new FrontmatterRebuildError(now === null && put.length > 0 ? put : lost(now));   // nicht mehr lesbar: Schuld ist, was neu geschrieben wurde
    }
    return good;
  }
  if (stray !== undefined) throw new FrontmatterRebuildError([stray]);
  const broken = (key: string): boolean => {
    const { field } = parts(key);
    return own.has(key) && known(key) && !held(key) && field.length === 1 && fieldsOf(`---\n${field[0]}\n---\n`, parse) === null;
  };
  return `---\n${[...wanted].map((key) => (broken(key) ? written(key) : line(key))).join("")}---\n`;
}
