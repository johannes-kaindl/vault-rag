import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ButtonComponent, Modal } from "obsidian";
import VaultRagPlugin from "../src/main";
import { decodeContainer } from "../src/vendor/kit/index-container";
import type { VectorIndex } from "../src/vendor/kit/vector-index";
import type { LiveIndexer } from "../src/vendor/kit/live-indexer";
import type { StampGap } from "../src/stamp_gap";
import { A, B, DATEI, aufbauen, bestand, container, pfadeBis, unveraendert, vektoren, adapter, faellt, type Optionen } from "./reindex_aufbau";

/**
 * Das Angebot nach einem gehaltenen Voll-Reindex aus Obsidian: ein Bestätigungsfenster (das echte `confirmAction` des Kits gegen den Obsidian-Mock),
 * mit dem der Nutzer den unvollständigen Neuaufbau trotzdem schreiben kann.
 */

interface Fenster { titel: string; zeilen: string[]; knoepfe: ButtonComponent[]; modal: Modal }
let fenster: Fenster[] = [];

beforeEach(() => {
  fenster = [];
  let knoepfe: ButtonComponent[] = [];
  const setText = ButtonComponent.prototype.setButtonText;
  vi.spyOn(ButtonComponent.prototype, "setButtonText").mockImplementation(function (this: ButtonComponent, text: string) { knoepfe.push(this); return setText.call(this, text); });
  vi.spyOn(Modal.prototype, "open").mockImplementation(function (this: Modal) {
    let titel = "";
    const kopf = this.titleEl as unknown as { setText: (t: string) => void };
    kopf.setText = (t: string) => { titel = t; };
    knoepfe = [];
    this.onOpen();
    const zeilen = (this.contentEl as unknown as { children: { tagName: string; textContent: string }[] }).children.filter((c) => c.tagName === "P").map((c) => c.textContent);
    fenster.push({ titel, zeilen, knoepfe, modal: this });
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const ruhe = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const knopf = (f: Fenster, text: string) => f.knoepfe.find((k) => (k as unknown as { textValue: string }).textValue === text)!;
const klick = async (f: Fenster, text: string) => { (knopf(f, text) as unknown as { clickCB: () => void }).clickCB(); await ruhe(); };
const JA = "Write without them";
const NEIN = "Keep previous index";

const pfade = pfadeBis(50);
const KAPUTTE = ["n003.md", "n007.md"];
/** Zwei Notizen scheitern jedes Mal, alle anderen gehen durch. */
const zweiScheitern = (texte: string[]) => (texte.some((x) => KAPUTTE.some((p) => x.includes(p))) ? faellt() : vektoren(1)(texte));
const rest = pfade.filter((p) => !KAPUTTE.includes(p));

async function aufbau(o: Partial<Optionen> = {}) {
  const x = await aufbauen({ pfade, platte: A, modell: B, embed: zweiScheitern, ...o });
  const proto = VaultRagPlugin.prototype as unknown as Record<string, unknown>;
  Object.assign(x.fake, {
    handleModify: proto.handleModify,
    handleDelete: proto.handleDelete,
    handleRename: proto.handleRename,
    mayEmbed: proto.mayEmbed,
    mayWriteIndexWithoutEmbedder: proto.mayWriteIndexWithoutEmbedder,
    indexerForLive: proto.indexerForLive,
    onunload: proto.onunload,
    changeIndexDir: proto.changeIndexDir,
    isSwitchingIndexDir: false,
    reindexingIndexer: null,
    healRun: null,
    integratorStore: { remove: () => false, rename: () => false },
    saveSettings: async () => undefined,
    saveIntegratorStore: async () => undefined,
    indexComplete: async () => false,
    loadIndex: async () => undefined,
    refreshIndexFolderHiding: () => undefined,
    cleanupIndexDir: async () => undefined,
    settings: { showStatusBar: true, indexDir: "_vaultrag", exclude: [], integratorEnabled: false },
  });
  const lauf = async () => { await x.lauf(); await ruhe(); };
  const angebot = () => x.fake.heldOffer as { li: LiveIndexer } | null;
  return { ...x, lauf, angebot, live: () => x.fake.liveIndexer as LiveIndexer, suche: () => x.fake.index as VectorIndex };
}

/** Ein fremder Schreiber legt einen anderen Stand auf die Platte. */
async function fremderStand(platte: ReturnType<typeof adapter>) { await bestand(platte, "modell-c", pfadeBis(60)); }

describe("gehaltener Lauf aus Obsidian: das Fenster", () => {
  it("erscheint ohne Warten, nennt Zahl und Pfade und hat noch nichts geschrieben", async () => {
    const x = await aufbau();
    await x.lauf();
    expect(fenster).toHaveLength(1);
    expect(fenster[0]!.titel).toBe("Rebuild incomplete");
    expect(fenster[0]!.zeilen).toEqual(["Notes that could not be embedded and would lose their index entry if the rebuild is written: 2. The previous index is still in use.", ...KAPUTTE]);
    expect(fenster[0]!.knoepfe.map((k) => (k as unknown as { textValue: string }).textValue)).toEqual([NEIN, JA]);
    expect((knopf(fenster[0]!, JA) as unknown as { destructiveSet: boolean }).destructiveSet).toBe(true);
    expect(unveraendert(x)).toBe(true);
    expect(x.suche()).toBe(x.suchindex);
  });

  it("nennt höchstens fünf Pfade und zählt den Rest", async () => {
    const x = await aufbau({ embed: (t, n) => (n === 1 ? vektoren(1)(t) : faellt()) });
    await x.lauf();
    expect(fenster[0]!.zeilen).toHaveLength(7);
    expect(fenster[0]!.zeilen.slice(1)).toEqual([...pfade.slice(32, 37), "… and 13 more"]);
    expect(fenster[0]!.zeilen[0]).toContain(": 18.");
  });

  it("Ja schreibt den neuen Index ohne die Notizen aus dem Fenster, ersetzt den Suchindex und merkt die Fehlenden vor", async () => {
    const x = await aufbau();
    await x.lauf();
    await x.drain();   // bei offenem Fenster sperrt der Modell-Guard: Drain-Sperre und „nicht gesund“, beides hebt das Ja auf
    await klick(fenster[0]!, JA);
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.paths).toEqual(rest);
    expect(rest.map(c.achse)).toEqual(rest.map(() => "neu"));
    expect(x.suche().paths).toEqual(rest);
    expect(x.wartend()).toEqual(expect.arrayContaining(KAPUTTE));
    expect(x.fake.lastReindex).toBe("incomplete");
    expect(x.fake.indexHealthy).toBe(true);
    expect(x.fake.drainBlock).toBeNull();
    expect(x.meldungen().at(-1)).toBe("Vault Retrieval: Index written with 48 notes. The missing ones are queued for a retry.");
    expect(x.angebot()).toBeNull();
    // Der Live-Indexer steht auf dem neuen Stand: eine Änderung danach schreibt ihn fort.
    await x.ruf("handleDelete", "n001.md");
    expect(container(x.platte).paths).toEqual(rest.filter((p) => p !== "n001.md"));
  });

  it("die Fehlenden stehen auch dann vorgemerkt, wenn die Warteschlange inzwischen leer ist", async () => {
    const x = await aufbau();
    await x.lauf();
    (x.fake.pendingQueue as { drain: () => string[] }).drain();
    await klick(fenster[0]!, JA);
    expect(x.wartend()).toEqual(KAPUTTE);
  });

  it("die Stempel-Lücke folgt dem geschriebenen Stand", async () => {
    const x = await aufbau();
    const gap = x.fake.stampGap as StampGap;
    await x.lauf();
    gap.load(pfade, undefined);
    await klick(fenster[0]!, JA);
    expect(gap.view(48)).not.toEqual(expect.objectContaining({ kind: "some" }));
    expect(gap.view(48)).not.toEqual(expect.objectContaining({ kind: "all" }));
  });

  it.each([
    ["der Knopf „Keep previous index“", async (f: Fenster) => { await klick(f, NEIN); }],
    ["Schließen (Esc, Klick daneben: die Vorgabe ist behalten)", async (f: Fenster) => { f.modal.close(); await ruhe(); }],
  ])("schreibt nichts: %s", async (_name, antworte) => {
    const x = await aufbau();
    await x.lauf();
    await antworte(fenster[0]!);
    expect(unveraendert(x)).toBe(true);
    expect(x.suche()).toBe(x.suchindex);
    expect(x.angebot()).toBeNull();
    expect(fenster).toHaveLength(1);
  });

  it("ein vollständiger Lauf öffnet kein Fenster", async () => {
    const x = await aufbau({ embed: vektoren(1) });
    await x.lauf();
    expect(fenster).toHaveLength(0);
    expect(x.angebot()).toBeNull();
  });

  it.each([
    ["der Befehl zum Abbrechen", (x: Awaited<ReturnType<typeof aufbau>>) => { x.abbrechen(); }],
    ["ein Abbruch nur am Indexer", (x: Awaited<ReturnType<typeof aufbau>>) => { x.li.cancelReindex(); }],
  ])("ein abgebrochener gehaltener Lauf öffnet kein Fenster: %s", async (_name, brich) => {
    let x!: Awaited<ReturnType<typeof aufbau>>;
    const viele = pfadeBis(80);
    x = await aufbau({ pfade: viele, embed: (t, n) => { if (n === 2) brich(x); return zweiScheitern(t); } });
    await x.lauf();
    expect(x.bericht().cancelled).toBe(true);
    expect(x.bericht().held).toBe(true);
    expect(x.bericht().added).toBeGreaterThan(0);
    expect(fenster).toHaveLength(0);
    expect(x.angebot()).toBeNull();
  });

  it.each([["geänderter Modellname", A], ["unlesbarer Container", "kaputt"]])("Totalausfall (keine Notiz eingebettet, %s): kein Fenster, nichts geschrieben, last_reindex failed", async (_name, platte) => {
    const x = await aufbau({ platte, embed: faellt });
    await x.lauf();
    expect(x.bericht().held).toBe(true);
    expect(fenster).toHaveLength(0);
    expect(x.angebot()).toBeNull();
    expect(unveraendert(x)).toBe(true);
    expect(x.fake.lastReindex).toBe("failed");
  });

  it("ein Lauf über das CLI (`startReindex` ohne Angebot) öffnet kein Fenster, hält nichts zurück und schreibt nichts", async () => {
    const x = await aufbau();
    const start = await x.ruf<Promise<{ started: boolean; finished: Promise<void> }>>("startReindex");
    await start.finished;
    await ruhe();
    expect(x.bericht().held).toBe(true);
    expect(fenster).toHaveLength(0);
    expect(x.angebot()).toBeNull();
    expect(unveraendert(x)).toBe(true);
  });
});

describe("unlesbarer Container: das Fenster ohne Zahl", () => {
  const kaputt = () => aufbau({ platte: "kaputt", modell: B });

  it("sagt, dass die Datei nicht lesbar ist, ohne eine Zahl zu nennen; Ja ersetzt sie", async () => {
    const x = await kaputt();
    await x.lauf();
    expect(fenster[0]!.zeilen).toHaveLength(1);
    expect(fenster[0]!.zeilen[0]).toContain("cannot be read");
    expect(fenster[0]!.zeilen[0]).toContain("sync");
    expect(fenster[0]!.zeilen[0]).not.toMatch(/\d/);
    expect(unveraendert(x)).toBe(true);
    await klick(fenster[0]!, JA);
    expect(container(x.platte).paths).toEqual(rest);
    expect(x.suche().paths).toEqual(rest);
  });

  it("wurde die Datei seither neu geschrieben, schreibt Ja nichts", async () => {
    const x = await kaputt();
    await x.lauf();
    await fremderStand(x.platte);
    const fremd = x.platte.written.get(DATEI);
    await klick(fenster[0]!, JA);
    expect(x.platte.written.get(DATEI)).toBe(fremd);
    expect(x.meldungen().at(-1)).toContain("has changed since the run");
  });

  it("ist dieselbe Datei inzwischen lesbar, schreibt Ja nichts: gefragt wurde ohne Kenntnis ihres Inhalts", async () => {
    const x = await aufbau({ platte: A, modell: B });
    const lies = x.platte.readBinary;
    x.platte.readBinary = async () => { throw new Error("EBUSY"); };
    await x.lauf();
    expect(fenster[0]!.zeilen[0]).toContain("cannot be read");
    x.platte.readBinary = lies;
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(x.meldungen().at(-1)).toContain("has changed since the run");
  });
});

describe("andere Sperren bleiben beim Ja wirksam", () => {
  it("ein fremder Stand auf der Platte: nichts geschrieben, Meldung", async () => {
    const x = await aufbau();
    await x.lauf();
    await fremderStand(x.platte);
    const fremd = x.platte.written.get(DATEI);
    await klick(fenster[0]!, JA);
    expect(x.platte.written.get(DATEI)).toBe(fremd);
    expect(x.suche()).toBe(x.suchindex);
    expect(x.meldungen().at(-1)).toContain("has changed since the run");
    expect(x.angebot()).toBeNull();
  });

  it("der Container ist beim Ja nicht lesbar: nichts geschrieben, obwohl `acceptIncomplete` im Kit darüber schriebe", async () => {
    const x = await aufbau();
    await x.lauf();
    x.platte.readBinary = async () => { throw new Error("EBUSY"); };
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(x.meldungen().at(-1)).toContain("cannot be read right now");
  });

  it("der Stand der Datei ist nicht zu bekommen: nichts geschrieben", async () => {
    const x = await aufbau();
    x.platte.stat = async () => { throw new Error("EPERM"); };
    await x.lauf();
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(x.meldungen().at(-1)).toContain("has changed since the run");
  });

  it("scheitert das Schreiben selbst, bleiben Suchindex und Platte, mit Meldung", async () => {
    const x = await aufbau();
    await x.lauf();
    x.platte.writeBinary = async () => { throw new Error("ENOSPC"); };
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(x.suche()).toBe(x.suchindex);
    expect(x.meldungen().at(-1)).toContain("Vault indexing failed");
  });
});

describe("das Angebot verfällt", () => {
  it("bei einem neuen Lauf: der aufgehobene Indexer ist frei, das alte Ja schreibt nichts", async () => {
    const x = await aufbau();
    await x.lauf();
    const start = await x.ruf<Promise<{ finished: Promise<void> }>>("startReindex");
    expect(x.angebot()).toBeNull();
    await start.finished;
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(x.meldungen().at(-1)).toContain("out of date");
    expect(fenster).toHaveLength(1);
  });

  it("bei einem zweiten gehaltenen Lauf: nie zwei offene Fenster, das neue Angebot kommt nach dem alten Fenster und gilt", async () => {
    const x = await aufbau();
    await x.lauf();
    const erstes = x.angebot()!.li;
    await x.lauf();
    expect(fenster).toHaveLength(1);
    expect(x.angebot()!.li).not.toBe(erstes);
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    expect(fenster).toHaveLength(2);
    await klick(fenster[1]!, JA);
    expect(container(x.platte).paths).toEqual(rest);
  });

  it("beim Entladen: der Indexer ist frei, Ja schreibt nichts", async () => {
    const x = await aufbau();
    await x.lauf();
    x.ruf("onunload");
    expect(x.angebot()).toBeNull();
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
  });

  it("beim Entladen zwischen Ja und Schreiben: nichts geschrieben", async () => {
    const x = await aufbau();
    await x.lauf();
    const lies = x.platte.readBinary;
    x.platte.readBinary = async (p: string) => { x.ruf("onunload"); return lies(p); };
    await klick(fenster[0]!, JA);
    x.platte.readBinary = lies;
    expect(unveraendert(x)).toBe(true);
    expect(x.meldungen().at(-1)).toContain("out of date");
  });

  it("beim Entladen, während der Lauf noch den Stand der Datei holt: es entsteht keines", async () => {
    const x = await aufbau();
    const stat = x.platte.stat;
    x.platte.stat = async (p: string) => { x.ruf("onunload"); return stat(p); };
    await x.lauf();
    expect(x.bericht().cancelled).toBe(false);
    expect(x.angebot()).toBeNull();
    expect(fenster).toHaveLength(0);
  });

  it("beim Wechsel des Index-Ordners: der Indexer ist frei, Ja schreibt nichts", async () => {
    const x = await aufbau();
    await x.lauf();
    await x.ruf("changeIndexDir", "_neu");
    expect(x.angebot()).toBeNull();
    await klick(fenster[0]!, JA);
    expect(unveraendert(x)).toBe(true);
    const neu = decodeContainer(x.platte.written.get("_neu/index.bin") as ArrayBuffer);
    expect((neu.manifest as unknown as { embedding_model: string }).embedding_model).toBe(A);
  });

  it("wechselt der Index-Ordner während des Laufs, entsteht keines", async () => {
    let x!: Awaited<ReturnType<typeof aufbau>>;
    x = await aufbau({ embed: (t) => { (x.fake.settings as { indexDir: string }).indexDir = "_neu"; return zweiScheitern(t); } });
    await x.lauf();
    expect(x.angebot()).toBeNull();
    expect(fenster).toHaveLength(0);
  });
});

describe("Änderungen bei offenem Fenster gehen nicht verloren", () => {
  it("löschen, umbenennen, ändern, anlegen: nach dem Ja fehlt das Gelöschte, das Umbenannte steht unter dem neuen Namen, alles Neue ist vorgemerkt", async () => {
    const x = await aufbau();
    await x.lauf();
    x.weg.add("n001.md");
    await x.ruf("handleDelete", "n001.md");
    x.weg.add("n002.md"); x.neu.add("m002.md");
    await x.ruf("handleRename", "m002.md", "n002.md");
    await x.ruf("handleModify", "n004.md");
    x.neu.add("m999.md");
    await x.ruf("handleModify", "m999.md");
    expect(unveraendert(x)).toBe(true);   // bis zum Ja sperrt der Modell-Guard jedes Schreiben
    await klick(fenster[0]!, JA);
    const c = container(x.platte);
    expect(c.paths).toEqual(["m002.md", ...rest.filter((p) => p !== "n001.md" && p !== "n002.md")]);
    expect(c.achse("m002.md")).toBe("neu");
    expect(x.wartend()).toEqual(expect.arrayContaining(["m002.md", "m999.md", "n004.md", ...KAPUTTE]));
    expect(x.wartend()).not.toContain("n001.md");
    expect(x.wartend()).not.toContain("n002.md");
    await x.drain();
    expect(container(x.platte).paths).toEqual(expect.arrayContaining(["m002.md", "m999.md", "n004.md"]));
  });

  it("eine umbenannte Notiz ohne Zeile im Neuaufbau (sie stand im Fenster) wird unter dem neuen Namen vorgemerkt", async () => {
    const x = await aufbau();
    await x.lauf();
    x.weg.add("n003.md"); x.neu.add("m003.md");
    await x.ruf("handleRename", "m003.md", "n003.md");
    await klick(fenster[0]!, JA);
    expect(x.wartend()).toContain("m003.md");
  });

  it("ein Ereignis, das beim Ja noch in der Schlange wartet, trifft den neuen Stand und nicht den alten", async () => {
    const x = await aufbau();
    await x.lauf();
    (knopf(fenster[0]!, JA) as unknown as { clickCB: () => void }).clickCB();
    await Promise.resolve();
    x.weg.add("n005.md");
    const loeschen = x.ruf("handleDelete", "n005.md");
    await loeschen; await ruhe();
    const c = container(x.platte);
    expect(c.modell).toBe(B);
    expect(c.paths).toEqual(rest.filter((p) => p !== "n005.md"));
    expect(c.paths.map(c.achse).every((a) => a === "neu")).toBe(true);
  });

  it("ohne je geladenen Suchindex schreibt eine Änderung bei offenem Fenster nichts", async () => {
    const x = await aufbau({ platte: "kaputt" });
    await x.lauf();
    await x.ruf("handleModify", "n004.md");
    await x.ruf("handleDelete", "n001.md");
    expect(unveraendert(x)).toBe(true);
    expect(x.live()).not.toBe(x.angebot()!.li);
  });
});
