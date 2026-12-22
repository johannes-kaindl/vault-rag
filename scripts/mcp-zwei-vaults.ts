/**
 * MCP-Port bei zwei echten Vaults in EINER Obsidian-Instanz: beide tragen denselben Port. Erwartet: der erste hält ihn, der zweite meldet
 * `port-in-use` (oder läuft auf einem anderen), und nach dem Weg des Knopfs „Nächsten freien Port nehmen“ laufen beide auf verschiedenen Ports,
 * jeder mit seinem eigenen Token (ein Client des einen bekommt nie den Server des anderen).
 *
 * Startet eine eigene Zweitinstanz mit fremdem HOME und zwei Wegwerf-Vaults unter dem Temp-Ordner; baut vorher mit `npm run build`.
 * Der Port ist absichtlich nicht 8123 (dort kann die reguläre Instanz lauschen).
 *
 *   npm run build && python3 ~/.claude/hooks/obsidian-cdp-lock.py acquire --warten --label vault-rag --intent "MCP zwei Vaults" --exclusive all --port 9399 --ttl 600 && \
 *   npx esbuild scripts/mcp-zwei-vaults.ts --bundle --platform=node --format=esm --outfile=.mcp-zwei-vaults.mjs --log-level=warning && \
 *   node .mcp-zwei-vaults.mjs --port 9399
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cwd } from "node:process";
import { attachTo, bereiteInstanzVor, pollUntil, zweitinstanzStartargumente, type Cdp } from "../../../tools/obsidian-cdp/cdp.js";
import { createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import { beendeZweitinstanzMitHome, starteZweitinstanzMitHome } from "../../../tools/obsidian-cdp/zweitinstanz.js";

const PLUGIN_ID = "vault-retrieval";
const MCP_PORT = 8211;
const PUNKTE = [
  "Vault A hält den eingestellten Port",
  "Vault B läuft nicht auf demselben Port: Startfehler port-in-use oder anderer Port",
  "Nach „Nächsten freien Port nehmen“ laufen beide auf verschiedenen Ports",
  "Kontrolle: der Token von B öffnet den Server von B und nicht den von A",
] as const;

interface Lage { laeuft: boolean; adresse: string | null; port: number; fehler: string | null; token: string }

const LAGE = `const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
  return { laeuft: p.mcpServerRunning(), adresse: p.mcpServerAddress(), port: p.settings.mcpPort, fehler: p.mcpStartError(), token: p.settings.mcpToken };`;

function baueVault(wurzel: string, name: string): string {
  const vault = join(wurzel, name);
  const ziel = join(vault, ".obsidian", "plugins", PLUGIN_ID);
  mkdirSync(ziel, { recursive: true });
  for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(join(cwd(), f), join(ziel, f));
  writeFileSync(join(ziel, "data.json"), JSON.stringify({ mcpEnabled: true, mcpPort: MCP_PORT }));
  writeFileSync(join(vault, ".obsidian", "community-plugins.json"), JSON.stringify([PLUGIN_ID]));
  writeFileSync(join(vault, "Notiz.md"), "# Notiz\n");
  return vault;
}

async function verbinde(port: number, name: string): Promise<Cdp> {
  for (let i = 0; i < 60; i++) {
    const c = await attachTo("workspace", port, name).catch(() => null);
    if (c) return c;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Kein Fenster für Vault ${name} auf Port ${port}`);
}

async function lage(c: Cdp): Promise<Lage> {
  const l = await pollUntil<Lage>(c, `const p = app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}];
    if (!p || (!p.mcpServerRunning() && !p.mcpStartError())) return null; ${LAGE}`, 30_000, 500);
  return l ?? await c.evaluate<Lage>(LAGE);
}

async function initialize(url: string, token: string): Promise<number> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "probe", version: "1" } } }),
  });
  return res.status;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const port = Number(args.value("port"));
  if (!Number.isInteger(port)) throw new Error("--port <Zahl> fehlt");
  const bilanz = createBilanz({ punkte: PUNKTE });
  const wurzel = mkdtempSync(join(tmpdir(), "vault-rag-mcp-zwei-"));
  const namen = ["mcp-a", "mcp-b"] as const;
  const pfade = namen.map((n) => baueVault(wurzel, n));
  const inst = starteZweitinstanzMitHome({
    port, profilBasis: "/tmp/obs-test-vault-rag-mcp", vaultName: namen[0], vaultPfad: pfade[0]!, frisch: true,
    startargumente: (profil) => {
      // Der Helfer trägt einen Vault ein; hier öffnen beide Fenster desselben Prozesses.
      writeFileSync(join(profil, "obsidian.json"), JSON.stringify({ vaults: Object.fromEntries(namen.map((n, i) => [n, { path: pfade[i], ts: Date.now() + i, open: true }])) }));
      return zweitinstanzStartargumente({ profil, port, sprache: "en" });
    },
  });
  const fenster: Cdp[] = [];
  try {
    // Nacheinander vorbereiten: A startet seinen Server zuerst und hält damit den Port.
    for (const n of namen) {
      const c = await verbinde(port, n);
      fenster.push(c);
      console.log(`  ${n}: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: n })).hinweis}`);
    }
    const [a, b] = fenster as [Cdp, Cdp];
    const la = await lage(a);
    const lb = await lage(b);
    bilanz.record(PUNKTE[0], la.laeuft && la.port === MCP_PORT, `A: läuft ${la.laeuft}, Port ${la.port}, Adresse ${la.adresse ?? "-"}, Fehler ${la.fehler ?? "-"}`);
    bilanz.record(PUNKTE[1], lb.laeuft ? lb.adresse !== la.adresse : lb.fehler === "port-in-use", `B: läuft ${lb.laeuft}, Port ${lb.port}, Adresse ${lb.adresse ?? "-"}, Fehler ${lb.fehler ?? "-"}`);
    if (!lb.laeuft) await b.evaluate(`await app.plugins.plugins[${JSON.stringify(PLUGIN_ID)}].restartMcpServer({ searchPorts: true }); return true;`);
    const nach = await lage(b);
    bilanz.record(PUNKTE[2], la.laeuft && nach.laeuft && la.adresse !== nach.adresse, `A ${la.adresse ?? "-"} · B ${nach.adresse ?? "-"} (gespeicherter Port ${nach.port})`);
    if (la.adresse && nach.adresse) {
      const eigen = await initialize(nach.adresse, nach.token);
      const fremd = await initialize(la.adresse, nach.token);
      bilanz.record(PUNKTE[3], eigen === 200 && fremd === 401, `B mit B-Token: HTTP ${eigen} (Soll 200) · A mit B-Token: HTTP ${fremd} (Soll 401)`);
    } else bilanz.unmeasured(PUNKTE[3], "nicht beide Server laufen");
  } finally {
    for (const c of fenster) c.close();
    await beendeZweitinstanzMitHome(inst);
    rmSync(wurzel, { recursive: true, force: true });
  }
  bilanz.abschluss();
}

runDriver(main);
