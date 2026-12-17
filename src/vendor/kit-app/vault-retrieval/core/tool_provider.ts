// vendored from obsidian-kit@0.159.2, src/apps/vault-retrieval/core/tool_provider.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { getLang, setLang, t, type Lang } from "../../../kit/i18n";
import type { ObjectSchema } from "../../../kit/validate-input";
import type { ProviderResult, ToolLang, ToolProviderApi } from "../../../kit/tool-provider";
import { createToolRunner, type RunnerTool, type ToolRunnerStrings } from "../../../kit/tool-runner";
import type { VaultRetrievalHit, VaultRetrievalOverrides, VaultRetrievalResult } from "../../../kit/vault-retrieval-source";
import type { NotIndexedCause } from "./retrieval_facade";

/** Werkzeug-Anbieter von vault-rag auf dem Gerüst des Kits (`pure/tool-runner`): hier stehen nur noch die zwei Werkzeuge, ihre Schemas, die Zusatzprüfung und die Sätze.
 *  Registry, Argumentprüfung (nur Schema-Felder erreichen die Quelle), Bestätigung und Fehlerwerte macht der Runner. Obsidian-frei.
 *
 *  Die Sätze wohnen hier und sind i18n (`tools.*`); sie entstehen ausschließlich synchron in `inLang`: die Sprache wird nie über ein await hinweg
 *  umgestellt, sonst sähe die Oberfläche währenddessen die Werkzeugsprache. `applyLink` ist noch kein Werkzeug. */

/** Gleiche Obergrenze wie der Zahlenfeld `k` in den Einstellungen. */
const K_MAX = 50;

export interface ToolTarget {
  search(query: string, opts?: VaultRetrievalOverrides): Promise<VaultRetrievalResult>;
  related(path: string, opts?: VaultRetrievalOverrides): Promise<VaultRetrievalResult>;
  /** Warum eine Notiz nicht im Index steht; nur gefragt, wenn `related` mit `not-indexed` antwortet. Fehlt es, bleibt die Antwort allgemein. */
  notIndexedCause?(path: string): Promise<NotIndexedCause>;
}

/** Was `run` dem Formulieren übergibt: das Ergebnis der Quelle, bei `not-indexed` samt der (nur hier ermittelten) Ursache. */
type ToolRaw = VaultRetrievalResult | { ok: false; reason: "not-indexed"; path: string; cause: NotIndexedCause };

/** Wie `ProviderResult`, aber `not-indexed` trägt zusätzlich `cause` (`frontmatter-only`: Notiz ohne Text, erst Inhalt schreiben; `pending`: der Indexer zieht nach,
 *  nochmal versuchen; fehlt es, ist die Ursache unbekannt). Ein Zusatzfeld, das der Wirt ignorieren darf; `reason`, `path` und `message` stehen in jedem Fall da. */
type RetrievalToolResult = ProviderResult | { ok: false; reason: "not-indexed"; path: string; message: string; cause: "frontmatter-only" | "pending" };

/** Führt `fn` in der gewünschten Sprache aus und stellt danach die Oberflächensprache wieder her. `fn` ist synchron — nur dann ist der Wechsel des globalen Sprachstands sicher. */
function inLang<T>(lang: ToolLang, fn: () => T): T {
  const before = getLang();
  if (before === lang) return fn();
  setLang(lang);
  try { return fn(); } finally { setLang(before); }
}

const score = (n: number): string => n.toFixed(2);
const hitLines = (hits: VaultRetrievalHit[]): string => hits.map(h => `${h.path} (${score(h.score)})`).join("\n");

/** Erwartbare Zustände der Quelle → Text fürs Modell (die Sätze aus koda-agents `formatRelatedResult`, dort deutsch hartkodiert, hier übersetzt). */
function failure(r: Exclude<ToolRaw, { ok: true }>): RetrievalToolResult {
  switch (r.reason) {
    case "no-index": return { ok: false, reason: "unavailable", detail: "no-index", message: t("tools.msg.noIndex") };
    case "offline": return { ok: false, reason: "unavailable", detail: "offline", message: t("tools.msg.offline") };
    case "paused": return { ok: false, reason: "unavailable", detail: "paused", message: t("tools.msg.paused") };
    case "not-indexed": {
      // Zwei Fälle, zwei Antworten: ohne Text bleibt die Notiz dauerhaft draußen, mit Text zieht der Indexer nach. Unbekannt: die allgemeine Antwort wie bisher.
      const cause = "cause" in r && r.cause !== "unknown" ? r.cause : undefined;
      const message = cause === "frontmatter-only" ? t("tools.msg.notIndexedEmpty", r.path)
        : cause === "pending" ? t("tools.msg.notIndexedPending", r.path)
        : t("tools.msg.notIndexed", r.path);
      return cause === undefined ? { ok: false, reason: "not-indexed", path: r.path, message } : { ok: false, reason: "not-indexed", path: r.path, message, cause };
    }
  }
}

const SEARCH_SCHEMA = (): ObjectSchema => ({
  type: "object",
  properties: {
    query: { type: "string", description: t("tools.search.query") },
    k: { type: "integer", description: t("tools.search.k"), minimum: 1, maximum: K_MAX },
  },
  required: ["query"],
});

const RELATED_SCHEMA = (): ObjectSchema => ({
  type: "object",
  properties: { path: { type: "string", description: t("tools.related.path") } },
  required: ["path"],
});

/** Die Werkzeuge. Ein Name entsteht nur hier; der Runner lehnt doppelte ab. */
export function retrievalTools(target: ToolTarget): RunnerTool[] {
  return [
    {
      name: "semantic_search",   // i18n-exempt: Werkzeug-Kennung im Protokoll, kein Anzeigetext
      writes: false,
      define: (lang) => inLang(lang, () => ({ description: t("tools.search.description"), parameters: SEARCH_SCHEMA() })),
      // Kein `check`: Typ, Pflicht (auch „nur Leerraum“ gilt als fehlend) und die Spanne von `k` prüft das Schema (code-kit `validate-input`).
      async run(args, lang) {
        const raw = await target.search(args.query as string, args.k === undefined ? undefined : { k: args.k as number });
        return inLang(lang, (): RetrievalToolResult => {
          if (!raw.ok) return failure(raw);
          if (raw.hits.length === 0) return { ok: true, content: t("tools.search.none"), data: { hits: raw.hits } };
          return { ok: true, content: `${t("tools.search.head")}\n${hitLines(raw.hits)}`, data: { hits: raw.hits } };
        });
      },
    },
    {
      name: "related_notes",   // i18n-exempt: Werkzeug-Kennung im Protokoll, kein Anzeigetext
      writes: false,
      define: (lang) => inLang(lang, () => ({ description: t("tools.related.description"), parameters: RELATED_SCHEMA() })),
      async run(args, lang) {
        const path = args.path as string;
        const r = await target.related(path);
        let raw: ToolRaw = r;
        if (!r.ok && r.reason === "not-indexed" && target.notIndexedCause) raw = { ok: false, reason: "not-indexed", path: r.path, cause: await target.notIndexedCause(path) };
        const done = raw;
        return inLang(lang, (): RetrievalToolResult => {
          if (!done.ok) return failure(done);
          if (done.hits.length === 0) return { ok: true, content: t("tools.related.none", path), data: { hits: done.hits } };
          return { ok: true, content: `${t("tools.related.head", path)}\n${hitLines(done.hits)}`, data: { hits: done.hits } };
        });
      },
    },
  ];
}

/** Die Sätze des Runners aus den `tools.msg.*`-Schlüsseln, je Aufruf in der Sprache des Wirts (Getter: der Runner liest sie synchron beim Antworten). */
function runnerStrings(lang: ToolLang): ToolRunnerStrings {
  return {
    get unknownTool() { return inLang(lang, () => t("tools.msg.unknownTool", "{name}")); },
    get badArgs() { return inLang(lang, () => t("tools.msg.badArgs", "{field}")); },
    get needsConfirm() { return inLang(lang, () => t("tools.msg.needsConfirm")); },
    get failed() { return inLang(lang, () => t("tools.msg.failed")); },
  };
}

/** `offered`: ohne Index gibt es keine Werkzeuge (ein Werkzeug, das nicht laufen kann, kostet nur Kontext). */
export function createRetrievalToolProvider(target: ToolTarget, offered: () => boolean): ToolProviderApi {
  const asLang = (l: Lang): ToolLang => (l === "de" ? "de" : "en");
  return createToolRunner({
    tools: retrievalTools(target),
    defaultLang: () => asLang(getLang()),
    strings: { de: runnerStrings("de"), en: runnerStrings("en") },
    offered,
  });
}
