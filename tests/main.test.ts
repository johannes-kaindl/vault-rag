// Verdrahtung: `main.ts` montiert die vendorte App, und `styles.css` ist die Kopie der App-Konstante. Die Fachtests liegen im obsidian-kit (`tests/apps/vault-retrieval`).
import { readFileSync } from "node:fs";
import type { App, PluginManifest } from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import VaultRagPlugin from "../src/main";
import { SEAM } from "../src/vendor/kit-app/vault-retrieval";
import { VAULT_RETRIEVAL_CSS } from "../src/vendor/kit-app/vault-retrieval/css";
import { isToolProviderApi } from "../src/vendor/kit/tool-provider";
import manifest from "../manifest.json";
import { makeFakeApp } from "./__mocks__/obsidian";

type Mock = { commands: { id: string }[]; views: Record<string, unknown>; settingTabs: unknown[]; cliHandlers: Record<string, unknown>; registered: Array<() => unknown> };

const COMMANDS = [
  "pause-embedding", "reindex-vault", "heal-index", "restore-index-backup", "open-related", "open-semantic-search", "open-vault-chat", "toggle-thinking", "smart-apply-active-note", "reformat-selection", "annotate-template", "derive-template", "open-sidebar", "smart-apply-run",
];
const CLI = ["status", "related", "search", "pause", "resume", "reindex", "reindex-cancel"];

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Verdrahtung", () => {
  it("montiert die Kit-App beim Laden: Befehle, Ansicht, Einstellungs-Tab, CLI, Naht und Plugin-API; das Entladen läuft durch", async () => {
    vi.stubGlobal("activeDocument", document);
    vi.stubGlobal("activeWindow", window);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plugin = new (VaultRagPlugin as unknown as new (a: App, m: PluginManifest) => VaultRagPlugin)(makeFakeApp() as App, manifest as PluginManifest);
    await plugin.onload();
    const mock = plugin as unknown as Mock;
    expect(mock.commands).toHaveLength(20);
    for (const id of COMMANDS) expect(mock.commands.map((c) => c.id), id).toContain(id);
    expect(Object.keys(mock.views)).toEqual(["vault-retrieval-hub"]);
    expect(mock.settingTabs).toHaveLength(1);
    expect(Object.keys(mock.cliHandlers)).toEqual(CLI.map((n) => `${manifest.id}:${n}`));
    const seam = plugin as unknown as Record<string, unknown>;
    for (const name of SEAM) expect(Object.getOwnPropertyDescriptor(plugin, name), name).toBeDefined();
    expect(isToolProviderApi(seam.api)).toBe(true);
    expect((seam.settings as { indexDir: string }).indexDir).toBe("_vaultrag");
    expect(typeof seam.openHub).toBe("function");
    for (const callback of [...mock.registered].reverse()) callback();
  });

  it("styles.css ist die Kopie der App-Konstante", () => {
    const css = readFileSync("styles.css", "utf8");
    expect(css.slice(css.indexOf("\n") + 1)).toBe(VAULT_RETRIEVAL_CSS);
  });
});
