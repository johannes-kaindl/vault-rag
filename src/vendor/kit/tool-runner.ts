// vendored from obsidian-kit@0.168.0, src/pure/tool-runner.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Gerüst für Werkzeug-Anbieter (W47 E3): aus einer Liste von Werkzeugen wird `tools()`/`executeTool()` des Vertrags `tool-provider`.
 *
 *  Bestes Exemplar vault-retrieval `core/tool_provider.ts` (Registry, nur Schema-Felder erreichen die Quelle). Weitere Träger: vault-crews `core/api.ts`,
 *  settings-assistant `obsidian/api.ts`, calendar-notes `core/api/tool-provider.ts`, `pure/tasknotes-provider.ts` (aus koda-agent).
 *
 *  **Sicherheitszusagen** (jede mit Test):
 *  - Ein schreibendes Werkzeug schreibt nur in `ConfirmedWrite.run`, und das ruft allein der Runner, nachdem `confirm` genau `true` geliefert hat.
 *    Fehlt `confirm`, liefert es etwas anderes oder wirft es, ist die Antwort `needs-confirm` (ohne `confirm` läuft nicht einmal `prepare`).
 *    `prepare` selbst muss nebenwirkungsfrei sein: das kann der Runner nicht prüfen.
 *  - Als lesend gilt nur `writes === false`; alles andere wird wie schreibend behandelt.
 *  - Die Argumente prüft code-kit `validate-input` gegen `parameters`; das Werkzeug bekommt NUR die oberste Ebene der Schema-Felder. Schlüsselwörter außerhalb
 *    der Teilmenge von `validate-input` (`pattern`, `maxLength`, …) prüft niemand (`unsupportedSchemaKeywords` nennt sie): dafür `check`.
 *    Verschachtelte Objekte kommen ungefiltert an.
 *  - `unavailable` wird vor der Ausführung UND nach der Bestätigung gefragt (vault-crews: Plugin während des Dialogs entladen).
 *  - `executeTool` wirft nie; die Meldung bei `failed` trägt keinen Fehlertext (er bleibt im Plugin, `onError`).
 *
 *  Benannte Unterschiede der Träger als Haken: vault-crews `unloaded` → `unavailable`; settings-assistant eigener Diff-Dialog → `prepare` liefert die Vorschau,
 *  `run` öffnet den Dialog (die Bestätigung des Wirts ersetzt ihn nicht) oder `prepare` endet selbst („nichts zu ändern“, „busy“); eigene Sätze → `strings`.
 *  Angeglichen ohne Grund zur Abweichung: ein werfendes `confirm` ist überall „nicht erteilt“ (vault-retrieval fing es nur außen als `failed`). */
import { inputIssues, validateInput, type ObjectSchema } from "./validate-input";
import { isRecord } from "./is-record";
import {
  TOOL_PROVIDER_API_VERSION,
  type ProviderCallOptions,
  type ProviderConfirmPreview,
  type ProviderResult,
  type ProviderToolDef,
  type ToolLang,
  type ToolProviderApi,
} from "./tool-provider";

export interface ToolRunnerStrings {
  unknownTool: string;
  /** `{field}` wird ersetzt. */
  badArgs: string;
  needsConfirm: string;
  failed: string;
}

export const TOOL_RUNNER_STRINGS_EN: ToolRunnerStrings = {
  unknownTool: "Unknown tool: {name}",
  badArgs: "The argument \"{field}\" is missing or invalid.",
  needsConfirm: "Nothing was written: this tool needs the user's confirmation.",
  failed: "The tool failed.",
};

export const TOOL_RUNNER_STRINGS_DE: ToolRunnerStrings = {
  unknownTool: "Unbekanntes Werkzeug: {name}",
  badArgs: "Das Argument „{field}“ fehlt oder ist ungültig.",
  needsConfirm: "Nichts geschrieben: dieses Werkzeug braucht die Bestätigung des Nutzers.",
  failed: "Das Werkzeug ist fehlgeschlagen.",
};

/** Was `prepare` eines schreibenden Werkzeugs liefert: die Vorschau für `confirm` und den Schreibschritt. */
export interface ConfirmedWrite {
  preview: ProviderConfirmPreview;
  run(): Promise<ProviderResult>;
}

interface RunnerToolBase {
  name: string;
  /** Beschreibung und Schema in der Sprache des Wirts. */
  define(lang: ToolLang): { description: string; parameters: ObjectSchema };
  /** Zusatzprüfung nach dem Schema: `null` = in Ordnung, ein Feldname (Satz aus `strings`) oder eigene Meldung. */
  check?(args: Record<string, unknown>, lang: ToolLang): string | { field: string; message: string } | null;
}

export type RunnerTool =
  | (RunnerToolBase & { writes: false; run(args: Record<string, unknown>, lang: ToolLang): Promise<ProviderResult> })
  | (RunnerToolBase & { writes: true; prepare(args: Record<string, unknown>, lang: ToolLang): Promise<ProviderResult | ConfirmedWrite> });

export interface ToolRunnerOptions {
  tools: readonly RunnerTool[];
  /** Sprache, wenn der Wirt keine nennt (Vorgabe `en`). */
  defaultLang?: () => ToolLang;
  strings?: Partial<Record<ToolLang, Partial<ToolRunnerStrings>>>;
  /** `false` → `tools()` ist leer (kein Index, keine Crew). Synchron und netzfrei. */
  offered?: () => boolean;
  /** Ein Ergebnis (meist `unavailable`) hält den Aufruf an; `null` = bereit. Darf auf „bereit“ warten. */
  unavailable?: (lang: ToolLang) => ProviderResult | null | Promise<ProviderResult | null>;
  /** Für das Log des Plugins. */
  onError?: (error: unknown, tool: string) => void;
}

/** Das erste Feld der obersten Ebene, das sich nicht kopieren lässt. */
function uncloneable(args: Record<string, unknown>): string | undefined {
  return Object.keys(args).find((key) => { try { structuredClone(args[key]); return false; } catch { return true; } });
}

export function createToolRunner(options: ToolRunnerOptions): ToolProviderApi {
  const registry = new Map<string, RunnerTool>();
  for (const tool of options.tools) {
    if (registry.has(tool.name)) throw new Error(`duplicate tool name: ${tool.name}`);
    registry.set(tool.name, tool);
  }
  const langOf = (lang: ToolLang | undefined): ToolLang => lang ?? options.defaultLang?.() ?? "en";
  const say = (lang: ToolLang): ToolRunnerStrings => ({ ...(lang === "de" ? TOOL_RUNNER_STRINGS_DE : TOOL_RUNNER_STRINGS_EN), ...options.strings?.[lang] });
  const badArgs = (lang: ToolLang, field: string, message?: string): ProviderResult =>
    ({ ok: false, reason: "bad-args", field, message: message ?? say(lang).badArgs.replace("{field}", () => field) });

  /** Obergrenze des Werkzeugnamens in der Meldung: er kommt vom Wirt. */
  const shortName = (name: string): string => (name.length > 200 ? `${name.slice(0, 200)}…` : name);

  /** Geprüfte, auf die Schema-Felder beschnittene Argumente oder das Ergebnis, das den Aufruf beendet. */
  function checked(tool: RunnerTool, args: unknown, lang: ToolLang): { args: Record<string, unknown> } | { end: ProviderResult } {
    const schema = tool.define(lang).parameters;
    const fallback = schema.required?.[0] ?? "args";
    if (!isRecord(args)) return { end: badArgs(lang, fallback) };
    // Tiefe Kopie VOR der Prüfung (Review W48): `validateInput` liest die Felder zweimal, ein Proxy oder Getter des Wirts lieferte beim zweiten Lesen
    // Ungeprüftes. Geprüft und geschrieben wird dieselbe Kopie (auch: der Wirt ändert Verschachteltes zwischen `confirm` und `run`). Nicht Kopierbares ist kein Argument.
    let copy: Record<string, unknown>;
    try { copy = structuredClone(args); } catch { return { end: badArgs(lang, uncloneable(args) ?? fallback) }; }
    const result = validateInput(schema, copy, { unknownFields: "ignore" });
    if (!result.ok) {
      const path = inputIssues(schema, copy, { unknownFields: "ignore" })[0]?.path ?? "";
      return { end: badArgs(lang, path === "" ? fallback : path) };
    }
    const value = result.value;
    const problem = tool.check?.(value, lang) ?? null;
    if (problem === null) return { args: value };
    return { end: typeof problem === "string" ? badArgs(lang, problem) : badArgs(lang, problem.field, problem.message) };
  }

  async function execute(tool: RunnerTool, rawArgs: unknown, lang: ToolLang, opts: ProviderCallOptions | undefined): Promise<ProviderResult> {
    const input = checked(tool, rawArgs, lang);
    if ("end" in input) return input.end;
    const gone = async (): Promise<ProviderResult | null> => (await options.unavailable?.(lang)) ?? null;
    const before = await gone();
    if (before) return before;
    if (tool.writes === false) return tool.run(input.args, lang);

    const denied: ProviderResult = { ok: false, reason: "needs-confirm", message: say(lang).needsConfirm };
    const confirm = opts?.confirm;
    if (typeof confirm !== "function") return denied;
    const plan = await tool.prepare(input.args, lang);
    if (!("preview" in plan)) return plan;
    let granted = false;
    try { granted = (await confirm(plan.preview)) === true; } catch { granted = false; }
    if (!granted) return denied;
    return (await gone()) ?? plan.run();
  }

  return {
    version: TOOL_PROVIDER_API_VERSION,
    tools(opts): ProviderToolDef[] {
      if (options.offered && !options.offered()) return [];
      const lang = langOf(opts?.lang);
      // Ein werfendes `define` nimmt nur sein eigenes Werkzeug aus der Liste.
      return options.tools.flatMap((tool) => {
        try { return [{ ...tool.define(lang), name: tool.name, writes: tool.writes !== false }]; }
        catch (e) { try { options.onError?.(e, tool.name); } catch { /* Log */ } return []; }
      });
    },
    async executeTool(name, args, opts): Promise<ProviderResult> {
      let lang: ToolLang = "en";
      try {
        lang = langOf(opts?.lang);
        const tool = registry.get(name);
        if (!tool) return { ok: false, reason: "unknown-tool", message: say(lang).unknownTool.replace("{name}", () => shortName(name)) };
        return await execute(tool, args, lang, opts);
      } catch (e) {
        try { options.onError?.(e, name); } catch { /* das Log darf den Vertrag nicht brechen */ }
        return { ok: false, reason: "failed", message: say(lang).failed };
      }
    },
  };
}
