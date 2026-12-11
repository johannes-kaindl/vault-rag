// vendored from obsidian-kit@0.149.0, src/obsidian/mcp-host.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Platform } from "obsidian";
import { isAuthorized } from "../kit/mcp-auth";
import { errorMessage } from "../kit/error-message";

/** Der HTTP-Wirt für einen MCP-Server im Plugin (Welle 40, kw40d; Vorlage vault-rag `src/mcp/http_server.ts` und `auth.ts`, Task „MCP-Unterbau aus vault-rag ins Kit heben“ und Task „MCP-Port 8123
 *  kollidiert zwischen Vaults“): hört auf `127.0.0.1`, nimmt nur `POST /mcp` an und gibt jede Anfrage erst nach den Prüfungen an den MCP-Server des Plugins weiter. Das Kit trägt die Sicherheit und den
 *  Lebenslauf des Servers; das Plugin trägt nur seine Werkzeuge.
 *
 *  **Reihenfolge je Anfrage (jede Stufe ist ein Test mit Positivkontrolle):** Pfad genau `/mcp` (sonst 404), `Host` ist `127.0.0.1:<Port>` oder `localhost:<Port>` (sonst 403, Schutz gegen DNS-Rebinding),
 *  Bearer-Token (sonst 401, **bevor der Body gelesen wird**), Methode `POST` (sonst 405 mit `Allow`), Größe (`Content-Length` über `maxBodyBytes` ergibt 413 ohne Lesen, ein Strom über dem Limit bricht ab und
 *  ergibt 413), gültiges JSON (sonst 400 mit JSON-RPC-Fehler −32700). Danach `createServer()` und `createTransport({ allowedHosts })` je Anfrage (zustandslos, kein Session-State), `connect`,
 *  `handleRequest`; beim Schließen der Antwort werden beide geschlossen. Ein Fehler im Handler ist 500 mit festem Text (die Meldung geht an `onError`, nie in die Antwort). **Kein CORS**, kein `Origin`-Test
 *  (Clients wie Claude Code senden keinen); der Bearer-Header erzwingt für einen Browser einen Preflight, den der Wirt mit 401 beantwortet.
 *
 *  **Abweichungen von vault-rag, jede mit Grund:**
 *  - **Ein leeres Token ist abgelehnt, nicht „Auth aus“** (`isAuthorized` aus code-kit `mcp-auth`, Task-Eintrag vom 2026-11-03): `startMcpHost` startet ohne Token gar nicht (`no-token`). vault-rag kannte „Auth aus“; was es dafür
 *    bräuchte, steht im Bericht, nicht im Kit.
 *  - **Pfad genau `/mcp`** statt `startsWith("/mcp")` (vault-rag nahm auch `/mcpx`).
 *  - **413 und 400** sind neu (vault-rag las jeden Body unbegrenzt und beantwortete kaputtes JSON mit 500 und der Fehlermeldung).
 *  - **Das SDK ist nicht im Kit.** Der Wirt kennt nur die zwei Formen, die er braucht (`McpServerLike`, `McpTransportLike`); `createServer` und `createTransport` reichen das Plugin mit seinem SDK herein, in der
 *    Regel `() => registerTools(new McpServer({ name, version }))` und `() => new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`.
 *    Grund: Die Werkzeuge brauchen das SDK im Plugin ohnehin (Schemata mit `zod`), und das Kit bleibt ohne Laufzeit-Abhängigkeit. Den `Host` prüft der Wirt selbst, bevor es einen Transport gibt; die SDK-Optionen `enableDnsRebindingProtection`/`allowedHosts` sind dort als veraltet markiert und unnötig.
 *
 *  **Der Start ist ein Wert, keine Ausnahme** (`McpHostStartResult`, wie die Nachbar-Verträge): ein belegter Port ist `{ ok: false, reason: "port-in-use", port, tried }`, damit die Statuszeile der Einstellungen den
 *  Konflikt und den Port zeigen kann (eine Notice von 8 Sekunden verschwindet, der Client bekommt den 401 des fremden Servers; gemessen 2026-12-01, drei Vaults auf Port 8123). Mit `searchPorts: n` versucht der
 *  Wirt bei einem belegten Port die nächsten `n` Ports der Reihe nach und bindet den ersten freien (ohne Lücke zwischen Prüfen und Binden); `host.moved` und `host.port` sagen, wo er läuft. Die Knopfzeile
 *  „Nächsten freien Port nehmen“ ruft also `startMcpHost` mit `searchPorts` und speichert danach `host.port`. **Das Client-Snippet trägt `host.url`**, nie den eingestellten Port: der laufende Port ist lesbar.
 *
 *  **Token drehen:** `host.rotateToken(next)` gilt sofort für die nächste Anfrage und meldet `clientsAffected` (seit dem Start oder dem letzten Drehen hat ein Client mit dem Token angefragt) und `lastClientAt`.
 *  `tokenRotationNotice(rotation, strings?)` ist der Text dazu (EN, DE): verbundene Clients brauchen das neue Token, das Snippet neu kopieren. Der Selbsttest des Plugins sendet `X-Okit-Self: 1` (`MCP_SELF_HEADER`) und zählt nicht als verbundener Client. Der Wirt kennt das Token nur im Speicher und schreibt es nirgends hin. */
export interface McpHttpRequest {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: "data", listener: (chunk: Uint8Array) => void): unknown;
  on(event: "end", listener: () => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
  destroy?(): unknown;
}
export interface McpHttpResponse {
  headersSent: boolean;
  writeHead(statusCode: number, headers?: Record<string, string>): unknown;
  end(chunk?: string, cb?: () => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

/** Was der Wirt vom Transport des SDK braucht (`StreamableHTTPServerTransport` erfüllt es). `req` und `res` sind zur Laufzeit echte `node:http`-Objekte. */
export interface McpTransportLike {
  handleRequest: (req: never, res: never, body?: unknown) => Promise<void>;
  close(): Promise<void> | void;
}
/** Was der Wirt vom MCP-Server des SDK braucht (`McpServer` erfüllt es). */
export interface McpServerLike<T extends McpTransportLike> {
  connect(transport: T): Promise<void>;
  close(): Promise<void> | void;
}

export interface McpHostOptions<T extends McpTransportLike> {
  /** Der gewünschte Port; `0` lässt das System wählen (Tests). */
  port: number;
  /** Das Bearer-Token; leer ist ein Fehlerwert (`no-token`), nie „Auth aus“. */
  token: string;
  /** Ein frischer MCP-Server je Anfrage, mit den Werkzeugen des Plugins. */
  createServer(): McpServerLike<T> | Promise<McpServerLike<T>>;
  /** Ein frischer zustandsloser Transport je Anfrage. `allowedHosts` ist die Liste, die der Wirt selbst schon geprüft hat; der Transport muss sie nicht beachten (die SDK-Option dafür ist veraltet). */
  createTransport(o: { allowedHosts: string[] }): T;
  /** Größtes erlaubtes Body-Maß in Bytes (Standard 1 MiB). */
  maxBodyBytes?: number;
  /** Bei einem belegten Port so viele folgende Ports versuchen (Standard 0: keiner, der Konflikt wird gemeldet). */
  searchPorts?: number;
  /** Ein Fehler im Handler; die Antwort trägt nur einen festen Text. */
  onError?(e: unknown): void;
}

export interface McpHostStats {
  authorized: number;
  unauthorized: number;
  lastAuthorizedAt: number | null;
  lastUnauthorizedAt: number | null;
}
export interface McpTokenRotation {
  /** `false` nur bei einem leeren neuen Token (es bleibt das alte). */
  rotated: boolean;
  /** Seit dem Start oder dem letzten Drehen hat ein Client mit dem bisherigen Token angefragt: er braucht das neue. */
  clientsAffected: boolean;
  /** Zeit (ms seit Epoche) der letzten gültigen Anfrage mit dem bisherigen Token. */
  lastClientAt: number | null;
}
export interface McpHost {
  /** Der Port, auf dem der Server wirklich läuft. */
  port: number;
  /** Der gewünschte Port aus den Optionen. */
  requestedPort: number;
  /** Er läuft auf einem anderen Port als gewünscht (die Port-Suche hat ihn verschoben). */
  moved: boolean;
  /** `http://127.0.0.1:<port>/mcp`: gehört in das Client-Snippet. */
  url: string;
  close(): Promise<void>;
  rotateToken(next: string): McpTokenRotation;
  stats(): McpHostStats;
}
export type McpHostStartResult =
  | { ok: true; host: McpHost }
  /** Der gewünschte Port ist belegt (und, mit `searchPorts`, die folgenden auch): `port` ist der gewünschte, `tried` alle versuchten. */
  | { ok: false; reason: "port-in-use"; port: number; tried: number[] }
  | { ok: false; reason: "desktop-only" }
  | { ok: false; reason: "no-token" }
  | { ok: false; reason: "error"; message: string };

export const MCP_HOST_DEFAULT_MAX_BODY = 1024 * 1024;
/** Der Kopf, den der Selbsttest des Plugins mitsendet (`X-Okit-Self: 1`): die Anfrage zählt in `stats`, aber nicht als verbundener Client für `rotateToken`. Er öffnet nichts: das Token wird davor geprüft. */
export const MCP_SELF_HEADER = "x-okit-self";
const BIND_HOST = "127.0.0.1";
const MCP_PATH = "/mcp";

/** `node:http` nur im `Platform.isDesktop`-Zweig laden. Diese Form (dynamischer Import im Ternary-Consequent) besteht beide Store-Scan-Regeln (vault-rag, durchgemessen 2026-07-24): ein statischer Import meldet
 *  `no-nodejs-modules`, `require` meldet `no-require-imports`. Das Bundle des Plugins schreibt `node:*` zu `require()` um (esbuild-Plugin `node-builtin-require` der Plugins). */
function importNodeHttp(): Promise<typeof import("node:http")> {
  return Platform.isDesktop ? import("node:http") : Promise.reject(new Error("Desktop-only"));
}

function send(res: McpHttpResponse, status: number, text: string, extra: Record<string, string> = {}): void {
  if (res.headersSent) { res.end(); return; }
  // Eine Absage schließt die Verbindung: ein Client, der einen großen Body schon schickt, wird nicht bis zum Ende bedient, nur um ihn zu verwerfen.
  res.writeHead(status, { "Content-Type": "text/plain", Connection: "close", ...extra });
  res.end(text);
}

function sendJsonRpcError(res: McpHttpResponse, status: number, code: number, message: string): void {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { "Content-Type": "application/json", Connection: "close" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }));
}

type BodyResult = { ok: true; text: string } | { ok: false; reason: "too-large" | "failed" };

function readBody(req: McpHttpRequest, max: number): Promise<BodyResult> {
  return new Promise((resolve) => {
    const declared = req.headers["content-length"];
    if (typeof declared === "string" && /^\d+$/.test(declared) && Number(declared) > max) { resolve({ ok: false, reason: "too-large" }); return; }
    const chunks: Uint8Array[] = [];
    let size = 0;
    let done = false;
    const finish = (r: BodyResult): void => { if (!done) { done = true; resolve(r); } };
    req.on("data", (c: Uint8Array) => {
      if (done) return;
      size += c.byteLength;
      if (size > max) { finish({ ok: false, reason: "too-large" }); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const all = new Uint8Array(size);
      let at = 0;
      for (const c of chunks) { all.set(c, at); at += c.byteLength; }
      finish({ ok: true, text: new TextDecoder().decode(all) });
    });
    req.on("error", () => { finish({ ok: false, reason: "failed" }); });
  });
}

/** Startet den Wirt. Wirft nie: jeder Misserfolg ist ein Wert (`McpHostStartResult`). */
export async function startMcpHost<T extends McpTransportLike>(opts: McpHostOptions<T>): Promise<McpHostStartResult> {
  if (!Platform.isDesktop) return { ok: false, reason: "desktop-only" };
  if (typeof opts.token !== "string" || opts.token === "") return { ok: false, reason: "no-token" };
  let token = opts.token;
  const maxBody = opts.maxBodyBytes ?? MCP_HOST_DEFAULT_MAX_BODY;
  const stats: McpHostStats = { authorized: 0, unauthorized: 0, lastAuthorizedAt: null, lastUnauthorizedAt: null };
  let authorizedSinceRotation = 0;
  let lastClientAt: number | null = null;
  let boundPort = opts.port;
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) return { ok: false, reason: "error", message: `Invalid port: ${String(opts.port)}` };

  let http: typeof import("node:http");
  try { http = await importNodeHttp(); } catch (e) { return { ok: false, reason: "error", message: errorMessage(e) }; }

  const handle = async (req: McpHttpRequest, res: McpHttpResponse): Promise<void> => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== MCP_PATH) { send(res, 404, "Not Found"); return; }
    const host = req.headers["host"];
    if (typeof host !== "string" || (host !== `127.0.0.1:${boundPort}` && host !== `localhost:${boundPort}`)) { send(res, 403, "Forbidden"); return; }
    if (!isAuthorized(req.headers["authorization"] as string | undefined, token)) {
      stats.unauthorized += 1;
      stats.lastUnauthorizedAt = Date.now();
      send(res, 401, "Unauthorized");
      return;
    }
    stats.authorized += 1;
    stats.lastAuthorizedAt = Date.now();
    // Der Selbsttest des Plugins (es ruft seinen eigenen Server wie ein Client) ist kein verbundener Client: sonst meldete jedes Drehen „Clients betroffen“.
    if (req.headers[MCP_SELF_HEADER] === undefined) { authorizedSinceRotation += 1; lastClientAt = stats.lastAuthorizedAt; }
    if (req.method !== "POST") { send(res, 405, "Method Not Allowed", { Allow: "POST" }); return; }
    const body = await readBody(req, maxBody);
    if (!body.ok) {
      if (body.reason === "too-large") { send(res, 413, "Payload Too Large"); req.destroy?.(); } else { send(res, 400, "Bad Request"); }
      return;
    }
    let parsed: unknown;
    try { parsed = JSON.parse(body.text); } catch { sendJsonRpcError(res, 400, -32700, "Parse error"); return; }
    const server = await opts.createServer();
    const transport = opts.createTransport({ allowedHosts: [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`] });
    res.on("close", () => { void Promise.resolve(transport.close()).catch(() => undefined); void Promise.resolve(server.close()).catch(() => undefined); });
    await server.connect(transport);
    await (transport.handleRequest as (req: unknown, res: unknown, body?: unknown) => Promise<void>).call(transport, req, res, parsed);
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      try { await handle(req, res); } catch (e) {
        try { opts.onError?.(e); } catch { /* ein werfender Beobachter stört den Wirt nicht */ }
        send(res, 500, "Internal Server Error");
      }
    })();
  });

  const tried: number[] = [];
  const attempts = opts.port === 0 ? 1 : 1 + Math.max(0, Math.floor(opts.searchPorts ?? 0));
  for (let i = 0; i < attempts; i += 1) {
    const candidate = opts.port + i;
    if (candidate > 65535) break;
    tried.push(candidate);
    const outcome = await new Promise<{ ok: true } | { ok: false; code: string | undefined; message: string }>((resolve) => {
      const onError = (e: Error & { code?: string }): void => { server.off("listening", onListening); resolve({ ok: false, code: e.code, message: e.message }); };
      const onListening = (): void => { server.off("error", onError); resolve({ ok: true }); };
      server.once("error", onError);
      server.once("listening", onListening);
      try { server.listen(candidate, BIND_HOST); } catch (e) { onError(e instanceof Error ? e : new Error(String(e))); }
    });
    if (outcome.ok) {
      const addr = server.address();
      boundPort = typeof addr === "object" && addr !== null ? addr.port : candidate;
      const host: McpHost = {
        port: boundPort,
        requestedPort: opts.port,
        moved: opts.port !== 0 && boundPort !== opts.port,
        url: `http://${BIND_HOST}:${boundPort}${MCP_PATH}`,
        close: () => new Promise<void>((resolve) => { server.close(() => resolve()); (server as { closeAllConnections?: () => void }).closeAllConnections?.(); }),
        rotateToken: (next) => {
          if (typeof next !== "string" || next === "") return { rotated: false, clientsAffected: false, lastClientAt };
          const result: McpTokenRotation = { rotated: true, clientsAffected: authorizedSinceRotation > 0, lastClientAt };
          token = next;
          authorizedSinceRotation = 0;
          return result;
        },
        stats: () => ({ ...stats }),
      };
      return { ok: true, host };
    }
    if (outcome.code !== "EADDRINUSE") return { ok: false, reason: "error", message: outcome.message };
  }
  return { ok: false, reason: "port-in-use", port: opts.port, tried };
}

/** Die Texte für `tokenRotationNotice`. */
export interface McpRotationStrings { rotated: string; rotatedWithClients: string; notRotated: string }
export interface McpRotationStringsOverride extends Partial<McpRotationStrings> { lang?: "en" | "de" }

export const MCP_ROTATION_STRINGS_EN: McpRotationStrings = {
  rotated: "The new token is active. Copy the client snippet again into every client that should connect.",
  rotatedWithClients: "The new token is active. Clients that were connected are now rejected until you copy the client snippet again.",
  notRotated: "The token was not changed: the new token is empty.",
};
export const MCP_ROTATION_STRINGS_DE: McpRotationStrings = {
  rotated: "Das neue Token gilt. Kopiere das Client-Snippet erneut in jeden Client, der sich verbinden soll.",
  rotatedWithClients: "Das neue Token gilt. Verbundene Clients werden abgewiesen, bis du das Client-Snippet erneut kopierst.",
  notRotated: "Das Token wurde nicht geändert: das neue Token ist leer.",
};

/** Default der Sprache (EN ohne Angabe), Feld für Feld von `override` überlagert; ein ausdrückliches `undefined` überschreibt nichts. */
export function resolveMcpRotationStrings(override?: McpRotationStringsOverride): McpRotationStrings {
  const base = override?.lang === "de" ? MCP_ROTATION_STRINGS_DE : MCP_ROTATION_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<McpRotationStrings>) };
}

/** Der Hinweis nach `host.rotateToken`: verbundene Clients brauchen das neue Token. Mit gesehenen Clients nennt er sie ausdrücklich, ohne sie sagt er es trotzdem (der Wirt kennt nur die Anfragen seit dem Start). */
export function tokenRotationNotice(rotation: McpTokenRotation, strings?: McpRotationStringsOverride): string {
  const t = resolveMcpRotationStrings(strings);
  if (!rotation.rotated) return t.notRotated;
  return rotation.clientsAffected ? t.rotatedWithClients : t.rotated;
}
