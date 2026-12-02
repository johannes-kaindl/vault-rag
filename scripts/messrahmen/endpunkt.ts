/**
 * Netz für die Messrahmen-Skripte (Node, `fetch`): Embeddings über den Kit-Client des Plugins (`createEmbeddingClient`, derselbe
 * Anfragekörper `{ model, input }` an `<Endpunkt>/v1/embeddings`), ein nicht streamender Chat-Aufruf für die Fragenvorschläge und die
 * Sperre, die Notizinhalte nur an einen Rechner im eigenen Netz schickt.
 */
import { lookup } from "node:dns/promises";
import { createEmbeddingClient, type EmbedTransport, type Embedder } from "../../src/vendor/kit/embeddings-client";
import { normalizeEndpoint } from "../../src/vendor/kit/endpoint";
import { isLoopbackHost } from "../../src/vendor/kit/loopback";
import { suppressParams } from "../../src/vendor/kit/reasoning";
import { istPrivateAdresse } from "./kern";

const fetchTransport: EmbedTransport = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: req.signal });
  const text = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json };
};

/** Embedder an `endpunkt` mit `modell`, wie ihn das Plugin baut (Stapel 32, nacheinander). */
export function embedderFuer(endpunkt: string, modell: string, apiKey?: string): Embedder {
  return createEmbeddingClient({ endpoint: endpunkt, model: modell, transport: fetchTransport, ...(apiKey ? { apiKey } : {}) });
}

/** Wirft, wenn `url` nicht auf diesen Rechner oder ein privates Netz zeigt. Ein Hostname wird aufgelöst, und JEDE Adresse, die er
 *  liefert, muss privat sein (ein Name mit einer öffentlichen Adresse daneben fällt durch). `aufloesen` ist für Tests ersetzbar. */
export async function pruefeLokaleAdresse(
  url: string,
  aufloesen: (host: string) => Promise<string[]> = async (h) => (await lookup(h, { all: true })).map((a) => a.address),
): Promise<void> {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error(`Keine gültige Adresse: ${url}`); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`Nur http(s): ${url}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isLoopbackHost(host)) return;
  const adressen = /^[\d.]+$|:/.test(host) ? [host] : await aufloesen(host);
  if (adressen.length === 0) throw new Error(`${host} löst nicht auf`);
  const oeffentlich = adressen.filter((a) => !istPrivateAdresse(a));
  if (oeffentlich.length > 0) {
    throw new Error(`Verweigert: ${host} zeigt auf ${oeffentlich.join(", ")} — Notizinhalte gehen nur an localhost oder ein privates Netz.`);
  }
}

export interface ChatAntwort { text: string; ms: number }

/** Ein Chat-Aufruf ohne Streaming an `<Endpunkt>/v1/chat/completions`, Denken aus (`suppressParams(true)`: ein denkendes Modell braucht sonst über 300 s je Notiz, Node-fetch bricht ab, gemessen Welle 38). Die Adresse prüft der Aufrufer vorher. */
export async function chatAnfrage(endpunkt: string, modell: string, system: string, nutzer: string, apiKey?: string): Promise<ChatAntwort> {
  const t0 = performance.now();
  const r = await fetch(`${normalizeEndpoint(endpunkt)}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify({ model: modell, temperature: 0.2, stream: false, ...suppressParams(true), messages: [{ role: "system", content: system }, { role: "user", content: nutzer }] }),
  });
  if (!r.ok) throw new Error(`Chat HTTP ${r.status}`);
  const j = (await r.json()) as { choices?: { message?: { content?: unknown } }[] };
  const text = j.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new Error("Chat: Antwort ohne choices[0].message.content");
  return { text, ms: performance.now() - t0 };
}
