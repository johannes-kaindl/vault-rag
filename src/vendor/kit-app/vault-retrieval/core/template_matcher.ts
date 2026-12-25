// vendored from obsidian-kit@0.168.0, src/apps/vault-retrieval/core/template_matcher.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { isFolderNote } from "../../../kit/vault-path";
import { parseFrontmatter } from "./frontmatter";
import { noteName } from "../../../kit/rel-path";
import { splitFrontmatter } from "../../../kit/frontmatter";
import type { FmValue } from "./frontmatter";
import type { ApplyMode } from "./note_restructurer";

export interface TemplateSection { heading: string; level: number; placeholder: string; guidance: string }
export interface TemplateSpec { type: string; keys: string[]; fmDefaults: Record<string, FmValue>; fmGuidance?: Record<string, string>; sections: TemplateSection[];
  /** Nur gesetzt, wenn die Vorlage einen wählbaren `smartapply_modus` trägt (`transformativ` ist gesperrt); sonst entscheidet die Einstellung (`smartApplyDefaultMode`). */
  defaultMode?: ApplyMode; raw: string }


/** Entfernt %% ... %%-Annotationen (auch mehrzeilig). Zeilen, die danach nur noch
 *  Whitespace enthalten, werden zur Leerzeile kollabiert (kein leerer Zeilenmüll). */
export function stripAnnotations(text: string): string {
  const stripped = text.replace(/%%[\s\S]*?%%/g, "");
  return stripped.replace(/^[^\S\n]+$/gm, "");
}

/** Sammelt den Inhalt aller %% … %%-Annotationen (Marker entfernt), zu einem Hinweis verbunden.
 *  Unbalancierte/halboffene %% werden ignoriert (kein Match). */
export function extractAnnotations(text: string): string {
  const out: string[] = [];
  const re = /%%([\s\S]*?)%%/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const inner = m[1]!.trim();
    if (inner) out.push(inner);
  }
  return out.join(" ");
}

/** type: aus dem Frontmatter-Block. null wenn kein Frontmatter oder kein type-Key. */
export function extractType(noteText: string): string | null {
  // Kommentarbewusst: `type: meeting # Art der Notiz` (so schreibt „Vorlage annotieren“) ist der Typ `meeting`.
  const type = parseFrontmatter(noteText, { comments: true }).data["type"];
  return typeof type === "string" ? type.trim() || null : null;
}

/** Schreibweisen von `smartapply_modus`: der dokumentierte Wert und der Name am englischen Knopf. */
const TEMPLATE_MODES: ReadonlyMap<string, ApplyMode> = new Map([
  ["deterministisch", "deterministisch"], ["deterministic", "deterministisch"], ["additiv", "additiv"], ["additive", "additiv"],
]);

/** Template-Datei → Schema: Frontmatter-Keys + geordnete Body-Überschriften (mit Platzhaltertext). */
export function parseTemplate(text: string): TemplateSpec {
  const parsed = parseFrontmatter(text, { comments: true });
  const fmGuidance = parsed.comments ?? {};

  const rawMode = parsed.data["smartapply_modus"];
  const defaultMode = typeof rawMode === "string" ? TEMPLATE_MODES.get(rawMode.trim().toLowerCase()) : undefined;
  // Meta-Key aus keys/fmDefaults entfernen, damit er nie in die Zielnotiz wandert:
  const keysFiltered = parsed.order.filter(k => k !== "smartapply_modus");
  const defaultsFiltered: Record<string, FmValue> = {};
  for (const k of keysFiltered) defaultsFiltered[k] = parsed.data[k]!;

  const body = parsed.body;
  const lines = body.split("\n");
  const sections: TemplateSection[] = [];
  let cur: { heading: string; level: number; buf: string[] } | null = null;
  const flush = (): void => {
    if (cur) {
      const buf = cur.buf.join("\n");
      sections.push({
        heading: cur.heading,
        level: cur.level,
        placeholder: stripAnnotations(buf).trim(),
        guidance: extractAnnotations(buf),
      });
    }
  };
  for (const line of lines) {
    const hm = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (hm) {
      flush();
      cur = { heading: hm[2]!, level: hm[1]!.length, buf: [] };
    } else if (cur) {
      cur.buf.push(line);
    }
  }
  flush();
  return { type: extractType(text) ?? "", keys: keysFiltered, fmDefaults: defaultsFiltered, fmGuidance, sections, ...(defaultMode ? { defaultMode } : {}), raw: text };
}

/** Emoji + Whitespace raus, lowercase — für robusten Typ/Template-Vergleich. */
function normalizeType(s: string): string {
  return s
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** Alle Markdown-Pfade unter `dir` (inkl. Unterordnern), sibling-sicher. Folder Notes
 *  (Name === Elternordner) werden ausgeschlossen — sie sind keine Vorlagen. Leeres dir → []. */
export function templateFilesUnder(mdPaths: string[], dir: string): string[] {
  const d = dir.trim();
  if (d === "") return [];
  const prefix = d.endsWith("/") ? d : d + "/";
  return mdPaths.filter(p => p.startsWith(prefix) && !isFolderNote(p));
}

/** Wie `normalizeType`, aber die Wortgrenzen bleiben stehen. */
function typeWords(s: string): string {
  return s
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Findet das Template, dessen Basename (ohne Verzeichnis/.md) zum Typ passt — emoji/case-normalisiert. Ohne genauen Treffer zählt der Name, der mit dem Typ beginnt
 *  (`meeting` → „Meeting note“), nur an der Wortgrenze und nur, wenn es genau einer ist; sonst entscheidet die Rangliste. */
export function resolveTemplateForType(type: string, templates: string[]): string | null {
  const want = normalizeType(type);
  if (!want) return null;
  const baseOf = noteName;
  const exact = templates.find(path => normalizeType(baseOf(path)) === want);
  if (exact !== undefined) return exact;
  const lead = typeWords(type);
  const starting = templates.filter(path => {
    const base = typeWords(baseOf(path));
    return base.startsWith(lead) && /^[ \-_.(]/.test(base.slice(lead.length));
  });
  return starting.length === 1 ? starting[0]! : null;
}

export type SuggestionSource = "frontmatter" | "rag" | "none";
export interface TypeSuggestion {
  type: string | null; templatePath: string | null;
  source: SuggestionSource; confidence: "no" | "likely" | "confirmed";
}
export interface DetectDeps {
  read: (p: string) => Promise<string>;
  listTemplates: () => Promise<string[]>;
  embed: (text: string) => Promise<Float32Array>;
  search: (vec: Float32Array, opts: { k: number; minSim: number; exclude: string[] }) => { path: string; score: number }[];
  typeOf: (p: string) => Promise<string | null>;
  /** Der wirksame Vorlagenordner (mit Schrägstrich am Ende): die Vorlagen selbst stimmen beim RAG-Vote nicht mit. */
  templateDir: () => Promise<string>;
}

const NONE: TypeSuggestion = { type: null, templatePath: null, source: "none", confidence: "no" };
const RAG_K = 8;
const RAG_MIN_SIM = 0.2;

/** Typ-Erkennung als Fallback-Kette (KEIN LLM): Frontmatter-type → RAG-Vote → none. */
export async function detectType(notePath: string, deps: DetectDeps): Promise<TypeSuggestion> {
  const text = await deps.read(notePath);
  const templates = await deps.listTemplates();

  // (a) Gültiges Frontmatter-type + passendes Template → bestätigt.
  const fmType = extractType(text);
  if (fmType) {
    const tpl = resolveTemplateForType(fmType, templates);
    if (tpl) return { type: fmType, templatePath: tpl, source: "frontmatter", confidence: "confirmed" };
  }

  // (b) Aktiven Body LIVE einbetten + search(vec) → gewichteter Vote über top-k Hit-Typen.
  const { body } = splitFrontmatter(text);
  try {
    const vec = await deps.embed(body);
    const hits = deps.search(vec, { k: RAG_K, minSim: RAG_MIN_SIM, exclude: [await deps.templateDir()] });
    const votes = new Map<string, number>();
    for (const h of hits) {
      let t: string | null;
      try { t = await deps.typeOf(h.path); } catch { continue; }
      if (!t) continue;
      votes.set(t, (votes.get(t) ?? 0) + h.score);
    }
    let bestType: string | null = null;
    let bestScore = -Infinity;
    for (const [t, score] of votes) {
      if (score > bestScore) { bestScore = score; bestType = t; }
    }
    if (bestType) {
      const tpl = resolveTemplateForType(bestType, templates);
      return { type: bestType, templatePath: tpl, source: "rag", confidence: "likely" };
    }
  } catch {
    // Embedder/Index offline → sauber auf none degradieren.
  }

  // (c) Nichts gefunden.
  return NONE;
}
