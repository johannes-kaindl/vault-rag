import { describe, it, expect, vi } from "vitest";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { DEFAULT_SETTINGS, VaultRagSettings, applyDestructive, VaultRagSettingTab } from "../src/settings";
import { normalizeChatArchiveSettings, shippedSystemPrompt, LEGACY_SYSTEM_PROMPT } from "../src/settings_core";
import { clampChatKeep, DEFAULT_CHAT_KEEP } from "../src/vendor/kit-obsidian/chat-archive-settings";
import { makeFakeEl, Setting } from "./__mocks__/obsidian";
import { findUntranslatedSinks } from "./i18n/sink_guard";
import { renderSettingDefinitions } from "../src/vendor/kit-obsidian/settings_walker";
import "../src/i18n/strings"; // Register i18n strings

describe("settings", () => {
  it("hat sinnvolle Defaults", () => {
    expect(DEFAULT_SETTINGS.k).toBe(20);
    expect(DEFAULT_SETTINGS.minSim).toBeCloseTo(0.3);
    expect(DEFAULT_SETTINGS.indexDir).toBe("_vaultrag");
    expect(DEFAULT_SETTINGS.exclude).toContain("Templates/");
  });

  it("hat embeddingEndpoints-Default (Liste)", () => {
    expect(DEFAULT_SETTINGS.embeddingEndpoints).toEqual([{ url: "http://localhost:11434", model: "qwen3-embedding:8b" }]);
  });

  it("showStatusBar-Default ist true (Welle 34: Statusleiste standardmäßig an)", () => {
    expect(DEFAULT_SETTINGS.showStatusBar).toBe(true);
  });

  it("debounceMs-Default ist 3000", () => {
    expect(DEFAULT_SETTINGS.debounceMs).toBe(3000);
  });

  it("hat Chat-Defaults", () => {
    expect(DEFAULT_SETTINGS.chatEndpoints).toEqual([{ url: "http://localhost:1234", model: "qwen3" }]);
    expect(DEFAULT_SETTINGS.chatK).toBe(5);
    expect(DEFAULT_SETTINGS.contextCharBudget).toBe(12000);
  });

  it("hat Chat-Modell-UX-Defaults", () => {
    expect(DEFAULT_SETTINGS.chatInputPosition).toBe("bottom");
    // Der Default ist LEER, nicht ein fertiger Satz: ein Satz hier wird auf Modul-Ebene
    // ausgewertet — vor setLang() — und friert die Antwortsprache des Modells ein. Der
    // wirksame Prompt entsteht zur Anfragezeit in effectiveSystemPrompt (eigene Tests in
    // tests/system_prompt.test.ts).
    expect(DEFAULT_SETTINGS.chatSystemPrompt).toBe("");
  });

  it("hat UX-Politur-Defaults", () => {
    expect(DEFAULT_SETTINGS.enterSends).toBe(true);
  });

  // Verlauf vergangener Chats (Welle 29, Kit 0.73.0): als Vorgabe AUS (Aufbewahrung 0), Entscheidung Johannes 2026-11-01 für alle Konsumenten dieser Welle;
  // die Kit-Vorgabe wäre 50 (`DEFAULT_CHAT_KEEP`), und genau die schaltet ein kaputter Eintrag ein, wenn man ihn nicht abfängt.
  it("Verlauf vergangener Chats: Ordner leer (= <Plugin-Name>/Chats), Aufbewahrung 0", () => {
    expect(DEFAULT_SETTINGS.chatFolder).toBe("");
    expect(DEFAULT_SETTINGS.chatKeep).toBe(0);
    expect(DEFAULT_SETTINGS.chatKeep).not.toBe(DEFAULT_CHAT_KEEP);
  });
  it("normalizeChatArchiveSettings: was keine Zahl ist, wird 0 (nicht die 50 des Kits), eine Zahl geht durch die Begrenzung des Kits", () => {
    const run = (chatKeep: unknown, chatFolder: unknown = "") => {
      const s = { ...structuredClone(DEFAULT_SETTINGS), chatKeep, chatFolder } as unknown as VaultRagSettings;
      normalizeChatArchiveSettings(s, clampChatKeep);
      return s;
    };
    expect(run("viel").chatKeep).toBe(0);
    expect(run(null).chatKeep).toBe(0);
    expect(run(undefined).chatKeep).toBe(0);
    expect(run(Number.NaN).chatKeep).toBe(0);
    expect(run(12).chatKeep).toBe(12);
    expect(run(9999).chatKeep).toBe(500);
    expect(run(-3).chatKeep).toBe(0);
    expect(run(0, 5).chatFolder).toBe("");
    expect(run(0, "Mein/Ordner").chatFolder).toBe("Mein/Ordner");
  });

  // Linkschutz der Chat-Antworten (Welle 27, Kit 0.70.0): beide Schalter aus.
  it("Linkschutz: obsidian://-Links und lokale Bilder sind im Default aus", () => {
    expect(DEFAULT_SETTINGS.allowObsidianLinks).toBe(false);
    expect(DEFAULT_SETTINGS.allowLocalImages).toBe(false);
  });

  it("hat Smart-Apply-Defaults", () => {
    expect(DEFAULT_SETTINGS.smartApplyEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.templateDir).toBe("Templates/");
    // Sampling-Werte stehen nicht mehr in eigenen Feldern, sondern im Block `request` (Kit-Profile).
    expect(DEFAULT_SETTINGS.request).toEqual({ overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false });
  });

  it("Default-Merge ergänzt fehlende Smart-Apply-Felder aus altem data.json (Backward-Compat)", () => {
    // altes data.json — vor Smart Apply geschrieben, kennt die drei Felder nicht
    const loaded: Partial<VaultRagSettings> = {
      k: 30,
      chatK: 9,
      exclude: ["Archive/"],
    };
    const merged = Object.assign({}, DEFAULT_SETTINGS, loaded);
    // bestehende Werte aus data.json gewinnen
    expect(merged.k).toBe(30);
    expect(merged.chatK).toBe(9);
    expect(merged.exclude).toEqual(["Archive/"]);
    // die drei neuen Felder fehlen im alten data.json → fallen auf die Defaults zurück
    expect(merged.smartApplyEnabled).toBe(false);
    expect(merged.templateDir).toBe("Templates/");
    expect(merged.request).toEqual({ overrides: {}, thinking: {}, lastOnLevel: {}, levelPickerInChat: false });
  });

  it("Object.assign trägt ein Alt-chatModel durch; DEFAULT_SETTINGS kennt den Schlüssel nicht mehr — deshalb MUSS die Migration in onload vor dem ersten saveData laufen", () => {
    const merged = Object.assign({}, DEFAULT_SETTINGS, { chatModel: "alt" } as Partial<VaultRagSettings>);
    // Object.assign kopiert fremde Schlüssel — das ist der Beweis, dass die Migration in onload
    // die Zeilen füllen MUSS, bevor der Wert beim nächsten saveData verschwindet.
    expect((merged as unknown as Record<string, unknown>).chatModel).toBe("alt");
    expect("chatModel" in DEFAULT_SETTINGS).toBe(false);
  });

  it("hat Smart-Apply-Dashboard-Defaults", () => {
    expect(DEFAULT_SETTINGS.smartApplyModel).toBe("");
    // Das Budget bleibt Plugin-Wert; ob gedacht wird, entscheidet die Denk-Stufe im Modus
    // `structured` (Kit-Tabelle: aus, Messung s. settings_core.test.ts).
    expect(DEFAULT_SETTINGS.smartApplyMaxTokens).toBe(4096);
  });

  it("Default-Merge ergänzt fehlende Dashboard-Felder (Backward-Compat)", () => {
    const merged = Object.assign({}, DEFAULT_SETTINGS, { smartApplyEnabled: true } as Partial<VaultRagSettings>);
    expect(merged.smartApplyModel).toBe("");
    expect(merged.smartApplyMaxTokens).toBe(4096);
  });

  it("hideIndexFolder-Default ist true", () => {
    expect(DEFAULT_SETTINGS.hideIndexFolder).toBe(true);
  });

  it("Default-Merge ergänzt fehlendes hideIndexFolder aus altem data.json (Backward-Compat)", () => {
    const merged = Object.assign({}, DEFAULT_SETTINGS, { k: 30 } as Partial<VaultRagSettings>);
    expect(merged.hideIndexFolder).toBe(true);
  });
});

describe("applyDestructive", () => {
  it("nutzt setDestructive, wenn vorhanden (1.13+)", () => {
    let called = false;
    const b = { setDestructive() { called = true; return this; }, buttonEl: { addClass() { throw new Error("nicht erwartet"); } } };
    applyDestructive(b as any);
    expect(called).toBe(true);
  });
  it("fällt auf mod-warning-Klasse zurück, wenn setDestructive fehlt (1.12.7)", () => {
    const classes: string[] = [];
    const b = { buttonEl: { addClass(c: string) { classes.push(c); } } };  // kein setDestructive
    applyDestructive(b as any);
    expect(classes).toContain("mod-warning");
  });
});

describe("DEFAULT_SETTINGS Endpunkte", () => {
  it("Chat-Default ist LM Studio :1234", () => {
    expect(DEFAULT_SETTINGS.chatEndpoints).toEqual([{ url: "http://localhost:1234", model: "qwen3" }]);
  });
  it("Embedding-Default bleibt Ollama :11434", () => {
    expect(DEFAULT_SETTINGS.embeddingEndpoints).toEqual([{ url: "http://localhost:11434", model: "qwen3-embedding:8b" }]);
  });
});

const DECLARATIVE_KEYS = [
  "k","minSim","exclude","debounceMs","embedThrottle","showStatusBar","hideIndexFolder",
  "chatK","chatInputPosition","enterSends",
  "smartApplyEnabled","templateDir",
  "smartApplyMaxTokens","smartApplyDefaultMode",
] as const;

function makeFakeHost() {
  return {
    manifest: { id: "vault-retrieval", name: "Vault Retrieval" },
    settings: structuredClone(DEFAULT_SETTINGS),
    saveSettings: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn(),
    refreshSmartApplyRanking: vi.fn(),
    refreshChatArchive: vi.fn(),
    refreshReformatTransforms: vi.fn(),
    setStatusBarVisible: vi.fn(),
    embeddingPaused: vi.fn(() => false),
    setEmbeddingPaused: vi.fn(),
    refreshIndexFolderHiding: vi.fn(),
    // Endpoint-/Modell-/MCP-Methoden für render-Hatches (in Struktur-Tests nicht aufgerufen):
    resolveAndReconnectEmbedder: vi.fn().mockResolvedValue(undefined),
    resolveAndReconnectChat: vi.fn().mockResolvedValue(undefined),
    // Chat-Anbindung (Kit `createLlmConnection`): zeichnet „Endpunkte“ und „Anfrage“ in einem Zug.
    chatResolvedHook: null,
    llm: { renderSettings: vi.fn(), hideSettings: vi.fn(), resolve: vi.fn().mockResolvedValue({ config: null }) },
    emb: { renderSettings: vi.fn(), hideSettings: vi.fn() },
    // Von renderImperative (display-Fallback) synchron aufgerufene render-Hatch-Methoden —
    // ungemockt würden sie beim Walk sofort werfen (undefined ist keine Funktion).
    embedderReady: vi.fn().mockResolvedValue(true),
    indexDelta: vi.fn().mockReturnValue({ embedded: 0, total: 0, healthy: true, emptyCount: 0, stampGap: { kind: "none" } }),
    indexHealthReadout: vi.fn().mockReturnValue(""),
    mcpServerRunning: vi.fn().mockReturnValue(false),
    mcpServerAddress: vi.fn().mockReturnValue(null),
    mcpStartError: vi.fn().mockReturnValue(null),
  } as any;
}

function makeTab(host = makeFakeHost()) {
  return { tab: new VaultRagSettingTab({ vault: { configDir: ".obsidian" } } as any, host), host };
}

describe("getControlValue/setControlValue", () => {
  it("round-trippt jeden deklarativen Key ohne Store-Drift", async () => {
    const { tab, host } = makeTab();
    for (const key of DECLARATIVE_KEYS) {
      const before = structuredClone(host.settings[key]);
      await tab.setControlValue(key, tab.getControlValue(key));
      expect(host.settings[key]).toEqual(before);
    }
  });

  it("exclude: string ↔ string[] Coercion", async () => {
    const { tab, host } = makeTab();
    expect(tab.getControlValue("exclude")).toBe("Templates/, Archive/");
    await tab.setControlValue("exclude", "A/, B/");
    expect(host.settings.exclude).toEqual(["A/", "B/"]);
  });

  it("templateDir: Trailing-Slash-Normalisierung + Ranking-Refresh", async () => {
    const { tab, host } = makeTab();
    await tab.setControlValue("templateDir", "Vorlagen");
    expect(host.settings.templateDir).toBe("Vorlagen/");
    expect(host.refreshSmartApplyRanking).toHaveBeenCalled();
  });

  it("Seiteneffekte: k→refresh, showStatusBar→setStatusBarVisible, hideIndexFolder→refreshIndexFolderHiding", async () => {
    const { tab, host } = makeTab();
    await tab.setControlValue("k", 30);
    expect(host.refresh).toHaveBeenCalled();
    await tab.setControlValue("showStatusBar", true);
    expect(host.setStatusBarVisible).toHaveBeenCalledWith(true);
    await tab.setControlValue("hideIndexFolder", false);
    expect(host.refreshIndexFolderHiding).toHaveBeenCalled();
  });
});

describe("Kontext-Budget: Rendern ist kein Schreibvorgang", () => {
  // Gefunden 2026-08-04 per Instrumentierung: Tab oeffnen -> updateBudgetMax -> setValue ->
  // onChange -> saveSettings. Ein Render-Nebeneffekt wurde zum Schreibvorgang. Das ist mehr als
  // kosmetisch: es zementiert jeden fehlerhaften Speicherzustand sofort auf die Platte und macht
  // "data.json wurde geschrieben" als Diagnose-Signal wertlos.
  function renderBudget(host: any) {
    const { tab } = makeTab(host);
    const setting = new Setting(makeFakeEl());
    (tab as any).renderBudget(setting);
    return tab as any;
  }

  it("das blosse Nachziehen der Obergrenze speichert nicht", () => {
    const host = makeFakeHost();
    const tab = renderBudget(host);
    host.saveSettings.mockClear();
    tab.updateBudgetMax(400_000);   // grosszuegiges Fenster — der Wert passt, nichts zu klemmen
    expect(host.saveSettings).not.toHaveBeenCalled();
    expect(host.settings.contextCharBudget).toBe(DEFAULT_SETTINGS.contextCharBudget);
  });

  it("eine echte Klemmung wird weiterhin gespeichert", () => {
    const host = makeFakeHost();
    host.settings.contextCharBudget = 30_000;
    const tab = renderBudget(host);
    host.saveSettings.mockClear();
    tab.updateBudgetMax(12_000);    // Fenster kleiner als der Wert -> klemmen und schreiben
    expect(host.settings.contextCharBudget).toBeLessThan(30_000);
    expect(host.saveSettings).toHaveBeenCalled();
  });
});

describe("getSettingDefinitions – Struktur", () => {
  function groups(tab: VaultRagSettingTab) {
    const defs = tab.getSettingDefinitions() as any[];
    return defs.filter(d => d.type === "group");
  }
  function controlKeys(tab: VaultRagSettingTab): string[] {
    return groups(tab).flatMap(g => (g.items ?? []))
      .filter((i: any) => i.control).map((i: any) => i.control.key);
  }

  it("liefert Groups auf oberster Ebene — bis auf die Hilfe-Zeile als erstes Element", () => {
    const { tab } = makeTab();
    const defs = tab.getSettingDefinitions() as any[];
    expect(defs.length).toBeGreaterThan(0);
    for (const d of defs.slice(1)) expect(d.type).toBe("group");
  });

  it("jeder Control-Key existiert in DEFAULT_SETTINGS und round-trippt", async () => {
    const { tab, host } = makeTab();
    for (const key of controlKeys(tab)) {
      if (key === "embeddingPaused") continue;   // Zustand dieses Geräts (localStorage), steht nicht in den Einstellungen — eigener Test
      expect(key in host.settings).toBe(true);
      const before = structuredClone(host.settings[key]);
      await tab.setControlValue(key, tab.getControlValue(key));
      expect(host.settings[key]).toEqual(before);
    }
  });

  // Reihenfolge ist durch getSettingDefinitions() fest (search, embedding, index,
  // robustness, mcp, chat, smartApply) — die Gruppe wird deshalb über ihre Position im
  // Array gefunden, nicht über ihre (übersetzte) Überschrift. Das entkoppelt Lookup und
  // Text-Prüfung: die Überschrift wird danach gegen ein Literal geprüft, das NICHT über
  // t()/dieselbe Dictionary-Auswertung wie die Produktivzeile läuft — sonst kann die
  // Prüfung nicht mehr fehlschlagen, wenn ein Übersetzungswert verfälscht wird (siehe
  // tests/index_delta.test.ts für dieselbe, hier bereits einmal behobene Fehlerklasse).
  it("Suche-Gruppe hat k, minSim, exclude", () => {
    const { tab } = makeTab();
    const search = groups(tab)[0];
    expect(search.heading).toBe("Search");
    const keys = (search!.items as any[]).filter(i => i.control).map(i => i.control.key);
    expect(keys).toEqual(["k", "minSim", "exclude"]);
  });

  it("der Pause-Schalter liest und schreibt über das Plugin, nicht über data.json", async () => {
    const { tab, host } = makeTab();
    host.embeddingPaused.mockReturnValue(true);
    expect(tab.getControlValue("embeddingPaused")).toBe(true);
    await tab.setControlValue("embeddingPaused", true);
    expect(host.setEmbeddingPaused).toHaveBeenCalledWith(true);
    await tab.setControlValue("embeddingPaused", false);
    expect(host.setEmbeddingPaused).toHaveBeenLastCalledWith(false);
    expect("embeddingPaused" in host.settings).toBe(false);
    expect(host.saveSettings).not.toHaveBeenCalled();
  });

  it("Live-Embedding-Gruppe: Debounce/Statusleiste deklarativ, 2 render-Hatches", () => {
    const { tab } = makeTab();
    const g = groups(tab)[1];
    expect(g.heading).toBe("Live embedding");
    const items = g.items as any[];
    const controlKeys = items.filter(i => i.control).map(i => i.control.key);
    expect(controlKeys).toEqual(["embeddingPaused", "debounceMs", "embedThrottle", "showStatusBar"]);
    expect(items.filter(i => typeof i.render === "function").length).toBe(2); // Endpunkte, Status — kein globales Modellfeld mehr
  });

  it("Index-Gruppe: Index-Ordner render-Hatch + hideIndexFolder toggle", () => {
    const { tab } = makeTab();
    const g = groups(tab)[2];
    expect(g.heading).toBe("Index");
    const items = g.items as any[];
    expect(items.filter(i => typeof i.render === "function").length).toBe(1);
    expect(items.filter(i => i.control).map(i => i.control.key)).toEqual(["hideIndexFolder"]);
  });

  it("Index-Robustheit-Gruppe: 1 render-Hatch (Zustand) + 2 action-Zeilen", () => {
    const { tab } = makeTab();
    const g = groups(tab)[3];
    expect(g.heading).toBe("Index robustness");
    const items = g.items as any[];
    expect(items.filter(i => typeof i.render === "function").length).toBe(1);
    expect(items.filter(i => typeof i.action === "function").length).toBe(2);
  });

  it("MCP-Gruppe: genau ein render-Hatch", () => {
    const { tab } = makeTab();
    const g = groups(tab)[4];
    expect(g.heading).toBe("MCP server");
    const items = g.items as any[];
    expect(items.length).toBe(1);
    expect(typeof items[0].render).toBe("function");
  });

  it("Gruppe „Links and images in answers“ steht hinter Chat und Past chats: zwei Schalter in der Wortwahl des Kits, ein Umlegen speichert in die Einstellung", async () => {
    const { tab, host } = makeTab();
    const defs = tab.getSettingDefinitions() as any[];
    const g = defs.find(d => d.heading === "Links and images in answers");
    expect(g).toBeTruthy();
    expect(defs.indexOf(g)).toBe(defs.findIndex(d => d.heading === "Past chats") + 1);
    expect(defs.findIndex(d => d.heading === "Past chats")).toBe(defs.findIndex(d => d.heading === "Chat") + 1);
    const items = g.items as any[];
    expect(items.map(i => i.name)).toEqual(["Allow obsidian:// links", "Show local images from the vault"]);
    // Die Schalter über das Kit-Fake-`Setting` zeichnen und umlegen.
    for (const [i, key] of [[0, "allowObsidianLinks"], [1, "allowLocalImages"]] as const) {
      let onChange: ((v: boolean) => void) | null = null;
      const setting: any = { setName: () => setting, setDesc: () => setting, addToggle: (cb: any) => { cb({ setValue: () => ({ onChange: (f: any) => { onChange = f; } }) }); return setting; } };
      items[i].render(setting);
      onChange!(true);
      await vi.waitFor(() => { expect(host.settings[key]).toBe(true); });
    }
    expect(host.saveSettings).toHaveBeenCalledTimes(2);
  });

  it("Gruppe „Past chats“ steht hinter dem Chat: Ordner und Aufbewahrung in der Wortwahl des Kits, eine Änderung speichert und meldet die Aufbewahrung den offenen Fenstern", async () => {
    const { tab, host } = makeTab();
    const defs = tab.getSettingDefinitions() as any[];
    const g = defs.find(d => d.heading === "Past chats");
    expect(g).toBeTruthy();
    const items = g.items as any[];
    expect(items).toHaveLength(2);
    // Die Zeilen über das Kit-Fake-`Setting` zeichnen: Ordner als Text, Aufbewahrung als Regler; die Vorgabe der Aufbewahrung ist 0.
    let keepChange: ((v: number) => void) | null = null;
    let seenKeep: number | null = null;
    const keepSetting: any = { setName: () => keepSetting, setDesc: () => keepSetting, addSlider: (cb: any) => { const sl: any = { setLimits: () => sl, setValue: (v: number) => { seenKeep = v; return sl; }, onChange: (f: any) => { keepChange = f; return sl; } }; cb(sl); return keepSetting; } };
    items[1].render(keepSetting);
    expect(seenKeep).toBe(0);
    keepChange!(12);
    await vi.waitFor(() => { expect(host.settings.chatKeep).toBe(12); });
    await vi.waitFor(() => { expect(host.refreshChatArchive).toHaveBeenCalledTimes(1); });
    expect(host.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("Chat-Gruppe: deklarative Keys + render-Hatches, keine Sampling-Regler mehr", () => {
    const { tab } = makeTab();
    const g = (tab.getSettingDefinitions() as any[]).find(d => d.heading === "Chat");
    expect(g).toBeTruthy();
    const items = g.items as any[];
    const keys = items.filter(i => i.control).map(i => i.control.key);
    expect(keys).toEqual(["chatK", "chatInputPosition", "enterSends"]);
    // Endpunkte, Modelldetails, Fähigkeiten, Budget, Systemprompt (Kit system-prompt-setting) = 5 render-Hatches — kein globales Modellfeld mehr
    expect(items.filter(i => typeof i.render === "function").length).toBe(5);
    // Die Thinking-Test-Aktion ist entfallen: die Antwortpruefung und „Letzte Anfrage“ ersetzen sie
    expect(items.filter(i => typeof i.action === "function").length).toBe(0);
  });

  it("Smart-Apply-Gruppe: deklarative Keys inkl. folder + 1 render-Hatch + empty-Hinweis", () => {
    const { tab } = makeTab();
    const g = (tab.getSettingDefinitions() as any[]).find(d => d.heading === "Smart Apply");
    expect(g).toBeTruthy();
    const items = g.items as any[];
    const keys = items.filter(i => i.control).map(i => i.control.key);
    expect(keys).toEqual([
      "smartApplyEnabled", "templateDir", "smartApplyMaxTokens", "smartApplyDefaultMode",
    ]);
    expect(items.find(i => i.control?.key === "templateDir").control.type).toBe("folder");
    expect(items.filter(i => typeof i.render === "function").length).toBe(1); // Modell
    expect(items.filter(i => !i.control && !i.render && !i.action).length).toBe(1); // Verbindungs-Hinweis (empty)
  });
});

describe("resolvedOnOpen – Re-Resolve beim Tab-Öffnen", () => {
  it("getSettingDefinitions() allein feuert resolveAndReconnectChat NICHT (Getter ist rein)", () => {
    const { tab, host } = makeTab();
    tab.getSettingDefinitions();
    tab.getSettingDefinitions();
    expect(host.resolveAndReconnectChat).not.toHaveBeenCalled();
  });

  it("das Zeichnen der Definitionen feuert resolveAndReconnectChat genau einmal pro Öffnen (über den ersten render-Hatch), erneut nach hide()", () => {
    const { tab, host } = makeTab();
    const zeichne = () => renderSettingDefinitions(makeFakeEl() as any, tab.getSettingDefinitions(), tab, tab.app);
    const cleanups = [zeichne(), zeichne()];
    expect(host.resolveAndReconnectChat).toHaveBeenCalledTimes(1);
    tab.hide();
    cleanups.push(zeichne());
    expect(host.resolveAndReconnectChat).toHaveBeenCalledTimes(2);
    for (const c of cleanups) c();   // räumt den 2s-Poll aus renderEmbeddingStatus ab (sonst Timer-Leak über das Test-Teardown)
    tab.hide();
  });
});

describe("Umformatieren-Gruppe: eigene Funktionen", () => {
  function hatch(tab: any) {
    const holder = new Setting(makeFakeEl() as any);
    tab.renderReformatPresets(holder);
    return holder.settingEl as any;
  }
  it("die Gruppe steht vor Smart Apply und trägt einen render-Hatch", () => {
    const { tab } = makeTab();
    const defs = tab.getSettingDefinitions().filter((d: any) => d.type === "group") as any[];
    const i = defs.findIndex(g => g.heading === "Reformat");
    expect(i).toBeGreaterThan(0);
    expect(defs[i + 1].heading).toBe("Smart Apply");
    expect(defs[i].items.filter((x: any) => typeof x.render === "function").length).toBe(1);
  });
  it("„Funktion hinzufügen“ legt eine leere Zeile an, speichert und baut die Leiste neu auf", async () => {
    const { tab, host } = makeTab();
    hatch(tab);
    const add = (Setting as any).__last.components[0];     // die zuletzt gebaute Zeile ist die mit dem Knopf
    expect(add.textValue).toBe("Add function");
    await add.clickCB();
    expect(host.settings.reformatPresets.length).toBe(1);
    expect(host.settings.reformatPresets[0]).toMatchObject({ title: "", prompt: "" });
    expect(host.saveSettings).toHaveBeenCalled();
    expect(host.refreshReformatTransforms).toHaveBeenCalled();
  });
});

describe("Definitionen zeichnen", () => {
  it("rendert alle Gruppen ohne Crash", () => {
    const { tab } = makeTab();
    let cleanup: () => void = () => {};
    expect(() => { cleanup = renderSettingDefinitions(makeFakeEl() as any, tab.getSettingDefinitions(), tab, tab.app); }).not.toThrow();
    cleanup();   // räumt den 2s-Poll aus renderEmbeddingStatus ab (sonst Timer-Leak über das Test-Teardown)
    tab.hide();
  });
});

describe("getSettingDefinitions i18n", () => {
  it("liefert die Gruppentitel und Zeilennamen auf Englisch", () => {
    const { tab } = makeTab();
    const defs = tab.getSettingDefinitions();
    const flat = JSON.stringify(defs);
    // Statt eines bloßen not.toMatch() wird bei einem Treffer die Fundstelle (±40 Zeichen
    // Kontext) im Failure-Text mitgeliefert, statt nur "expected false to be true".
    const umlautMatch = flat.match(/.{0,40}[äöüßÄÖÜ].{0,40}/);
    expect(umlautMatch?.[0] ?? null, "deutsches Sonderzeichen im Array gefunden").toBeNull();
    // Nur das öffnende deutsche „: das schließende “ ist auch das öffnende Anführungszeichen des Englischen (Kit-Text „Empty means “…”“).
    const guillemetMatch = flat.match(/.{0,40}„.{0,40}/);
    expect(guillemetMatch?.[0] ?? null, "deutsches Anführungszeichen im Array gefunden").toBeNull();
  });
});

describe("settings render hatches i18n", () => {
  it("keine Text-Senke in settings.ts erreicht ein Literal, ohne durch t() zu laufen", () => {
    // Fix-Runde 1 (Task-7-Review): eine Wortliste bekannter deutscher Wörter ist ein
    // Schnappschuss der eigenen Arbeit, kein Wächter — der Reviewer hat das mit
    // `createEl("p", { text: "Verbindung" }) ` gezeigt (kein Sonderzeichen, kein Listen-Wort,
    // trotzdem ein Fund). Die Prüfung fragt deshalb nicht mehr "ist das deutsch?", sondern
    // "erreicht dieser String eine Text-Senke, ohne durch t() zu laufen?" — strukturell
    // entscheidbar, sprachunabhängig. Siehe tests/i18n/sink_guard.ts für Senken-Liste,
    // Ausnahmen (i18n-exempt-Marker, buchstabenlose Literale) und bekannte Grenzen.
    const findings = findUntranslatedSinks(join(__dirname, "..", "src", "settings.ts"));
    expect(findings.map(f => `${f.line}: ${f.text}`)).toEqual([]);
  });

  it("settings.ts zeichnet Modellfelder nur über den Kit-Picker — kein lokaler renderModelPicker, kein model_choice", () => {
    const src = readFileSync(join(__dirname, "..", "src", "settings.ts"), "utf8");
    expect(src).not.toMatch(/from "\.\/model_choice"/);
    expect(src).not.toMatch(/private renderModelPicker/);
    expect(src).toMatch(/from "\.\/vendor\/kit-obsidian\/model-picker"/);
  });
});

// UI-STANDARD §8 „Hilfe-Zeile (Settings)": erstes Element, „Open documentation" auf den Doku-Index
// und ein bug-Knopf auf die Issues. Es zaehlt nur diese Liste, deshalb ist die Reihenfolge hier zu pruefen.
describe("getSettingDefinitions – Hilfe-Zeile", () => {
  const DOCS = "https://github.com/johannes-kaindl/vault-rag/blob/main/docs/README.md";
  const ISSUES = "https://github.com/johannes-kaindl/vault-rag/issues";

  it("steht als ERSTES Element, vor jeder Gruppe", () => {
    const { tab } = makeTab();
    const first = (tab.getSettingDefinitions() as any[])[0];
    expect(first.type).toBeUndefined();
    expect(first.items).toBeUndefined();
    expect(first.name).toBe("Help");
    expect(typeof first.render).toBe("function");
  });

  it("oeffnet mit dem Text-Knopf den Doku-Index und mit dem bug-Knopf die Issues", () => {
    const opened: string[] = [];
    vi.stubGlobal("window", { open: (url: string) => { opened.push(url); } });
    try {
      const { tab } = makeTab();
      const first = (tab.getSettingDefinitions() as any[])[0];
      // Aufzeichnender Setting-Double: der Repo-Mock verwirft Knopf-Texte und Klick-Handler.
      const rec: { text?: string; icon?: string; tip?: string; docsClick?: () => void; bugClick?: () => void } = {};
      const setting: any = {
        setName() { return setting; },
        setDesc() { return setting; },
        addButton(cb: (b: any) => void) {
          const b = { setButtonText(t: string) { rec.text = t; return b; }, onClick(f: () => void) { rec.docsClick = f; return b; } };
          cb(b); return setting;
        },
        addExtraButton(cb: (b: any) => void) {
          const b = {
            setIcon(i: string) { rec.icon = i; return b; },
            setTooltip(t: string) { rec.tip = t; return b; },
            onClick(f: () => void) { rec.bugClick = f; return b; },
          };
          cb(b); return setting;
        },
      };
      first.render(setting);
      expect(rec.text).toBe("Open documentation");
      expect(rec.icon).toBe("bug");
      expect(rec.tip).toBe("Report an issue");
      rec.docsClick?.();
      rec.bugClick?.();
      expect(opened).toEqual([DOCS, ISSUES]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/** Systemprompt-Zeile aus dem Kit (Welle 38): Altwert übernommen, ausgelieferter Text als Platzhalter, Speichern normalisiert. */
describe("Systemprompt-Zeile (Kit system-prompt-setting)", () => {
  function renderPromptRow(stored: string) {
    const host = makeFakeHost();
    host.settings.chatSystemPrompt = stored;
    const { tab } = makeTab(host);
    const g = (tab.getSettingDefinitions() as any[]).find(d => d.heading === "Chat");
    const row = (g.items as any[]).find(i => i.name === "System prompt");
    expect(row).toBeTruthy();
    const setting = new Setting(makeFakeEl());
    row.render(setting);
    const field = (setting as any).components.find((c: any) => c.inputEl?.tagName === "TEXTAREA");
    return { host, field };
  }

  it("ein gespeicherter eigener Prompt steht nach dem Umstieg unverändert im Feld (Migration)", () => {
    const { field } = renderPromptRow("Antworte als Haiku.\n");
    expect(field.getValue()).toBe("Antworte als Haiku.\n");
    expect(field.placeholder).toBe(shippedSystemPrompt(true));
  });

  it("die Altvorgabe ist nach dem Laden leer (migrateSystemPrompt) und das Feld zeigt den Platzhalter", () => {
    const { field } = renderPromptRow("");
    expect(field.getValue()).toBe("");
  });

  it("Speichern normalisiert: ausgelieferter Text und Altvorgabe werden leer, eigener Text bleibt", async () => {
    const { host, field } = renderPromptRow("");
    field.onChangeCB(shippedSystemPrompt(true));
    await vi.waitFor(() => { expect(host.saveSettings).toHaveBeenCalledTimes(1); });
    expect(host.settings.chatSystemPrompt).toBe("");
    field.onChangeCB(`  ${LEGACY_SYSTEM_PROMPT}`);
    await vi.waitFor(() => { expect(host.saveSettings).toHaveBeenCalledTimes(2); });
    expect(host.settings.chatSystemPrompt).toBe("");
    field.onChangeCB("Eigen.");
    await vi.waitFor(() => { expect(host.saveSettings).toHaveBeenCalledTimes(3); });
    expect(host.settings.chatSystemPrompt).toBe("Eigen.");
  });
});

describe("MCP-Port: Entprellung beim Schließen", () => {
  it("tippt jemand den Port und schließt sofort, startet der Server trotzdem genau einmal neu (flush)", async () => {
    vi.useFakeTimers();
    const texte: any[] = [];
    const alt = Setting.prototype.addText;
    const spion = vi.spyOn(Setting.prototype, "addText").mockImplementation(function (this: any, cb: any) { return alt.call(this, (c: any) => { texte.push(c); cb(c); }); });
    try {
      const { tab, host } = makeTab();
      host.settings.mcpEnabled = true;
      host.restartMcpServer = vi.fn().mockResolvedValue(undefined);
      const aufraeumen = renderSettingDefinitions(makeFakeEl() as any, tab.getSettingDefinitions(), tab, tab.app);
      const port = texte.find((c) => c.placeholder === "8123");
      await port.onChangeCB("8140");
      await port.onChangeCB("8141");
      expect(host.restartMcpServer).not.toHaveBeenCalled();
      tab.hide();
      expect(host.restartMcpServer).toHaveBeenCalledTimes(1);
      expect(host.settings.mcpPort).toBe(8141);
      await vi.advanceTimersByTimeAsync(2000);
      expect(host.restartMcpServer).toHaveBeenCalledTimes(1);
      if (typeof aufraeumen === "function") aufraeumen();
    } finally { spion.mockRestore(); vi.useRealTimers(); }
  });
});
