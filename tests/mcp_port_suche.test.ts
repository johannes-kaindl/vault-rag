// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import * as http from "node:http";
import { Platform, requestUrl } from "obsidian";
import VaultRagPlugin from "../src/main";
import "../src/i18n/strings";

/** Verdrahtung der Port-Suche (Welle 40): die echte Methode `doStartMcpServer` läuft auf einem Objekt mit den Mitgliedern, die sie liest; belegt wird der Port mit einem echten Server. */
const belegt: http.Server[] = [];
const hosts: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const h of hosts) await h.close();
  for (const s of belegt) await new Promise<void>((r) => s.close(() => r()));
  hosts.length = 0; belegt.length = 0;
});

async function belegePort(): Promise<number> {
  const s = http.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  belegt.push(s);
  return (s.address() as { port: number }).port;
}

type Start = { doStartMcpServer(this: unknown, searchPorts?: boolean): Promise<void> };

function plugin(port: number) {
  const fake: Record<string, unknown> = {
    settings: { mcpEnabled: true, mcpPort: port },
    mcpServer: null, mcpLastStartError: null,
    manifest: { version: "0.0.0" },
    app: { vault: { getAbstractFileByPath: () => null, adapter: { read: async () => "" } } },
    ensureMcpToken: () => "geheim",
    facadeFor: () => ({}),
    saveSettings: vi.fn(async () => undefined),
    stopMcpServer: async () => undefined,
    reportMcpStartError: (VaultRagPlugin.prototype as unknown as { reportMcpStartError(r: unknown): void }).reportMcpStartError,
  };
  return fake;
}

const starte = async (fake: Record<string, unknown>, suche: boolean) => {
  const prev = Platform.isDesktop;
  Platform.isDesktop = true;
  try { await (VaultRagPlugin.prototype as unknown as Start).doStartMcpServer.call(fake, suche); } finally { Platform.isDesktop = prev; }
  const h = fake.mcpServer as { close(): Promise<void> } | null;
  if (h) hosts.push(h);
};

describe("MCP-Port-Suche in main.ts", () => {
  it("ohne Suche bleibt der belegte Port ein Fehler mit Port, nichts wird gespeichert", async () => {
    const port = await belegePort();
    const fake = plugin(port);
    await starte(fake, false);
    expect(fake.mcpServer).toBeNull();
    expect(fake.mcpLastStartError).toEqual({ kind: "port-in-use", port });
    expect(fake.saveSettings).not.toHaveBeenCalled();
  });

  it("mit Suche läuft der Server auf einem freien Port, der gespeichert wird", async () => {
    const port = await belegePort();
    const fake = plugin(port);
    await starte(fake, true);
    const h = fake.mcpServer as { port: number; url: string };
    expect(h.port).toBeGreaterThan(port);
    expect((fake.settings as { mcpPort: number }).mcpPort).toBe(h.port);
    expect(fake.saveSettings).toHaveBeenCalled();
    expect(fake.mcpLastStartError).toBeNull();
  });
});

describe("Token-Wechsel in main.ts", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  type Proto = { rotateMcpToken(this: unknown): Promise<{ rotated: boolean; clientsAffected: boolean }>; mcpSelfCheck(this: unknown): Promise<string>; mcpServerAddress(this: unknown): string | null };
  const proto = VaultRagPlugin.prototype as unknown as Proto;

  async function laufend() {
    vi.stubGlobal("window", globalThis);   // `withTimeout` im Selbsttest nimmt die Zeitgeber vom Fenster
    const fake = plugin(0);
    await starte(fake, false);
    Object.assign(fake, { storeMcpToken: (v: string) => { (fake.settings as { mcpToken?: string }).mcpToken = v; }, mcpServerAddress: proto.mcpServerAddress });
    (fake.settings as { mcpToken?: string }).mcpToken = "geheim";
    const status: number[] = [];
    vi.mocked(requestUrl).mockImplementation((async (o: { url: string; method: string; headers: Record<string, string>; body: string }) => {
      const r = await fetch(o.url, { method: o.method, headers: o.headers, body: o.body });
      status.push(r.status);
      return { status: r.status, text: await r.text() };
    }) as never);
    return { fake, status };
  }

  it("der eigene Selbsttest zählt nicht als verbundener Client", async () => {
    const { fake, status } = await laufend();
    await proto.mcpSelfCheck.call(fake);
    expect(status).toEqual([200]);
    expect(await proto.rotateMcpToken.call(fake)).toMatchObject({ rotated: true, clientsAffected: false });
  });

  it("das neue Token gilt am laufenden Server, ein vorher verbundener Client wird gemeldet", async () => {
    const { fake } = await laufend();
    const server = fake.mcpServer as { url: string };
    const frage = (token: string) => fetch(server.url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }).then((r) => r.status);
    expect(await frage("geheim")).not.toBe(401);
    expect(await proto.rotateMcpToken.call(fake)).toMatchObject({ clientsAffected: true });
    expect(fake.mcpServer).toBe(server);
    expect(await frage("geheim")).toBe(401);
    expect(await frage((fake.settings as { mcpToken: string }).mcpToken)).not.toBe(401);
  });
});
