import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import VaultRagPlugin from "../src/main";
import { SearchPanel, type SearchResult } from "../src/search_view";
import { makeFakeEl } from "./__mocks__/obsidian";
import "../src/i18n/strings";

/** Welle 40, entprellte Zeitgeber: je Träger steht fest, was mit der letzten Änderung beim Schließen oder Entladen geschieht. Einbettung: vorgemerkt. Auswahl-Mitschrift und Ansichten: verworfen (reine Anzeige). Port der Einstellungen: `tests/settings.test.ts`. */
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const proto = VaultRagPlugin.prototype as unknown as Record<string, (this: unknown, ...a: unknown[]) => unknown>;

function einbettung() {
  const fake = {
    settings: { debounceMs: 1000, exclude: ["privat/"], indexDir: "_vaultrag" },
    isSwitchingIndexDir: false, embedAfterQuiet: null, unloadLeftovers: null,
    handleModify: vi.fn(async () => undefined),
    pendingQueue: { addMany: vi.fn(async () => undefined) },
    createEmbedQueue: proto.createEmbedQueue, mayEmbed: proto.mayEmbed,
  };
  return { fake, aendere: (p: string) => { proto.scheduleEmbed!.call(fake, p); }, entlade: () => { proto.handOverPendingEmbeds!.call(fake); } };
}

describe("Einbettung nach Ruhe (main.ts)", () => {
  it("bettet je Pfad einmal ein, nach der Ruhezeit", () => {
    const { fake, aendere } = einbettung();
    aendere("a.md"); vi.advanceTimersByTime(600); aendere("a.md"); aendere("b.md");
    vi.advanceTimersByTime(999);
    expect(fake.handleModify).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fake.handleModify.mock.calls.map((c: unknown[]) => c[0])).toEqual(["a.md", "b.md"]);
  });

  it("eine geänderte Ruhezeit gilt für die nächste Änderung", () => {
    const { fake, aendere } = einbettung();
    aendere("a.md");
    fake.settings.debounceMs = 5000;
    aendere("b.md");
    vi.advanceTimersByTime(1000);
    expect(fake.handleModify).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4000);
    expect(fake.handleModify).toHaveBeenCalledTimes(2);
  });

  it("beim Entladen wird die ausstehende Änderung vorgemerkt statt eingebettet, Ausgeschlossenes nicht", () => {
    const { fake, aendere, entlade } = einbettung();
    aendere("a.md"); aendere("privat/x.md"); aendere("_vaultrag/y.md");
    entlade();
    expect(fake.pendingQueue.addMany).toHaveBeenCalledWith(["a.md"]);
    aendere("spaet.md");
    vi.advanceTimersByTime(60_000);
    expect(fake.handleModify).not.toHaveBeenCalled();
  });

  it("ohne ausstehende Änderung schreibt das Entladen nichts", () => {
    const { fake, entlade } = einbettung();
    entlade();
    expect(fake.pendingQueue.addMany).not.toHaveBeenCalled();
  });
});

describe("Auswahl-Mitschrift (main.ts)", () => {
  it("läuft nach kurzer Ruhe und wird beim Entladen verworfen", () => {
    let auswahl: () => void = () => undefined;
    const aufraeumen: (() => void)[] = [];
    vi.stubGlobal("activeDocument", document);
    const fake = {
      captureSelection: vi.fn(), reformatPanel: { refresh: vi.fn() },
      registerDomEvent: (_d: unknown, _n: string, h: () => void) => { auswahl = h; },
      register: (f: () => void) => { aufraeumen.push(f); },
    };
    proto.watchSelection!.call(fake);
    auswahl(); auswahl(); vi.advanceTimersByTime(150);
    expect(fake.captureSelection).toHaveBeenCalledTimes(1);
    auswahl();
    for (const f of aufraeumen) f();
    vi.advanceTimersByTime(1000);
    expect(fake.captureSelection).toHaveBeenCalledTimes(1);
  });
});

describe("Suche (search_view.ts)", () => {
  it("destroy verwirft die ausstehende Suche; nach dem erneuten Öffnen läuft eine neue", () => {
    const search = vi.fn(async () => ({ kind: "hits", hits: [] }) as SearchResult);
    const panel = new SearchPanel({ search, openPath: () => {} });
    panel.mount(makeFakeEl() as never);
    const tippe = (p: unknown, v: string) => { const el = (p as { inputEl: { value: string; dispatchEvent(e: unknown): void } }).inputEl; el.value = v; el.dispatchEvent({ type: "input", target: el }); };
    tippe(panel, "erste suche");
    panel.destroy();
    vi.advanceTimersByTime(1000);
    expect(search).not.toHaveBeenCalled();
    panel.mount(makeFakeEl() as never);
    tippe(panel, "zweite suche");
    vi.advanceTimersByTime(400);
    expect(search).toHaveBeenLastCalledWith("zweite suche");
  });
});
