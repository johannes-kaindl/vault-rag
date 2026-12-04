import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Notice, requestUrl } from "obsidian";
import VaultRagPlugin from "../src/main";
import manifest from "../manifest.json";
import { TFile, makeFakeApp, runCli } from "./vendor/kit/obsidian-mock";
import { CLI_RUN_OUTCOMES, validateCliEnvelope, validateCliStatus, type CliErrorCode } from "../src/vendor/kit/cli-contract";
import { CONTAINER_FILE, encodeContainer } from "../src/vendor/kit/index-container";
import { EMBEDDING_PAUSE_KEY } from "../src/embedding_pause";
import type { ApiResult, VaultRetrievalApi } from "../src/plugin_api";

// Die Befehle am Obsidian-CLI, verdrahtet durch das ECHTE `onload` des Plugins gegen den Kit-Mock: Index aus einem Speicher-Adapter, Embedding-Endpunkt als
// `requestUrl`-Attrappe. `runCli` ruft einen angemeldeten Handler wie das CLI (Parameter als Text, Schalter als "true"). Was nur das echte CLI zeigt, wird hier nicht behauptet.

const DIM = 256;
const MODEL = "qwen3-embedding:8b";
const INDEXED = ["Notes/Alpha.md", "Notes/Beta.md", "Notes/Gamma.md"];
const UNINDEXED = "Notes/Delta.md";

/** Alpha und Beta liegen nah beieinander (Cosinus 0.95), Gamma steht senkrecht auf beiden. */
function matrix(): Uint8Array {
  const m = new Int8Array(INDEXED.length * DIM);
  m[0] = 127;
  m[DIM] = 120; m[DIM + 1] = 40;
  m[2 * DIM + 2] = 127;
  return new Uint8Array(m.buffer);
}

function container(): ArrayBuffer {
  const head = { schema_version: 2, embedding_model: MODEL, dim: DIM, index_dim: DIM, scale: 127, count: INDEXED.length, granularity: "note", quant: "int8", built_at: "2026-01-01T00:00:00.000Z" };
  return encodeContainer(head as never, INDEXED, matrix(), INDEXED.map((): [number, number] => [1, 1]));
}

type Loaded = VaultRagPlugin & { registered: Array<() => unknown>; cliHandlers: Record<string, unknown>; api: VaultRetrievalApi };

interface Rig {
  plugin: Loaded;
  files: Map<string, ArrayBuffer | string>;
  /** Alles, was den Vault, die Plugin-Daten oder den Pause-Speicher ändern könnte. */
  writes: () => string[];
  setActive: (path: string | null) => void;
}

const loadedPlugins: Loaded[] = [];

async function load(o: { index?: boolean; pending?: string[]; withoutCli?: boolean } = {}): Promise<Rig> {
  const app = makeFakeApp();
  const files = new Map<string, ArrayBuffer | string>();
  if (o.index !== false) files.set(`_vaultrag/${CONTAINER_FILE}`, container());
  if (o.pending) files.set("_vaultrag/pending.json", JSON.stringify(o.pending));
  const log: string[] = [];
  const need = (p: string) => { const v = files.get(p); if (v === undefined) throw new Error(`no file ${p}`); return v; };
  Object.assign(app.vault.adapter, {
    read: async (p: string) => need(p),
    readBinary: async (p: string) => need(p),
    write: async (p: string, d: string) => { log.push(`write ${p}`); files.set(p, d); },
    writeBinary: async (p: string, d: ArrayBuffer) => { log.push(`writeBinary ${p}`); files.set(p, d); },
    mkdir: async (p: string) => { log.push(`mkdir ${p}`); },
    exists: async (p: string) => files.has(p),
    stat: async (p: string) => (files.has(p) ? { mtime: 1, size: 1 } : null),
    remove: async (p: string) => { log.push(`remove ${p}`); files.delete(p); },
    rename: async (a: string, b: string) => { log.push(`rename ${a} ${b}`); },
    list: async () => ({ files: [], folders: [] }),
    rmdir: async (p: string) => { log.push(`rmdir ${p}`); },
  });
  const notes: Record<string, TFile> = {};
  for (const p of [...INDEXED, UNINDEXED, "Notes/picture.png"]) notes[p] = Object.assign(new TFile(p), { stat: { ctime: 1, mtime: 1, size: 1 } });   // Stempel wie im Index: nichts gilt als veraltet
  app.vault.getAbstractFileByPath.mockImplementation((p: string) => notes[p] ?? null);
  app.vault.getMarkdownFiles.mockReturnValue(INDEXED.map((p) => notes[p]));
  app.metadataCache.getFirstLinkpathDest.mockImplementation((n: string) => notes[n] ?? Object.values(notes).find((f) => f.basename === n) ?? null);
  app.vault.modify.mockImplementation(async () => { log.push("vault.modify"); });
  app.vault.create.mockImplementation(async () => { log.push("vault.create"); return new TFile("x.md"); });
  const plugin = new (VaultRagPlugin as unknown as new (a: unknown, m: unknown) => Loaded)(app, manifest);
  if (o.withoutCli) (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
  plugin.saveData = async () => { log.push("saveData"); };
  await plugin.onload();
  loadedPlugins.push(plugin);
  await settle();
  log.length = 0;
  const set = vi.spyOn(window.localStorage, "setItem");
  const del = vi.spyOn(window.localStorage, "removeItem");
  return {
    plugin, files,
    writes: () => [...log, ...set.mock.calls.map((c) => `setItem ${String(c[0])}`), ...del.mock.calls.map((c) => `removeItem ${String(c[0])}`)],
    setActive: (p) => { app.workspace.getActiveFile.mockReturnValue(p === null ? null : notes[p]); },
  };
}

/** Die Auflösung der Endpunkte und die Startläufe laufen ohne `await` aus `onload`. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

let endpointUp = true;
/** Läuft vor jeder Embedding-Antwort (ein Test hält damit einen Lauf an). */
let vorEinbettung: ((body: string) => Promise<void>) | null = null;
const net = vi.mocked(requestUrl);

beforeEach(() => {
  endpointUp = true;
  vorEinbettung = null;
  window.localStorage.clear();
  vi.stubGlobal("activeDocument", document);
  vi.stubGlobal("activeWindow", window);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  net.mockReset();
  net.mockImplementation((async (req: { url: string; body?: string }) => {
    if (!endpointUp) throw new Error(`connect ECONNREFUSED ${req.url}`);
    if (req.url.endsWith("/v1/models")) return { status: 200, json: { data: [{ id: MODEL }] } };
    if (req.url.endsWith("/v1/embeddings")) {
      await vorEinbettung?.(req.body ?? "");
      const input = (JSON.parse(req.body ?? "{}") as { input: string[] }).input;
      return { status: 200, json: { data: input.map((_t, index) => ({ index, embedding: [1, ...Array<number>(DIM - 1).fill(0)] })) } };
    }
    return { status: 404, json: {} };
  }) as never);
});

afterEach(() => {
  for (const p of loadedPlugins.splice(0)) for (const off of p.registered) off();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Envelope {
  contract: number; ok: boolean; command: string; effect?: string; paths?: string[]; state_only?: boolean; dry_run?: boolean;
  planned?: { effect: string; paths: string[] }; data?: Record<string, unknown>; error?: { code: string; message: string; hint?: string };
}

async function json(plugin: Loaded, action: string, params: Record<string, string> = {}): Promise<Envelope> {
  const out = await runCli(plugin, `vault-retrieval:${action}`, { ...params, format: "json" });
  const parsed = JSON.parse(out) as Envelope;
  expect(validateCliEnvelope(parsed), out).toEqual([]);
  return parsed;
}
const text = (plugin: Loaded, action: string, params: Record<string, string> = {}) => runCli(plugin, `vault-retrieval:${action}`, params);
const hitPaths = (e: Envelope) => (e.data?.["hits"] as { path: string }[]).map((h) => h.path);

describe("CLI: Anmeldung", () => {
  it("onload meldet den Statusbefehl und die sechs Aktionen an, ohne Mängel", async () => {
    const { plugin } = await load();
    expect(Object.keys(plugin.cliHandlers)).toEqual(["status", "related", "search", "pause", "resume", "reindex", "reindex-cancel"].map((a) => `vault-retrieval:${a}`));
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("CLI:"));
    const fresh = new (VaultRagPlugin as unknown as new (a: unknown, m: unknown) => Loaded)(makeFakeApp(), manifest);
    Object.assign(fresh, { api: plugin.api, settings: { minSim: 0.3 } });
    const registration = (fresh as unknown as { registerCli(): { defects: string[]; commands: string[] } }).registerCli();
    expect(registration.defects).toEqual([]);
    expect(registration.commands).toHaveLength(7);
  });

  it("auf einer App ohne die API lädt das Plugin und meldet nichts an", async () => {
    const { plugin } = await load({ withoutCli: true });
    expect(plugin.api.status().indexed).toBe(true);
    expect(plugin.cliHandlers).toEqual({});
  });
});

describe("CLI: status", () => {
  it("besteht die Prüfung des Vertrags und zeigt nur kurze Werte, ohne Netz und ohne Adresse", async () => {
    const { plugin, writes } = await load({ pending: [UNINDEXED] });
    net.mockClear();
    const out = await runCli(plugin, "vault-retrieval:status", { format: "json" });
    const parsed = JSON.parse(out) as Envelope;
    expect(validateCliStatus(parsed)).toEqual([]);
    expect(parsed.data?.["state"]).toEqual({
      index_folder: "_vaultrag", reindex_done: 0, reindex_total: 0, last_reindex: "never",
      indexed: true, note_count: 3, reindexing: false, paused: false, queued_notes: 1, notes_covered: 3, notes_in_vault: 3, notes_empty: 0,
      index_healthy: true, unstamped_rows: 0, index_without_stamps: false, mcp_running: false, embedding_model: MODEL,
    });
    expect(net).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expect(out).not.toMatch(/http|11434|token/i);
    expect(await text(plugin, "status")).toContain("state note_count: 3");
  });

  // `runs.last` (Vertrag): der Status besteht mit jedem Wort der Liste; ein eigenes Wort ließe ihn als Ganzes scheitern.
  it.each(CLI_RUN_OUTCOMES)("bleibt ok, wenn der letzte Voll-Reindex mit %s endete", async (wort) => {
    const { plugin } = await load();
    (plugin as unknown as { lastReindex: string }).lastReindex = wort;
    const parsed = await json(plugin, "status");
    expect(parsed).toMatchObject({ ok: true, data: { state: { last_reindex: wort } } });
    expect(validateCliStatus(parsed)).toEqual([]);
  });

  it("kürzt einen überlangen Modellnamen auf eine Zeile bis 200 Zeichen", async () => {
    const { plugin } = await load();
    (plugin as unknown as { embeddingModelInUse: string }).embeddingModelInUse = `a\nb${"x".repeat(300)}`;
    const parsed = JSON.parse(await runCli(plugin, "vault-retrieval:status", { format: "json" })) as Envelope;
    expect(validateCliStatus(parsed)).toEqual([]);
    expect((parsed.data?.["state"] as { embedding_model: string }).embedding_model).toHaveLength(200);
  });
});

describe("CLI: related", () => {
  it("nennt zu path= die verwandten Notizen mit Ähnlichkeit, ohne Netz und ohne zu schreiben", async () => {
    const { plugin, writes } = await load();
    net.mockClear();
    const e = await json(plugin, "related", { path: "Notes/Alpha.md" });
    expect(e).toMatchObject({ ok: true, effect: "none", paths: [], data: { note: "Notes/Alpha.md", active_note: false, limit: 10, min_similarity: 0.3 } });
    expect(e.data?.["hits"]).toEqual([{ path: "Notes/Beta.md", similarity: expect.closeTo(0.949, 2) }]);
    expect(net).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    expect(await text(plugin, "related", { file: "Alpha" })).toBe("1 note related to Notes/Alpha.md.\n0.949  Notes/Beta.md");
  });

  it("limit= und min-similarity= wirken", async () => {
    const { plugin } = await load();
    const all = await json(plugin, "related", { path: "Notes/Alpha.md", "min-similarity": "-1" });
    expect(hitPaths(all)).toEqual(["Notes/Beta.md", "Notes/Gamma.md"]);
    const one = await json(plugin, "related", { path: "Notes/Alpha.md", "min-similarity": "-1", limit: "1" });
    expect(hitPaths(one)).toEqual(["Notes/Beta.md"]);
    const none = await json(plugin, "related", { path: "Notes/Alpha.md", "min-similarity": "0.99" });
    expect(hitPaths(none)).toEqual([]);
  });

  it("ohne Angabe gilt die aktive Notiz, und die Antwort sagt das; eine genannte Notiz geht vor", async () => {
    const { plugin, setActive } = await load();
    setActive("Notes/Beta.md");
    const active = await json(plugin, "related");
    expect(active.data).toMatchObject({ note: "Notes/Beta.md", active_note: true });
    expect(await text(plugin, "related")).toContain("related to Notes/Beta.md (the active note)");
    expect((await json(plugin, "related", { path: "Notes/Alpha.md" })).data).toMatchObject({ note: "Notes/Alpha.md", active_note: false });
  });

  it.each([null, "Notes/picture.png"])("ohne Angabe und ohne offene Notiz (aktiv: %s) ist es usage", async (active) => {
    const { plugin, setActive } = await load();
    setActive(active);
    expect((await json(plugin, "related")).error?.code).toBe("usage");
  });

  it.each([
    [{ limit: "0" }], [{ limit: "101" }], [{ limit: "2.5" }], [{ limit: "many" }], [{ limit: "" }],
    [{ "min-similarity": "2" }], [{ "min-similarity": "-1.5" }], [{ "min-similarity": "close" }], [{ depth: "3" }], [{ folder: "Notes" }],
  ])("weist %o als usage ab", async (params) => {
    const { plugin } = await load();
    expect((await json(plugin, "related", { path: "Notes/Alpha.md", ...params })).error?.code).toBe("usage");
  });

  it("limit=100 ist noch erlaubt", async () => {
    const { plugin } = await load();
    expect((await json(plugin, "related", { path: "Notes/Alpha.md", limit: "100" })).ok).toBe(true);
  });

  it("eine Datei, die es nicht gibt, ist not-found", async () => {
    const { plugin } = await load();
    expect((await json(plugin, "related", { path: "Notes/Nowhere.md" })).error?.code).toBe("not-found");
  });
});

describe("CLI: search", () => {
  it("schickt die Anfrage an den Endpunkt und nennt Treffer ohne Textauszug", async () => {
    const { plugin, writes } = await load();
    net.mockClear();
    const e = await json(plugin, "search", { query: "garden plan", limit: "2" });
    expect(e).toMatchObject({ ok: true, effect: "none", paths: [], data: { query: "garden plan", limit: 2 } });
    expect(e.data?.["hits"]).toEqual([{ path: "Notes/Alpha.md", similarity: expect.closeTo(1, 2) }, { path: "Notes/Beta.md", similarity: expect.closeTo(0.949, 2) }]);
    expect(net.mock.calls.some((c) => (c[0] as { url: string }).url.endsWith("/v1/embeddings"))).toBe(true);
    expect(writes()).toEqual([]);
    expect(await text(plugin, "search", { query: "garden plan", limit: "1" })).toBe('1 note in the index for the query "garden plan".\n1.000  Notes/Alpha.md');
  });

  it.each([[{}], [{ query: "" }], [{ query: "   " }]])("ohne Anfrage (%o) ist es usage", async (params) => {
    const { plugin } = await load();
    net.mockClear();
    expect((await json(plugin, "search", params)).error?.code).toBe("usage");
    expect(net).not.toHaveBeenCalled();
  });

  it("ein geworfener Fehler geht ohne seinen Wortlaut hinaus", async () => {
    const { plugin } = await load();
    plugin.api.search = async () => { throw new Error("connect ECONNREFUSED http://127.0.0.1:11434 Bearer abc"); };
    const out = await runCli(plugin, "vault-retrieval:search", { query: "x", format: "json" });
    expect((JSON.parse(out) as Envelope).error?.code).toBe("failed");
    expect(out).not.toMatch(/11434|abc/);
  });
});

describe("CLI: jeder reason der Plugin-API hat seinen Code", () => {
  type Reason = Extract<ApiResult, { ok: false }>["reason"];
  /** `Record<Reason, …>`: ein neuer reason bricht `typecheck:test`, bis er hier mit seinem Fall steht. */
  const cases: Record<Reason, { code: CliErrorCode; hint: RegExp; run: () => Promise<{ envelope: Envelope; raw: string }> }> = {
    "no-index": { code: "refused", hint: /Reindex vault/, run: () => answer({ index: false }, "search", { query: "x" }) },
    paused: { code: "refused", hint: /vault-retrieval:resume/, run: () => answer({}, "search", { query: "x" }, () => { window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1"); net.mockClear(); }) },
    offline: { code: "failed", hint: /settings/, run: () => answer({}, "search", { query: "x" }, () => { endpointUp = false; }) },
    "not-indexed": { code: "refused", hint: /Complete index/, run: () => answer({}, "related", { path: UNINDEXED }) },
  };

  async function answer(o: Parameters<typeof load>[0], action: string, params: Record<string, string>, arrange?: () => void) {
    const { plugin } = await load(o);
    arrange?.();
    const raw = await runCli(plugin, `vault-retrieval:${action}`, { ...params, format: "json" });
    return { envelope: JSON.parse(raw) as Envelope, raw };
  }

  it.each(Object.entries(cases))("%s", async (_reason, c) => {
    const { envelope, raw } = await c.run();
    expect(validateCliEnvelope(envelope)).toEqual([]);
    expect(envelope.error?.code).toBe(c.code);
    expect(envelope.error?.hint).toMatch(c.hint);
    expect(envelope.effect).toBeUndefined();
    expect(raw).not.toMatch(/http|11434/);
  });

  it("pausiert geht keine Anfrage hinaus", async () => {
    await cases.paused.run();
    expect(net).not.toHaveBeenCalled();
  });

  it("related ohne Index ist ebenfalls refused", async () => {
    const { envelope } = await answer({ index: false }, "related", { path: "Notes/Alpha.md" });
    expect(envelope.error?.code).toBe("refused");
  });

  it("related bleibt während der Pause verfügbar", async () => {
    const { envelope } = await answer({}, "related", { path: "Notes/Alpha.md" }, () => { window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1"); });
    expect(envelope.ok).toBe(true);
  });
});

describe("CLI: pause und resume", () => {
  it("der Probelauf der Pause schreibt nichts und sagt, was der Lauf täte", async () => {
    const { plugin, writes } = await load();
    const e = await json(plugin, "pause", { "dry-run": "true" });
    expect(e).toMatchObject({ ok: true, effect: "none", dry_run: true, state_only: true, planned: { effect: "changed", paths: [] } });
    expect(writes()).toEqual([]);
    expect(plugin.embeddingPaused()).toBe(false);
    expect(await text(plugin, "pause", { "dry-run": "true" })).toBe("(dry run, nothing written) Would pause embedding on this machine (all vaults).");
  });

  it("pause schreibt genau die Pause-Marke und keine Datei", async () => {
    const { plugin, writes } = await load();
    const e = await json(plugin, "pause");
    expect(e).toMatchObject({ ok: true, effect: "changed", paths: [], state_only: true, data: { paused: true, was_paused: false } });
    expect(writes()).toEqual([`setItem ${EMBEDDING_PAUSE_KEY}`]);
    expect(plugin.embeddingPaused()).toBe(true);
    expect(plugin.api.status().paused).toBe(true);
  });

  it("schon pausiert ist unchanged und schreibt nicht", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin, writes } = await load();
    expect(await json(plugin, "pause")).toMatchObject({ ok: true, effect: "unchanged", data: { paused: true, was_paused: true } });
    expect((await json(plugin, "pause", { "dry-run": "true" })).planned?.effect).toBe("unchanged");
    expect(writes()).toEqual([]);
  });

  it("der Probelauf des Fortsetzens schreibt nichts, bettet nichts ein und zählt die Warteschlange", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin, writes } = await load({ pending: [UNINDEXED] });
    net.mockClear();
    const e = await json(plugin, "resume", { "dry-run": "true" });
    await settle();
    expect(e).toMatchObject({ planned: { effect: "changed", paths: [] }, data: { paused: false, was_paused: true, queued_notes: 1 } });
    expect(await text(plugin, "resume", { "dry-run": "true" })).toContain("1 queued note would then be embedded.");
    expect(writes()).toEqual([]);
    expect(net).not.toHaveBeenCalled();
    expect(plugin.embeddingPaused()).toBe(true);
  });

  it("resume hebt die Pause auf und nennt die wartenden Notizen", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin } = await load({ pending: [UNINDEXED] });
    expect((await text(plugin, "resume")).split("\n")[0]).toBe("Resumed embedding on this machine (all vaults). 1 queued note will now be embedded.");
    expect(plugin.embeddingPaused()).toBe(false);
  });

  it("resume ohne Warteschlange ändert nur die Marke; ohne Pause ist es unchanged", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin, writes } = await load();
    expect(await json(plugin, "resume")).toMatchObject({ effect: "changed", paths: [], state_only: true });
    await settle();
    expect(writes()).toEqual([`removeItem ${EMBEDDING_PAUSE_KEY}`]);
    expect(await json(plugin, "resume")).toMatchObject({ effect: "unchanged", data: { paused: false, was_paused: false } });
  });

  it("resume nennt den Index-Ordner, in dem die freigegebene Arbeit schreibt: im Lauf, im Probelauf und als Textzeile", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin } = await load();
    const dry = await json(plugin, "resume", { "dry-run": "true" });
    expect(dry.data?.["writes_to"]).toEqual({ place: "_vaultrag", description: expect.stringContaining("index folder") });
    expect(await text(plugin, "resume", { "dry-run": "true" })).toContain("Work this releases goes on in the background and writes in the vault under _vaultrag: ");
    const run = await json(plugin, "resume");
    expect(run).toMatchObject({ contract: 1, effect: "changed", paths: [], state_only: true, data: { writes_to: { place: "_vaultrag" } } });
  });

  it("resume: der genannte Ort folgt dem eingestellten Index-Ordner", async () => {
    window.localStorage.setItem(EMBEDDING_PAUSE_KEY, "1");
    const { plugin } = await load();
    (plugin as unknown as { settings: { indexDir: string } }).settings.indexDir = "ablage/index";
    expect((await json(plugin, "resume")).data?.["writes_to"]).toMatchObject({ place: "ablage/index" });
  });

  it("ohne Freigabe wird kein Ort genannt: resume ohne Pause, und pause selbst", async () => {
    const { plugin } = await load();
    expect((await json(plugin, "resume")).data).not.toHaveProperty("writes_to");
    expect((await json(plugin, "pause", { "dry-run": "true" })).data).not.toHaveProperty("writes_to");
    expect((await json(plugin, "pause")).data).not.toHaveProperty("writes_to");
  });

  it("ein gesperrter Speicher ist failed und hat nichts geändert", async () => {
    const { plugin } = await load();
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("QuotaExceededError"); });
    const e = await json(plugin, "pause");
    expect(e).toMatchObject({ ok: false, effect: "unchanged", paths: [], error: { code: "failed" } });
    expect(plugin.embeddingPaused()).toBe(false);
  });

  it.each([[{ path: "Notes/Alpha.md" }], [{ all: "true" }], [{ yes: "true" }]])("nimmt %o nicht an", async (params) => {
    const { plugin, writes } = await load();
    expect((await json(plugin, "pause", params)).error?.code).toBe("usage");
    expect(writes()).toEqual([]);
  });
});

describe("Neuaufbau am echten Plugin (Kern für den CLI-Anschluss)", () => {
  const meldungen = () => (Notice as unknown as { instances: { message: string }[] }).instances.map((n) => n.message);
  const befehl = (plugin: Loaded, id: string) => (plugin as unknown as { commands: { id: string; callback(): void }[] }).commands.find((c) => c.id === id)!;

  it("von zwei gleichzeitigen Starts läuft einer", async () => {
    const { plugin, files } = await load();
    for (const p of INDEXED) files.set(p, `# ${p}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz.`);
    const p = plugin as unknown as { reindexVault(): Promise<boolean> };
    expect(await Promise.all([p.reindexVault(), p.reindexVault()])).toEqual([true, false]);
    expect(meldungen()).toContain("A full reindex is already running.");
    expect(plugin.api.status().reindexing).toBe(false);
    expect(await p.reindexVault()).toBe(true);
  });

  it("der Befehl zum Abbrechen sagt ohne Lauf, dass keiner läuft, und schweigt während eines Starts", async () => {
    const { plugin } = await load();
    const vorher = meldungen().length;
    befehl(plugin, "cancel-reindex").callback();
    expect(meldungen().slice(vorher)).toEqual(["No vault indexing is running right now."]);
    const lauf = (plugin as unknown as { reindexVault(): Promise<boolean> }).reindexVault();
    befehl(plugin, "cancel-reindex").callback();
    expect(await lauf).toBe(false);
    expect(meldungen().slice(vorher)).toEqual(["No vault indexing is running right now.", "Full reindex cancelled before it started."]);
  });
});

/** Hält jede Embedding-Anfrage, die eine Notiz trägt, bis `auf()`; Ping und Modelliste antworten weiter. */
function embeddingTor() {
  let auf!: () => void;
  const zu = new Promise<void>((r) => { auf = r; });
  const anfragen: number[] = [];
  vorEinbettung = async (body) => {
    if (body.includes("Ein Inhalt")) { anfragen.push(1); await zu; }
  };
  return { auf, anfragen };
}

interface Laeufe {
  reindexVault(): Promise<boolean>;
  healVault(): Promise<void>;
  startReindex(): Promise<{ started: boolean; reason?: string; finished?: Promise<void> }>;
  attemptAutoHeal(): Promise<void>;
  listBackups(): Promise<{ name: string }[]>;
  backupsRoot(): string;
  indexHealthy: boolean;
  autoHealAttempted: boolean;
}

async function mitLuecke(): Promise<Rig & { p: Laeufe }> {
  const rig = await load();
  for (const p of [...INDEXED, UNINDEXED]) rig.files.set(p, `# ${p}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz.`);
  const app = (rig.plugin as unknown as { app: ReturnType<typeof makeFakeApp> }).app;
  app.vault.getMarkdownFiles.mockReturnValue([...INDEXED, UNINDEXED].map((n) => app.vault.getAbstractFileByPath(n)));
  return { ...rig, p: rig.plugin as unknown as Laeufe };
}

const bisAnfrage = async (anfragen: number[]) => { for (let i = 0; i < 50 && anfragen.length === 0; i++) await settle(); expect(anfragen.length).toBeGreaterThan(0); };

describe("Nachzug und Voll-Reindex weisen einander ab", () => {
  const meldungen = () => (Notice as unknown as { instances: { message: string }[] }).instances.map((n) => n.message);

  it("während des Nachzugs: kein Voll-Reindex und kein zweiter Nachzug; danach geht beides wieder", async () => {
    const { p, writes } = await mitLuecke();
    const tor = embeddingTor();
    const nachzug = p.healVault();
    await bisAnfrage(tor.anfragen);
    const vorher = meldungen().length;
    expect(await p.startReindex()).toEqual({ started: false, reason: "healing" });
    expect(await p.reindexVault()).toBe(false);
    await p.healVault();
    expect(meldungen().slice(vorher)).toEqual([
      "Missing notes are being added to the index right now. Start the full reindex when that is done.",
      "Missing notes are already being added to the index.",
    ]);
    expect(tor.anfragen).toHaveLength(1);
    tor.auf();
    await nachzug;
    expect(writes()).toContain(`writeBinary _vaultrag/${CONTAINER_FILE}`);
    expect(await p.reindexVault()).toBe(true);
  });

  it("während des Voll-Reindex: kein Nachzug, mit Meldung", async () => {
    const { p } = await mitLuecke();
    const tor = embeddingTor();
    const lauf = p.reindexVault();
    await bisAnfrage(tor.anfragen);
    const vorher = meldungen().length;
    await p.healVault();
    expect(meldungen().slice(vorher)).toEqual(["A full reindex is running; it covers the missing notes."]);
    expect(tor.anfragen).toHaveLength(1);
    tor.auf();
    expect(await lauf).toBe(true);
  });

  it("ein Nachzug, der scheitert, gibt den Platz wieder frei", async () => {
    const { p } = await mitLuecke();
    (p as unknown as { runHeal(): Promise<void> }).runHeal = async () => { throw new Error("kaputt"); };
    await expect(p.healVault()).rejects.toThrow("kaputt");
    expect(await p.reindexVault()).toBe(true);
  });

  /** Die Auto-Heal-Kaskade am echten Plugin: defekter Stand (von Hand gesetzt), ein CRC-gültiges Backup, eine fehlende Notiz. */
  async function mitBackup() {
    const rig = await mitLuecke();
    rig.files.set(`bk/2026-01-01T00-00-00-000Z/${CONTAINER_FILE}`, container());
    rig.p.listBackups = async () => [{ name: "2026-01-01T00-00-00-000Z" }];
    rig.p.backupsRoot = () => "bk";
    return rig;
  }

  it("die Auto-Heal-Kaskade weicht einem laufenden Voll-Reindex und gibt ihren Versuch frei", async () => {
    const { p, writes } = await mitBackup();
    const tor = embeddingTor();
    const lauf = p.reindexVault();
    await bisAnfrage(tor.anfragen);
    p.indexHealthy = false;
    await p.attemptAutoHeal();
    expect(tor.anfragen).toHaveLength(1);
    expect(writes().filter((w) => w.includes(CONTAINER_FILE))).toEqual([]);
    expect(p.autoHealAttempted).toBe(false);
    tor.auf();
    expect(await lauf).toBe(true);
  });

  it("während die Kaskade nachzieht, wird der Voll-Reindex abgewiesen; danach nicht mehr", async () => {
    const { p } = await mitBackup();
    const tor = embeddingTor();
    p.indexHealthy = false;
    const heilung = p.attemptAutoHeal();
    await bisAnfrage(tor.anfragen);
    expect(await p.startReindex()).toEqual({ started: false, reason: "healing" });
    tor.auf();
    await heilung;
    expect(p.indexHealthy).toBe(true);
    expect(await p.reindexVault()).toBe(true);
  });
});

const stateOfStatus = async (plugin: Loaded) => {
  const parsed = JSON.parse(await runCli(plugin, "vault-retrieval:status", { format: "json" })) as Envelope;
  expect(validateCliStatus(parsed)).toEqual([]);
  return parsed.data?.["state"] as Record<string, unknown>;
};
const einbettungen = () => net.mock.calls.filter((c) => (c[0] as { url: string }).url.endsWith("/v1/embeddings"));
const indexSchreibt = (writes: string[]) => writes.filter((w) => w.includes(CONTAINER_FILE));

/** `anzahl` Notizen mit Text: mehr als eine Gruppe (32 Abschnitte), damit ein Abbruch eine Grenze hat. */
async function mitVielen(anzahl: number) {
  const rig = await load();
  const app = (rig.plugin as unknown as { app: ReturnType<typeof makeFakeApp> }).app;
  const viele = Array.from({ length: anzahl }, (_, i) => Object.assign(new TFile(`Many/n${String(i).padStart(3, "0")}.md`), { stat: { ctime: 1, mtime: 1, size: 1 } }));
  for (const f of viele) rig.files.set(f.path, `# ${f.path}\nEin Inhalt, lang genug für genau einen Chunk in der Notiz.`);
  app.vault.getMarkdownFiles.mockReturnValue(viele);
  return { ...rig, p: rig.plugin as unknown as Laeufe };
}

const bisRuhe = async (plugin: Loaded) => {
  for (let i = 0; i < 200; i++) { if ((await stateOfStatus(plugin))["reindexing"] === false) return; await settle(); }
  throw new Error("der Lauf endet nicht");
};

const abbrechenBefehl = (plugin: Loaded) => (plugin as unknown as { commands: { id: string; callback(): void }[] }).commands.find((c) => c.id === "cancel-reindex")!.callback();
const alleMeldungen = () => (Notice as unknown as { instances: { message: string }[] }).instances.map((n) => n.message);

/** Der Nachzug ist seit code-kit 0.104.0 abbrechbar (`healMissing` endet vor der nächsten Notiz): Befehl und Entladen müssen ihn erreichen. */
describe("Abbruch erreicht den Nachzug", () => {
  async function mitBackupUndVielen() {
    const rig = await mitVielen(100);
    rig.files.set(`bk/2026-01-01T00-00-00-000Z/${CONTAINER_FILE}`, container());
    rig.p.listBackups = async () => [{ name: "2026-01-01T00-00-00-000Z" }];
    rig.p.backupsRoot = () => "bk";
    rig.p.indexHealthy = false;
    return rig;
  }

  it.each([["Befehl", abbrechenBefehl], ["Entladen", (plugin: Loaded) => plugin.onunload()]] as const)("%s: der manuelle Nachzug endet vor der nächsten Notiz, behält das Ergänzte und meldet den Abbruch", async (_wie, abbrechen) => {
    const { plugin, p, writes } = await mitVielen(100);
    const tor = embeddingTor();
    const nachzug = p.healVault();
    await bisAnfrage(tor.anfragen);
    const vorher = alleMeldungen().length;
    abbrechen(plugin);
    expect(alleMeldungen().slice(vorher)).toEqual([]);
    tor.auf();
    await nachzug;
    expect(tor.anfragen).toHaveLength(1);
    expect(plugin.api.status().noteCount).toBe(INDEXED.length + 1);
    expect(indexSchreibt(writes()).length).toBeGreaterThan(0);
    expect(alleMeldungen()).toContain("Completion stopped: 1 of 100 notes added, the rest is still missing.");
  });

  it("Abbruch, bevor der Nachzug zu rechnen beginnt: nichts gesendet, nichts geschrieben, mit Meldung", async () => {
    const { plugin, p, writes } = await mitVielen(5);
    let auf!: () => void;
    const zu = new Promise<void>((r) => { auf = r; });
    (plugin as unknown as { embedderReady(): Promise<boolean> }).embedderReady = async () => { await zu; return true; };
    const tor = embeddingTor();
    const nachzug = p.healVault();
    await settle();
    abbrechenBefehl(plugin);
    tor.auf();
    auf();
    await nachzug;
    expect(tor.anfragen).toHaveLength(0);
    expect(indexSchreibt(writes())).toEqual([]);
    expect(alleMeldungen()).toContain("Completion cancelled before it started.");
  });

  it.each([["Befehl", abbrechenBefehl], ["Entladen", (plugin: Loaded) => plugin.onunload()]] as const)("%s: ein abgebrochener Auto-Heal schreibt nichts, der Schreibschutz bleibt", async (_wie, abbrechen) => {
    const { plugin, p, writes } = await mitBackupUndVielen();
    const tor = embeddingTor();
    const heilung = p.attemptAutoHeal();
    await bisAnfrage(tor.anfragen);
    abbrechen(plugin);
    tor.auf();
    await heilung;
    expect(tor.anfragen).toHaveLength(1);
    expect(indexSchreibt(writes())).toEqual([]);
    expect(p.indexHealthy).toBe(false);
    expect((plugin as unknown as { liveIndexer: { isReady(): boolean } }).liveIndexer.isReady()).toBe(false);
    expect(alleMeldungen().at(-1)).toContain("Automatic recovery incomplete");
  });

  it("Kontrolle: ohne Abbruch zieht die Kaskade alle Notizen nach und schreibt", async () => {
    const { p, writes } = await mitBackupUndVielen();
    await p.attemptAutoHeal();
    expect(p.indexHealthy).toBe(true);
    expect(indexSchreibt(writes()).length).toBeGreaterThan(0);
  });
});

describe("CLI: reindex", () => {
  it("die Beschreibung trägt Rückfrage, Schreibort und Lauf", async () => {
    const { plugin } = await load();
    const parsed = JSON.parse(await runCli(plugin, "vault-retrieval:status", { format: "json" })) as Envelope;
    const actions = parsed.data?.["actions"] as Record<string, unknown>[];
    const byName = (n: string) => actions.find((a) => a["name"] === `vault-retrieval:${n}`)!;
    expect(byName("reindex")).toMatchObject({ writes: true, confirm: "overwrite", writes_to: { state: "index_folder" }, runs: { state: "reindexing", cancel: "vault-retrieval:reindex-cancel", last: "last_reindex" } });
    expect(byName("reindex-cancel")).toMatchObject({ writes: true, state_only: true });
  });

  it("der Start vom CLI verlangt kein Angebot für einen gehaltenen Lauf", async () => {
    const { plugin, p } = await mitLuecke();
    const start = vi.spyOn(p, "startReindex");
    await json(plugin, "reindex", { overwrite: "true" });
    expect(start.mock.calls).toEqual([[]]);
    await bisRuhe(plugin);
  });

  it("ohne overwrite: refused mit der Vorschau, nichts geschrieben, nichts gestartet, nichts gesendet", async () => {
    const { plugin, writes } = await mitLuecke();
    net.mockClear();
    const e = await json(plugin, "reindex");
    expect(e.ok).toBe(false);
    expect(e.error?.code).toBe("refused");
    expect(e.data).toEqual({ notes: 4, model: MODEL, planned: { effect: "started", paths: [] } });
    expect((await stateOfStatus(plugin))["reindexing"]).toBe(false);
    expect(net.mock.calls).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it("Probelauf plant started, ohne zu schreiben oder zu senden", async () => {
    const { plugin, writes } = await mitLuecke();
    net.mockClear();
    const e = await json(plugin, "reindex", { "dry-run": "true" });
    expect(e).toMatchObject({ ok: true, effect: "none", dry_run: true, planned: { effect: "started", paths: [] }, data: { notes: 4, model: MODEL } });
    expect(net.mock.calls).toEqual([]);
    expect(writes()).toEqual([]);
    expect((await stateOfStatus(plugin))["reindexing"]).toBe(false);
  });

  it("mit overwrite: antwortet started, während der Lauf rechnet; zweiter Start refused; danach steht ok im Zustand", async () => {
    const { plugin, writes } = await mitLuecke();
    const tor = embeddingTor();
    const e = await json(plugin, "reindex", { overwrite: "true" });
    expect(e).toMatchObject({ ok: true, effect: "started", paths: [], data: { notes: 4, model: MODEL } });
    await bisAnfrage(tor.anfragen);
    expect(await stateOfStatus(plugin)).toMatchObject({ reindexing: true, reindex_done: 0, reindex_total: 4, last_reindex: "never" });
    for (const params of [{ overwrite: "true" }, {}, { "dry-run": "true" }] as Record<string, string>[]) {
      const zweiter = await json(plugin, "reindex", params);
      expect(zweiter.error?.code, JSON.stringify(params)).toBe("refused");
      expect(zweiter.error?.message).toBe("a full reindex is already running");
    }
    expect(tor.anfragen).toHaveLength(1);
    expect(indexSchreibt(writes())).toEqual([]);
    tor.auf();
    await bisRuhe(plugin);
    expect(await stateOfStatus(plugin)).toMatchObject({ reindexing: false, reindex_done: 0, reindex_total: 0, last_reindex: "ok" });
    expect(indexSchreibt(writes()).length).toBeGreaterThan(0);
    expect((await json(plugin, "reindex", { overwrite: "true" })).effect).toBe("started");
    await bisRuhe(plugin);
  });

  it("pausiert: refused mit Hinweis auf resume, auch im Probelauf, nichts gesendet", async () => {
    const { plugin, writes } = await mitLuecke();
    await json(plugin, "pause");
    net.mockClear();
    const vorher = writes().length;
    for (const params of [{ overwrite: "true" }, { "dry-run": "true" }] as Record<string, string>[]) {
      const e = await json(plugin, "reindex", params);
      expect(e.error?.code).toBe("refused");
      expect(e.error?.hint).toContain("vault-retrieval:resume");
    }
    expect(net.mock.calls).toEqual([]);
    expect(writes()).toHaveLength(vorher);
    expect((await stateOfStatus(plugin))["reindexing"]).toBe(false);
  });

  it("während fehlende Notizen nachgezogen werden: refused, auch im Probelauf und ohne overwrite; reindexing bleibt falsch", async () => {
    const { plugin, p } = await mitLuecke();
    const tor = embeddingTor();
    const nachzug = p.healVault();
    await bisAnfrage(tor.anfragen);
    expect(plugin.api.status().reindexing).toBe(true);
    expect(await stateOfStatus(plugin)).toMatchObject({ reindexing: false, reindex_total: 0 });
    for (const params of [{ overwrite: "true" }, {}, { "dry-run": "true" }] as Record<string, string>[]) {
      expect((await json(plugin, "reindex", params)).error, JSON.stringify(params)).toMatchObject({ code: "refused", message: "missing notes are being added to the index right now" });
    }
    tor.auf();
    await nachzug;
  });

  it("reindex-cancel lässt den Nachzug laufen: er zieht alle fehlenden Notizen nach", async () => {
    const { plugin, p } = await mitVielen(100);
    const tor = embeddingTor();
    const nachzug = p.healVault();
    await bisAnfrage(tor.anfragen);
    expect((await json(plugin, "reindex-cancel")).effect).toBe("unchanged");
    tor.auf();
    await nachzug;
    expect(plugin.api.status().noteCount).toBe(INDEXED.length + 100);
  });

  it("Endpunkt antwortet nicht: failed ohne Adresse, nichts geschrieben", async () => {
    const { plugin, writes } = await mitLuecke();
    endpointUp = false;
    const out = await runCli(plugin, "vault-retrieval:reindex", { overwrite: "true", format: "json" });
    const e = JSON.parse(out) as Envelope;
    expect(e).toMatchObject({ ok: false, effect: "unchanged", error: { code: "failed" } });
    expect(out).not.toMatch(/localhost|127\.0\.0\.1|http/);
    expect(indexSchreibt(writes())).toEqual([]);
    expect((await stateOfStatus(plugin))["reindexing"]).toBe(false);
  });

  it("Abbruch, bevor der Lauf begann: refused", async () => {
    const { plugin } = await mitLuecke();
    let auf!: () => void;
    const zu = new Promise<void>((r) => { auf = r; });
    (plugin as unknown as { embedderReady(): Promise<boolean> }).embedderReady = async () => { await zu; return true; };
    const lauf = json(plugin, "reindex", { overwrite: "true" });
    await settle();
    expect((await json(plugin, "reindex-cancel")).effect).toBe("changed");
    auf();
    expect((await lauf).error).toMatchObject({ code: "refused", message: "the run was cancelled before it began" });
  });

  it("ein geworfener Fehler beim Start geht nicht mit seinem Wortlaut hinaus", async () => {
    const { plugin } = await mitLuecke();
    (plugin as unknown as { embedderReady(): Promise<boolean> }).embedderReady = async () => { throw new Error("connect http://10.0.0.5:1234 refused"); };
    const out = await runCli(plugin, "vault-retrieval:reindex", { overwrite: "true", format: "json" });
    expect((JSON.parse(out) as Envelope).error?.code).toBe("failed");
    expect(out).not.toContain("10.0.0.5");
  });

  it("ohne Notizen: unchanged, kein Lauf", async () => {
    const { plugin, writes } = await load();
    (plugin as unknown as { app: ReturnType<typeof makeFakeApp> }).app.vault.getMarkdownFiles.mockReturnValue([]);
    net.mockClear();
    for (const params of [{ overwrite: "true" }, {}] as Record<string, string>[]) expect(await json(plugin, "reindex", params)).toMatchObject({ ok: true, effect: "unchanged" });
    expect((await json(plugin, "reindex", { "dry-run": "true" })).planned?.effect).toBe("unchanged");
    expect(net.mock.calls).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it("einzelne Notizen ließen sich nicht einbetten: incomplete; keine einzige oder der Index ließ sich nicht schreiben: failed", async () => {
    const { plugin, files } = await mitLuecke();
    files.delete(UNINDEXED);
    await json(plugin, "reindex", { overwrite: "true" });
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("incomplete");
    vorEinbettung = async (body) => { if (body.includes("Ein Inhalt")) throw new Error("down"); };
    await json(plugin, "reindex", { overwrite: "true" });
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("failed");
    vorEinbettung = null;
    await json(plugin, "reindex", { overwrite: "true" });
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("incomplete");
    (plugin as unknown as { app: ReturnType<typeof makeFakeApp> }).app.vault.adapter.writeBinary = (async () => { throw new Error("disk full"); }) as never;
    await json(plugin, "reindex", { overwrite: "true" });
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("failed");
  });

  it("nimmt weder delete noch einen Geltungsbereich", async () => {
    const { plugin } = await load();
    for (const params of [{ delete: "true" }, { folder: "Notes" }, { vault: "x" }] as Record<string, string>[]) expect((await json(plugin, "reindex", params)).error?.code).toBe("usage");
  });
});

describe("CLI: reindex-cancel", () => {
  it("ohne Lauf: unchanged, auch im Probelauf, nichts geschrieben", async () => {
    const { plugin, writes } = await load();
    expect(await json(plugin, "reindex-cancel")).toMatchObject({ ok: true, effect: "unchanged", paths: [], state_only: true });
    expect((await json(plugin, "reindex-cancel", { "dry-run": "true" })).planned?.effect).toBe("unchanged");
    expect(writes()).toEqual([]);
  });

  it("im Lauf: der Probelauf bricht nicht ab; der echte Aufruf meldet changed, und der Lauf endet als cancelled", async () => {
    const { plugin } = await mitVielen(100);
    const tor = embeddingTor();
    await json(plugin, "reindex", { overwrite: "true" });
    await bisAnfrage(tor.anfragen);
    const probe = await json(plugin, "reindex-cancel", { "dry-run": "true" });
    expect(probe).toMatchObject({ effect: "none", planned: { effect: "changed", paths: [] }, data: { done: 0, total: 100 } });
    tor.auf();
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("ok");

    const tor2 = embeddingTor();
    await json(plugin, "reindex", { overwrite: "true" });
    await bisAnfrage(tor2.anfragen);
    expect(await json(plugin, "reindex-cancel")).toMatchObject({ ok: true, effect: "changed", paths: [], state_only: true, data: { done: 0, total: 100 } });
    tor2.auf();
    await bisRuhe(plugin);
    expect((await stateOfStatus(plugin))["last_reindex"]).toBe("cancelled");
    expect(tor2.anfragen).toHaveLength(1);
  });
});

describe("CLI: Parameter nach dem Kit-Helfer", () => {
  it("fehlendes query, Brüche bei limit und vault= hinter dem Befehl sind usage im Umschlag", async () => {
    const { plugin } = await load();
    expect((await json(plugin, "search", {})).error?.code).toBe("usage");
    for (const limit of ["1.5", "", "true", "0x2"]) expect((await json(plugin, "related", { path: "Notes/Alpha.md", limit })).error?.code, limit).toBe("usage");
    expect((await json(plugin, "related", { path: "Notes/Alpha.md", vault: "x" })).error?.code).toBe("usage");
  });

  it("ein langer Modellname und Index-Ordner stehen gekürzt und einzeilig im Zustand", async () => {
    const { plugin } = await load();
    Object.assign(plugin, { embeddingModelInUse: `m\n${"x".repeat(400)}` });
    (plugin as unknown as { settings: { indexDir: string } }).settings.indexDir = "d".repeat(400);
    const state = await stateOfStatus(plugin);
    for (const key of ["embedding_model", "index_folder"]) {
      expect(Array.from(state[key] as string)).toHaveLength(200);
      expect(state[key]).not.toContain("\n");
    }
  });
});
