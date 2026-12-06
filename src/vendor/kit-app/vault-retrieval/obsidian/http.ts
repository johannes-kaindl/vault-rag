// vendored from obsidian-kit@0.136.0, src/apps/vault-retrieval/obsidian/http.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { requestUrl } from "obsidian";
import { classifyEndpointStatus, EndpointStatus } from "../../../kit/endpoint_diagnostics";
import { withTimeout } from "../../../kit/timeout";
import { authHeaders } from "../core/endpoint_config";

/** Einziger Netz-Helfer über Obsidians `requestUrl` (CORS-frei, mobil-tauglich) — kapselt den
 *  obsidian-Import, damit die Client-Module obsidian-frei + in Node testbar bleiben.
 *  Streaming-Requests (SSE) gehen bewusst weiter über `fetch` (requestUrl kann nicht streamen). */
export interface HttpResponse { status: number; json: unknown }

export async function httpJson(param: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<HttpResponse> {
  const r = await requestUrl({ ...param, throw: false });
  let json: unknown = undefined;
  try { json = r.json; } catch { /* nicht-JSON-Body — json bleibt undefined */ }
  return { status: r.status, json };
}

/** Erreichbarkeits-Probe eines Endpunkts (GET <baseUrl>/v1/models) mit Klartext-Diagnose.
 *  baseUrl ist bereits normalisiert. Timeout via `withTimeout` aus dem Kit, weil requestUrl
 *  weder ein timeout-Feld noch Abort kennt — gewinnt der Timer, läuft der echte Request
 *  im Hintergrund folgenlos weiter (reine Lese-Probe). `window` ist der Timer-Port; die
 *  Bindung daran gehört in diese obsidian-nahe Schicht, nicht ins pure Kit-Modul. */
export async function probeEndpoint(baseUrl: string, apiKey?: string, timeoutMs = 5000): Promise<EndpointStatus> {
  const url = `${baseUrl}/v1/models`;
  const headers = authHeaders(apiKey);
  try {
    const raced = await withTimeout(
      requestUrl({ url, headers, throw: false }).then(r => {
        let body: unknown = undefined;
        try { body = r.json; } catch { /* nicht-JSON → body bleibt undefined */ }
        return { status: r.status, body } as const;
      }),
      timeoutMs,
      window,
    );
    if (raced.timedOut) return classifyEndpointStatus({ kind: "timeout" });
    return classifyEndpointStatus({ kind: "response", status: raced.value.status, body: raced.value.body });
  } catch (e) {
    const message = String((e as { message?: string })?.message ?? e);
    return classifyEndpointStatus({ kind: "error", message });
  }
}
