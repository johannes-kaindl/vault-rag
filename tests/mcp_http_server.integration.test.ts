// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import * as http from "node:http";
import { VectorIndex, IndexManifest } from "../src/vendor/kit/vector-index";
import { McpTools } from "../src/mcp/tools";
import { RetrievalFacade } from "../src/retrieval_facade";
import { startVaultMcpHost, type VaultMcpHostOptions } from "../src/mcp/host";
import type { McpHost } from "../src/vendor/kit-obsidian/mcp-host";

const DIM = 4;
function index(): VectorIndex {
  const m: IndexManifest = { schema_version: 1, embedding_model: "x", index_dim: DIM, scale: 127, count: 2, granularity: "note", quant: "int8" };
  const v = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0]);
  return new VectorIndex(m, ["a.md", "b.md"], v);
}
const deps = new RetrievalFacade({
  getIndex: () => index(),
  embedderReady: async () => true,
  embed: async () => [new Float32Array([1, 0, 0, 0])],
  settings: () => ({ k: 20, minSim: 0, exclude: [] }),
  readVault: async (p) => `# ${p}`,
});

let handles: McpHost[] = [];
afterEach(async () => { for (const h of handles) await h.close(); handles = []; });

const optionen = (over: Partial<VaultMcpHostOptions> = {}): VaultMcpHostOptions => ({ port: 0, token: "geheim", tools: new McpTools(deps), version: "9.9.9", ...over });
async function starte(over: Partial<VaultMcpHostOptions> = {}): Promise<McpHost> {
  const r = await startVaultMcpHost(optionen(over));
  if (!r.ok) throw new Error(`Start abgelehnt: ${r.reason}`);
  handles.push(r.host);
  return r.host;
}
const INIT = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } } };

// Ein MCP-initialize + tools/call in EINEM stateless POST-Muster.
async function mcpCall(port: number, token: string, body: unknown): Promise<{ status: number; text: string }> {
  const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
      ...(token ? { "Authorization": `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, text: await res.text() };
}

// Roher node:http-Request mit gefälschtem Host-Header (fetch() verbietet das Überschreiben
// von Host, daher hier bewusst node:http statt fetch).
function rawRequest(port: number, host: string, body: unknown): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/mcp",
        method: "POST",
        headers: {
          "Host": host,
          "Content-Type": "application/json",
          "Accept": "application/json, text/event-stream",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (c: Buffer) => { text += c.toString("utf-8"); });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text }));
      },
    );
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

describe("MCP HTTP-Server", () => {
  it("bindet auf 127.0.0.1, die URL trägt den laufenden Port", async () => {
    const h = await starte();
    expect(h.port).toBeGreaterThan(0);
    expect(h.url).toBe(`http://127.0.0.1:${h.port}/mcp`);
  });

  it("401 ohne/falschen Token", async () => {
    const h = await starte();
    expect((await mcpCall(h.port, "", INIT)).status).toBe(401);
    expect((await mcpCall(h.port, "falsch", INIT)).status).toBe(401);
  });

  it("initialize antwortet mit dem Server-Namen bei gültigem Token", async () => {
    const h = await starte();
    const r = await mcpCall(h.port, "geheim", INIT);
    expect(r.status).toBe(200);
    expect(r.text).toContain("vault-retrieval");
  });

  it("lehnt gefälschten Host-Header ab (DNS-Rebinding-Schutz)", async () => {
    const h = await starte();
    expect((await rawRequest(h.port, "evil.com", INIT)).status).toBe(403);
  });

  it("ein neues Token gilt ab der nächsten Anfrage ohne Neustart", async () => {
    const h = await starte();
    await mcpCall(h.port, "geheim", INIT);
    expect(h.rotateToken("neu")).toMatchObject({ rotated: true, clientsAffected: true });
    expect((await mcpCall(h.port, "geheim", INIT)).status).toBe(401);
    expect((await mcpCall(h.port, "neu", INIT)).status).toBe(200);
  });

  it("ohne Token startet nichts (kein „Auth aus“)", async () => {
    expect(await startVaultMcpHost(optionen({ token: "" }))).toEqual({ ok: false, reason: "no-token" });
  });

  it("ein belegter Port ist ein Wert; mit Port-Suche läuft der Server auf dem nächsten freien", async () => {
    const erster = await starte();
    const belegt = await startVaultMcpHost(optionen({ port: erster.port }));
    expect(belegt).toMatchObject({ ok: false, reason: "port-in-use", port: erster.port });
    const zweiter = await starte({ port: erster.port, searchPorts: true });
    expect(zweiter.moved).toBe(true);
    expect(zweiter.port).toBeGreaterThan(erster.port);
    expect((await mcpCall(zweiter.port, "geheim", INIT)).status).toBe(200);
  });
});

describe("MCP ohne Desktop-Platform", () => {
  it("startet keinen Node-Server", async () => {
    const { Platform } = await import("obsidian");
    const prev = Platform.isDesktop;
    Platform.isDesktop = false;
    try {
      expect(await startVaultMcpHost(optionen())).toEqual({ ok: false, reason: "desktop-only" });
    } finally {
      Platform.isDesktop = prev;
    }
  });
});
