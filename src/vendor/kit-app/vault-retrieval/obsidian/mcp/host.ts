// vendored from obsidian-kit@0.149.0, src/apps/vault-retrieval/obsidian/mcp/host.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der MCP-Server des Plugins: Sicherheit (Loopback, Bearer, Host-Prüfung, Größenlimit) und Lebenslauf trägt der Kit-Wirt `startMcpHost`; hier stehen nur das SDK und die Werkzeuge.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { startMcpHost, type McpHostStartResult } from "../../../../kit-obsidian/mcp-host";
import { McpTools } from "../../core/mcp/tools";
import { registerTools } from "../../core/mcp/register_tools";

/** So viele folgende Ports probiert die Port-Suche (beim Einschalten und auf Knopfdruck). */
export const MCP_PORT_SEARCH = 20;

export interface VaultMcpHostOptions {
  port: number;
  token: string;
  tools: McpTools;
  version: string;
  /** Bei belegtem Port die nächsten `MCP_PORT_SEARCH` Ports versuchen (Vorgabe: nein, der Konflikt wird gemeldet). */
  searchPorts?: boolean;
  onError?: (e: unknown) => void;
}

export function startVaultMcpHost(o: VaultMcpHostOptions): Promise<McpHostStartResult> {
  return startMcpHost<StreamableHTTPServerTransport>({
    port: o.port,
    token: o.token,
    searchPorts: o.searchPorts ? MCP_PORT_SEARCH : 0,
    onError: o.onError,
    createServer: () => {
      const server = new McpServer({ name: "vault-retrieval", version: o.version });   // i18n-exempt: MCP-Server-Kennung (Protokoll, kein UI-Text)
      registerTools(server, o.tools);
      return server;
    },
    // Den DNS-Rebinding-Schutz (Host-Kopfzeile) prüft der Kit-Wirt selbst, vor Token und Body; die gleichnamigen Optionen des SDK-Transports sind veraltet und hätten dasselbe ein zweites Mal geprüft.
    createTransport: () => new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }),
  });
}
